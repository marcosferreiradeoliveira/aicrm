import { createHash } from "crypto";
import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import {
  WRITE_TOKEN_PREFIX,
  authenticateApiToken,
  extractBearerToken,
  rejectReadOnlyBearerOnWriteRoutes,
} from "./apiTokenAuth";
import { authenticateTenant, findLeadByContact } from "./hmacAuth";
import { REGION } from "./params";
import { assertRateLimit } from "./rateLimit";
import {
  ETAPAS,
  clipText,
  normalizeEmail,
  optionalPhone,
  type Etapa,
} from "./validate";

export interface ConversionEventDef {
  key: string;
  label: string;
  order: number;
  target_etapa: Etapa | null;
}

export const DEFAULT_CONVERSION_EVENTS: ConversionEventDef[] = [
  { key: "cadastro", label: "Cadastro", order: 0, target_etapa: "qualificando" },
  { key: "ativacao", label: "Ativação", order: 1, target_etapa: "qualificando" },
  { key: "assinatura", label: "Assinatura", order: 2, target_etapa: "ganho" },
];

const KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;

const RANK: Record<Etapa, number> = {
  novo: 0,
  qualificando: 1,
  reuniao_agendada: 2,
  proposta: 3,
  ganho: 4,
  perdido: -1,
};

function asEtapa(value: unknown): Etapa | null {
  return typeof value === "string" && (ETAPAS as readonly string[]).includes(value)
    ? (value as Etapa)
    : null;
}

export function validateConversionEvents(raw: unknown): ConversionEventDef[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 12) {
    throw new ApiError(400, "Configure entre 1 e 12 eventos de conversão.");
  }
  const seen = new Set<string>();
  const result: ConversionEventDef[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") {
      throw new ApiError(400, "Formato inválido em eventos de conversão.");
    }
    const obj = item as Record<string, unknown>;
    const key = typeof obj.key === "string" ? obj.key.trim().toLowerCase() : "";
    if (!KEY_RE.test(key)) {
      throw new ApiError(
        400,
        `Chave de evento inválida: "${key}". Use apenas letras minúsculas, números e _ (2 a 40 caracteres).`,
      );
    }
    if (seen.has(key)) {
      throw new ApiError(400, `Evento duplicado: "${key}".`);
    }
    seen.add(key);
    const label = clipText(obj.label, 60);
    if (!label) {
      throw new ApiError(400, `Informe o rótulo do evento "${key}".`);
    }
    const target = obj.target_etapa == null || obj.target_etapa === "" ? null : asEtapa(obj.target_etapa);
    if (obj.target_etapa != null && obj.target_etapa !== "" && !target) {
      throw new ApiError(400, `Etapa alvo inválida no evento "${key}".`);
    }
    result.push({
      key,
      label,
      order: i,
      target_etapa: target,
    });
  }
  return result;
}

export async function getTenantConversionEvents(empresaId: string): Promise<ConversionEventDef[]> {
  const snap = await db.collection("conversion_events_config").doc(empresaId).get();
  if (!snap.exists) return DEFAULT_CONVERSION_EVENTS;
  const raw = snap.data()?.events;
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_CONVERSION_EVENTS;
  try {
    return validateConversionEvents(raw);
  } catch {
    return DEFAULT_CONVERSION_EVENTS;
  }
}

function resolveEventKey(raw: string, defs: ConversionEventDef[]): ConversionEventDef | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  const direct = defs.find((d) => d.key === normalized);
  if (direct) return direct;
  const aliasMap: Record<string, string[]> = {
    conta_criada: ["cadastro"],
    pago: ["assinatura", "pagante"],
    pagante: ["assinatura", "pagante"],
    assinatura: ["pagante"],
  };
  const candidates = aliasMap[normalized] ?? [];
  for (const candidate of candidates) {
    const found = defs.find((d) => d.key === candidate);
    if (found) return found;
  }
  return null;
}

function parseWhen(value: unknown): Date {
  if (value == null || value === "") return new Date();
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value > 10_000_000_000 ? value : value * 1000);
    if (!Number.isNaN(date.getTime())) return date;
  }
  if (typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  throw new ApiError(400, "Data inválida em occurred_at.");
}

function header(req: { get: (name: string) => string | undefined }, name: string): string {
  return (req.get(name) ?? "").trim();
}

export function advanceEtapaForEvent(current: Etapa | null, target: Etapa | null): { etapa: Etapa; changed: boolean } {
  const base: Etapa = current ?? "novo";
  if (!target) return { etapa: base, changed: false };
  if (base === "perdido") {
    return { etapa: target, changed: target !== base };
  }
  if (RANK[target] > RANK[base]) {
    return { etapa: target, changed: true };
  }
  return { etapa: base, changed: false };
}

