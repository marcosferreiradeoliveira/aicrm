import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { onRequest, type Request } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { authenticateTenant, findLeadByContact } from "./hmacAuth";
import { REGION } from "./params";
import { assertRateLimit } from "./rateLimit";
import {
  READ_ONLY_TOKEN_PREFIX,
  WRITE_TOKEN_PREFIX,
  authenticateApiToken,
  extractBearerToken,
} from "./apiTokenAuth";
import { clipText, normalizeEmail, optionalPhone } from "./validate";

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

function mapTimestamps(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const iso = toIso(val);
    if (iso) out[key] = iso;
  }
  return out;
}

function leadPayload(leadId: string, data: DocumentData) {
  return {
    id: leadId,
    nome: typeof data.nome === "string" ? data.nome : null,
    email: typeof data.email === "string" ? data.email : null,
    telefone: typeof data.telefone === "string" ? data.telefone : null,
    empresa: typeof data.empresa === "string" ? data.empresa : null,
    etapa: typeof data.etapa === "string" ? data.etapa : null,
    origem: typeof data.origem === "string" ? data.origem : null,
    fonte_importacao: typeof data.fonte_importacao === "string" ? data.fonte_importacao : null,
    campanha: typeof data.campanha === "string" ? data.campanha : null,
    produto: typeof data.produto === "string" ? data.produto : null,
    handoff: data.handoff === true,
    nota: typeof data.nota === "number" ? data.nota : null,
    urgencia: typeof data.urgencia === "string" ? data.urgencia : null,
    sentimento: typeof data.sentimento === "string" ? data.sentimento : null,
    eventos_conversao: mapTimestamps(data.eventos_conversao),
    eventos_app: mapTimestamps(data.eventos_app),
    created_at: toIso(data.created_at),
    updated_at: toIso(data.updated_at),
  };
}

async function resolveAuth(
  req: Request,
  rawBody: string,
): Promise<{ empresaId: string; rateKey: string }> {
  const bearer = extractBearerToken(req);
  if (bearer) {
    if (
      !bearer.startsWith(READ_ONLY_TOKEN_PREFIX) &&
      !bearer.startsWith(WRITE_TOKEN_PREFIX)
    ) {
      throw new ApiError(401, "Token inválido ou revogado.");
    }
    const auth = await authenticateApiToken(req, ["read", "write"]);
    return { empresaId: auth.empresaId, rateKey: auth.tokenId };
  }

  const keyId = (req.get("x-aicrm-key-id") ?? "").trim();
  const timestamp = (req.get("x-aicrm-timestamp") ?? "").trim();
  const signature = (req.get("x-aicrm-signature") ?? "").trim();
  if (!keyId && !timestamp && !signature) {
    throw new ApiError(401, "Assinatura obrigatória.");
  }
  const { empresaId } = await authenticateTenant(req, rawBody);
  return { empresaId, rateKey: empresaId };
}

export const lookupLead = onRequest(
  { region: REGION, invoker: "public", cors: false },
  async (req, res) => {
    try {
      if (req.method !== "POST") {
        throw new ApiError(405, "Use POST.");
      }
      const rawBody = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body ?? {});
      const { empresaId, rateKey } = await resolveAuth(req, rawBody);
      await assertRateLimit("consulta", rateKey);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const leadId = clipText(body.lead_id ?? body.id, 128);
      const email = normalizeEmail(body.email);
      const phone = optionalPhone(body.telefone ?? body.whatsapp);

      if (!leadId && !email && !phone) {
        throw new ApiError(400, "Informe lead_id, e-mail ou telefone.");
      }

      let snap = null;
      if (leadId) {
        const doc = await db.collection("leads").doc(leadId).get();
        if (doc.exists && doc.data()?.empresa_id === empresaId) {
          snap = doc;
        }
      }
      if (!snap) {
        snap = await findLeadByContact(empresaId, email, phone);
      }

      if (!snap) {
        res.status(404).json({ ok: false, found: false, motivo: "lead_nao_encontrado" });
        return;
      }

      res.status(200).json({
        ok: true,
        found: true,
        lead: leadPayload(snap.id, snap.data() as DocumentData),
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ ok: false, error: error.message });
        return;
      }
      res.status(500).json({ ok: false, error: "Erro interno na consulta." });
    }
  },
);
