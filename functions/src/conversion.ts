import { createHash, createHmac, timingSafeEqual } from "crypto";
import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { onRequest, type Request } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { REGION } from "./params";
import { assertRateLimit } from "./rateLimit";
import {
  ETAPAS,
  clipText,
  normalizeEmail,
  optionalPhone,
  phoneLookupVariants,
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

function header(req: Request, name: string): string {
  return (req.get(name) ?? "").trim();
}

function sameHex(expected: string, provided: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(provided.trim().toLowerCase());
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function authenticateTenant(req: Request, rawBody: string): Promise<{ empresaId: string; keyId: string }> {
  const keyId = header(req, "x-aicrm-key-id");
  const timestamp = header(req, "x-aicrm-timestamp");
  const signature = header(req, "x-aicrm-signature");
  if (!keyId || !timestamp || !signature) {
    throw new ApiError(401, "Assinatura obrigatória.");
  }
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    throw new ApiError(401, "Timestamp fora da janela permitida.");
  }
  const keySnap = await db.collection("ingest_keys").doc(keyId).get();
  const keyData = keySnap.data();
  if (!keySnap.exists || keyData?.ativo !== true) {
    throw new ApiError(401, "Chave inválida ou inativa.");
  }
  const secret = typeof keyData?.secret === "string" ? keyData.secret : "";
  const empresaId = typeof keyData?.empresa_id === "string" ? keyData.empresa_id : "";
  if (!secret || !empresaId) {
    throw new ApiError(401, "Chave mal configurada.");
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const provided = signature.startsWith("sha256=") ? signature.slice(7) : signature;
  if (!sameHex(expected, provided)) {
    throw new ApiError(401, "Assinatura inválida.");
  }
  return { empresaId, keyId };
}

async function findLeadByContact(empresaId: string, email: string, phone: string) {
  const first = async (field: string, value: string) => {
    if (!value) return null;
    const snap = await db
      .collection("leads")
      .where("empresa_id", "==", empresaId)
      .where(field, "==", value)
      .limit(1)
      .get();
    return snap.docs[0] ?? null;
  };

  if (email) {
    const byEmail = await first("email", email);
    if (byEmail) return byEmail;
  }
  if (phone) {
    for (const variant of phoneLookupVariants(phone)) {
      const byNorm = await first("telefone_normalizado", variant);
      if (byNorm) return byNorm;
      const byTel = await first("telefone", variant);
      if (byTel) return byTel;
    }
  }
  return null;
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
      const rawBody = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body ?? {});
      const { empresaId, keyId } = await authenticateTenant(req, rawBody);
      await assertRateLimit("ingest", empresaId);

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

      if (!alreadyRecorded) {
        const patch: Record<string, unknown> = {
          updated_at: now,
          [`eventos_conversao.${eventDef.key}`]: Timestamp.fromDate(occurredAt),
        };
        if (stage.changed) {
          patch.etapa = stage.etapa;
        }
        await leadSnap.ref.update(patch);

        await db.collection("interacoes").add({
          empresa_id: empresaId,
          lead_id: leadSnap.id,
          tipo: "evento_app",
          conteudo: clipText(`Conversão: ${eventDef.label}. Etapa: ${stage.etapa}.`, 4000),
          created_at: now,
        });
      } else if (stage.changed) {
        await leadSnap.ref.update({
          updated_at: now,
          etapa: stage.etapa,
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
