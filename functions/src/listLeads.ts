import { FieldPath, Timestamp, type DocumentData, type Query } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { REGION } from "./params";
import { assertRateLimit } from "./rateLimit";
import {
  READ_ONLY_TOKEN_PREFIX,
  WRITE_TOKEN_PREFIX,
  authenticateApiToken,
  extractBearerToken,
} from "./apiTokenAuth";
import { ETAPAS, FONTES_IMPORTACAO, ORIGENS } from "./validate";

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

function eventsArray(raw: unknown): Array<{ key: string; at: string }> {
  if (!raw || typeof raw !== "object") return [];
  const out: Array<{ key: string; at: string }> = [];
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const at = toIso(val);
    if (at) out.push({ key, at });
  }
  out.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

function leadRow(leadId: string, data: DocumentData) {
  return {
    lead_id: leadId,
    nome: typeof data.nome === "string" ? data.nome : null,
    email: typeof data.email === "string" ? data.email : null,
    telefone: typeof data.telefone === "string" ? data.telefone : null,
    origem: typeof data.origem === "string" ? data.origem : null,
    campanha: typeof data.campanha === "string" ? data.campanha : null,
    etapa: typeof data.etapa === "string" ? data.etapa : null,
    nota: typeof data.nota === "number" ? data.nota : null,
    handoff: data.handoff === true,
    criado_em: toIso(data.created_at),
    atualizado_em: toIso(data.updated_at),
    eventos_conversao: eventsArray(data.eventos_conversao),
    eventos_app: eventsArray(data.eventos_app),
  };
}

function encodeCursor(createdAt: Timestamp, id: string): string {
  const payload = `${createdAt.toMillis()}:${id}`;
  return Buffer.from(payload, "utf8").toString("base64url");
}

function decodeCursor(raw: string): { createdAt: Timestamp; id: string } | null {
  try {
    const text = Buffer.from(raw, "base64url").toString("utf8");
    const sep = text.indexOf(":");
    if (sep <= 0) return null;
    const ms = Number(text.slice(0, sep));
    const id = text.slice(sep + 1);
    if (!Number.isFinite(ms) || !id || id.length > 128) return null;
    return { createdAt: Timestamp.fromMillis(ms), id };
  } catch {
    return null;
  }
}

function parseLimit(raw: unknown): number {
  if (raw == null || raw === "") return 50;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(200, Math.floor(n));
}

function parseIsoBound(raw: unknown, label: string): Timestamp | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") {
    throw new ApiError(400, `Data inválida em ${label}.`);
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, `Data inválida em ${label}.`);
  }
  return Timestamp.fromDate(date);
}

async function tenantLabel(empresaId: string): Promise<string> {
  const [empresaSnap, agendaSnap] = await Promise.all([
    db.collection("empresas").doc(empresaId).get(),
    db.collection("agenda_config").doc(empresaId).get(),
  ]);
  const slug = typeof agendaSnap.data()?.slug === "string" ? agendaSnap.data()?.slug.trim() : "";
  if (slug) return slug;
  const nome = typeof empresaSnap.data()?.nome === "string" ? empresaSnap.data()?.nome.trim() : "";
  if (nome) return nome;
  return empresaId;
}

export const listLeads = onRequest(
  { region: REGION, invoker: "public", cors: false },
  async (req, res) => {
    try {
      if (req.method !== "GET") {
        throw new ApiError(405, "Use GET.");
      }

      const bearer = extractBearerToken(req);
      if (!bearer) {
        throw new ApiError(401, "Assinatura obrigatória.");
      }
      if (
        !bearer.startsWith(READ_ONLY_TOKEN_PREFIX) &&
        !bearer.startsWith(WRITE_TOKEN_PREFIX)
      ) {
        throw new ApiError(401, "Token inválido ou revogado.");
      }
      const auth = await authenticateApiToken(req, ["read", "write"]);
      const empresaId = auth.empresaId;
      await assertRateLimit("consulta", auth.tokenId);

      const q = req.query ?? {};
      const limit = parseLimit(q.limit);
      const cursorRaw = typeof q.cursor === "string" ? q.cursor.trim() : "";
      const origemFilter = typeof q.origem === "string" ? q.origem.trim() : "";
      const etapaFilter = typeof q.etapa === "string" ? q.etapa.trim() : "";
      const desde = parseIsoBound(q.desde, "desde");
      const ate = parseIsoBound(q.ate, "ate");

      // Unknown filters → empty page (not an error)
      if (etapaFilter && !(ETAPAS as readonly string[]).includes(etapaFilter)) {
        res.status(200).json({
          ok: true,
          tenant: await tenantLabel(empresaId),
          total_pagina: 0,
          next_cursor: null,
          leads: [],
        });
        return;
      }

      const isFonte =
        origemFilter !== "" && (FONTES_IMPORTACAO as readonly string[]).includes(origemFilter);
      const isOrigem =
        origemFilter !== "" && (ORIGENS as readonly string[]).includes(origemFilter);
      if (origemFilter && !isFonte && !isOrigem) {
        res.status(200).json({
          ok: true,
          tenant: await tenantLabel(empresaId),
          total_pagina: 0,
          next_cursor: null,
          leads: [],
        });
        return;
      }

      let query: Query = db.collection("leads").where("empresa_id", "==", empresaId);
      if (etapaFilter) {
        query = query.where("etapa", "==", etapaFilter);
      }
      if (isFonte) {
        query = query.where("fonte_importacao", "==", origemFilter);
      } else if (isOrigem) {
        query = query.where("origem", "==", origemFilter);
      }
      if (desde) {
        query = query.where("created_at", ">=", desde);
      }
      if (ate) {
        query = query.where("created_at", "<=", ate);
      }

      query = query.orderBy("created_at", "desc").orderBy(FieldPath.documentId(), "desc");

      if (cursorRaw) {
        const cursor = decodeCursor(cursorRaw);
        if (!cursor) {
          throw new ApiError(400, "Cursor inválido.");
        }
        query = query.startAfter(cursor.createdAt, cursor.id);
      }

      const snap = await query.limit(limit).get();
      const leads = snap.docs.map((doc) => leadRow(doc.id, doc.data()));
      const last = snap.docs[snap.docs.length - 1];
      let nextCursor: string | null = null;
      if (last && snap.docs.length === limit) {
        const created = last.data().created_at;
        if (created instanceof Timestamp) {
          nextCursor = encodeCursor(created, last.id);
        } else {
          const iso = toIso(created);
          if (iso) nextCursor = encodeCursor(Timestamp.fromDate(new Date(iso)), last.id);
        }
      }

      res.status(200).json({
        ok: true,
        tenant: await tenantLabel(empresaId),
        total_pagina: leads.length,
        next_cursor: nextCursor,
        leads,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ ok: false, error: error.message });
        return;
      }
      res.status(500).json({ ok: false, error: "Erro interno na listagem." });
    }
  },
);