export const ingestConversion = onRequest(
  { region: REGION, invoker: "public", cors: false },
  async (req, res) => {
    try {
      if (req.method !== "POST") {
        throw new ApiError(405, "Use POST.");
      }
      rejectReadOnlyBearerOnWriteRoutes(req);
      const rawBody = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body ?? {});

      const bearer = extractBearerToken(req);
      let empresaId = "";
      let keyId = "";
      let tokenLabel: string | null = null;
      if (bearer?.startsWith(WRITE_TOKEN_PREFIX)) {
        const auth = await authenticateApiToken(req, ["write"]);
        empresaId = auth.empresaId;
        keyId = auth.tokenId;
        tokenLabel = auth.label;
        await assertRateLimit("escrita", auth.tokenId);
      } else if (bearer) {
        throw new ApiError(403, "Este token não autoriza esta rota.");
      } else {
        const auth = await authenticateTenant(req, rawBody);
        empresaId = auth.empresaId;
        keyId = auth.keyId;
        await assertRateLimit("ingest", empresaId);
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawEvent = typeof body.event === "string" ? body.event : typeof body.evento === "string" ? body.evento : "";
      const defs = await getTenantConversionEvents(empresaId);
      const eventDef = resolveEventKey(rawEvent, defs);
      if (!eventDef) {
        throw new ApiError(400, "Evento de conversão não configurado para esta empresa.");
      }

      const email = normalizeEmail(body.email);
      const phone = optionalPhone(body.telefone ?? body.whatsapp);
      if (!email && !phone) {
        throw new ApiError(400, "Informe o e-mail ou o telefone.");
      }

      const occurredAt = parseWhen(body.occurred_at ?? body.data);
      const idempotencyKey = header(req, "x-idempotency-key") || clipText(body.source_id, 120);
      if (idempotencyKey) {
        const hash = createHash("sha256")
          .update(`conv:${empresaId}:${idempotencyKey}`)
          .digest("hex");
        const logSnap = await db.collection("ingest_log").doc(hash).get();
        if (logSnap.exists && logSnap.data()?.response) {
          res.status(200).json(logSnap.data()?.response);
          return;
        }
      }

      const leadSnap = await findLeadByContact(empresaId, email, phone);
      if (!leadSnap) {
        throw new ApiError(404, "lead_nao_encontrado");
      }

      const data = leadSnap.data() as DocumentData;
      const existingMap =
        data.eventos_conversao && typeof data.eventos_conversao === "object"
          ? (data.eventos_conversao as Record<string, unknown>)
          : {};
      const legacyMap =
        data.eventos_app && typeof data.eventos_app === "object"
          ? (data.eventos_app as Record<string, unknown>)
          : {};

      const alreadyRecorded =
        Boolean(existingMap[eventDef.key]) ||
        (eventDef.key === "assinatura" && Boolean(legacyMap.pagante)) ||
        Boolean(legacyMap[eventDef.key]);

      const currentEtapa = asEtapa(data.etapa) ?? "novo";
      const stage = advanceEtapaForEvent(currentEtapa, eventDef.target_etapa);
      const now = Timestamp.now();
      const provenance = tokenLabel
        ? { via: "api_token_rw" as const, token_label: tokenLabel }
        : null;

      if (!alreadyRecorded) {
        const patch: Record<string, unknown> = {
          updated_at: now,
          [`eventos_conversao.${eventDef.key}`]: Timestamp.fromDate(occurredAt),
        };
        if (stage.changed) {
          patch.etapa = stage.etapa;
        }
        if (provenance) {
          patch.via = provenance.via;
          patch.api_token_label = provenance.token_label;
        }
        await leadSnap.ref.update(patch);

        const prefix = provenance ? `[${provenance.via}:${provenance.token_label}] ` : "";
        await db.collection("interacoes").add({
          empresa_id: empresaId,
          lead_id: leadSnap.id,
          tipo: "evento_app",
          conteudo: clipText(
            `${prefix}Conversão: ${eventDef.label}. Etapa: ${stage.etapa}.`,
            4000,
          ),
          created_at: now,
          ...(provenance
            ? { via: provenance.via, api_token_label: provenance.token_label }
            : {}),
        });
      } else if (stage.changed) {
        await leadSnap.ref.update({
          updated_at: now,
          etapa: stage.etapa,
          ...(provenance
            ? { via: provenance.via, api_token_label: provenance.token_label }
            : {}),
        });
      }

      const response = {
        ok: true,
        lead_id: leadSnap.id,
        event: eventDef.key,
        deduplicated: alreadyRecorded,
        etapa: stage.etapa,
      };

      if (idempotencyKey) {
        const hash = createHash("sha256")
          .update(`conv:${empresaId}:${idempotencyKey}`)
          .digest("hex");
        await db.collection("ingest_log").doc(hash).set({
          empresa_id: empresaId,
          key_id: keyId,
          event: eventDef.key,
          response,
          created_at: now,
        });
      }

      res.status(200).json(response);
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: "Erro interno ao registrar conversão." });
    }
  },
);
