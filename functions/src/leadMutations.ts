import { Timestamp } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { db } from "./admin";
import { authenticateApiToken } from "./apiTokenAuth";
import { ApiError } from "./errors";
import { findLeadByContact } from "./hmacAuth";
import { REGION } from "./params";
import { assertRateLimit } from "./rateLimit";
import {
  ETAPAS,
  clipText,
  normalizeEmail,
  optionalPhone,
  type Etapa,
} from "./validate";

async function resolveLead(
  empresaId: string,
  body: Record<string, unknown>,
) {
  const leadId = clipText(body.lead_id ?? body.id, 128);
  const email = normalizeEmail(body.email);
  const phone = optionalPhone(body.telefone ?? body.whatsapp);

  if (!leadId && !email && !phone) {
    throw new ApiError(400, "Informe lead_id, e-mail ou telefone.");
  }

  if (leadId) {
    const doc = await db.collection("leads").doc(leadId).get();
    if (doc.exists && doc.data()?.empresa_id === empresaId) {
      return doc;
    }
  }
  const byContact = await findLeadByContact(empresaId, email, phone);
  if (!byContact) {
    throw new ApiError(404, "lead_nao_encontrado");
  }
  return byContact;
}

function asEtapa(value: unknown): Etapa | null {
  return typeof value === "string" && (ETAPAS as readonly string[]).includes(value)
    ? (value as Etapa)
    : null;
}

export const updateLeadStage = onRequest(
  { region: REGION, invoker: "public", cors: false },
  async (req, res) => {
    try {
      if (req.method !== "POST") {
        throw new ApiError(405, "Use POST.");
      }
      const auth = await authenticateApiToken(req, ["write"]);
      await assertRateLimit("escrita", auth.tokenId);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const etapa = asEtapa(body.etapa);
      if (!etapa) {
        throw new ApiError(400, "Etapa inválida.");
      }

      const leadSnap = await resolveLead(auth.empresaId, body);
      const current = asEtapa(leadSnap.data()?.etapa) ?? "novo";
      const now = Timestamp.now();
      const changed = current !== etapa;

      if (changed) {
        await leadSnap.ref.update({
          etapa,
          updated_at: now,
          via: "api_token_rw",
          api_token_label: auth.label,
        });
        await db.collection("interacoes").add({
          empresa_id: auth.empresaId,
          lead_id: leadSnap.id,
          tipo: "nota",
          conteudo: clipText(
            `[api_token_rw:${auth.label}] Etapa: ${current} → ${etapa}.`,
            4000,
          ),
          created_at: now,
          via: "api_token_rw",
          api_token_label: auth.label,
        });
      }

      res.status(200).json({
        ok: true,
        lead_id: leadSnap.id,
        etapa,
        previous_etapa: current,
        changed,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ ok: false, error: error.message });
        return;
      }
      res.status(500).json({ ok: false, error: "Erro interno ao mover etapa." });
    }
  },
);

export const addLeadNote = onRequest(
  { region: REGION, invoker: "public", cors: false },
  async (req, res) => {
    try {
      if (req.method !== "POST") {
        throw new ApiError(405, "Use POST.");
      }
      const auth = await authenticateApiToken(req, ["write"]);
      await assertRateLimit("escrita", auth.tokenId);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const note = clipText(body.nota ?? body.note ?? body.conteudo, 4000);
      if (!note) {
        throw new ApiError(400, "Informe a nota.");
      }

      const leadSnap = await resolveLead(auth.empresaId, body);
      const now = Timestamp.now();
      const iso = now.toDate().toISOString();
      const conteudo = clipText(`[api_token_rw:${auth.label}] ${iso} — ${note}`, 4000);

      const intRef = await db.collection("interacoes").add({
        empresa_id: auth.empresaId,
        lead_id: leadSnap.id,
        tipo: "nota",
        conteudo,
        created_at: now,
        via: "api_token_rw",
        api_token_label: auth.label,
      });

      await leadSnap.ref.update({
        updated_at: now,
        via: "api_token_rw",
        api_token_label: auth.label,
      });

      res.status(200).json({
        ok: true,
        lead_id: leadSnap.id,
        interacao_id: intRef.id,
        created_at: iso,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ ok: false, error: error.message });
        return;
      }
      res.status(500).json({ ok: false, error: "Erro interno ao registrar nota." });
    }
  },
);
