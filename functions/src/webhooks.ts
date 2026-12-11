import crypto from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { db } from "./admin";
import { ApiError } from "./errors";

export const WEBHOOK_EVENTS = [
  "lead_created",
  "lead_stage_changed",
  "booking_confirmed",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];
export type WebhookDeliveryEvent = WebhookEventType | "webhook_test";

export interface StoredWebhookConfig {
  empresa_id: string;
  url: string;
  enabled: boolean;
  events: WebhookEventType[];
  secret: string;
  updated_at?: Timestamp;
}

export interface WebhookDeliveryResult {
  ok: boolean;
  httpStatus: number | null;
  error: string | null;
  deliveryId: string;
}

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[?::1\]?$/,
  /\.local$/i,
  /\.internal$/i,
];

export function validateWebhookUrl(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  if (text.length > 500) {
    throw new ApiError(400, "A URL do webhook deve ter no máximo 500 caracteres.");
  }
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new ApiError(400, "Informe uma URL HTTPS válida para o webhook.");
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError(400, "A URL do webhook precisa usar HTTPS.");
  }
  if (BLOCKED_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
    throw new ApiError(400, "Endereços locais ou privados não são permitidos.");
  }
  return parsed.toString();
}

export function validateWebhookEvents(raw: unknown): WebhookEventType[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(WEBHOOK_EVENTS);
  const unique = new Set<WebhookEventType>();
  for (const item of raw) {
    if (typeof item === "string" && allowed.has(item)) {
      unique.add(item as WebhookEventType);
    }
  }
  return Array.from(unique);
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}

export function maskSecret(secret: string): string {
  if (!secret) return "";
  const tail = secret.slice(-4);
  return `whsec_••••${tail}`;
}

function signPayload(secret: string, timestampSec: string, rawBody: string): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex");
  return `sha256=${digest}`;
}

async function postOnce(
  url: string,
  headers: Record<string, string>,
  rawBody: string,
): Promise<{ ok: boolean; httpStatus: number | null; error: string | null }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      return { ok: true, httpStatus: res.status, error: null };
    }
    const text = (await res.text().catch(() => "")).slice(0, 200);
    return {
      ok: false,
      httpStatus: res.status,
      error: text ? `HTTP ${res.status}: ${text}` : `HTTP ${res.status}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro de rede ao chamar webhook.";
    return { ok: false, httpStatus: null, error: message.slice(0, 240) };
  }
}

export async function deliverWebhook(
  config: Pick<StoredWebhookConfig, "empresa_id" | "url" | "secret">,
  event: WebhookDeliveryEvent,
  data: Record<string, unknown>,
): Promise<WebhookDeliveryResult> {
  const deliveryId = `whd_${crypto.randomBytes(12).toString("hex")}`;
  const now = new Date();
  const timestampSec = String(Math.floor(now.getTime() / 1000));
  const rawBody = JSON.stringify({
    event,
    delivery_id: deliveryId,
    timestamp: now.toISOString(),
    empresa_id: config.empresa_id,
    data,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "BuildAI-Leads-Webhook/1.0",
    "X-AICRM-Event": event,
    "X-AICRM-Delivery": deliveryId,
    "X-AICRM-Timestamp": timestampSec,
    "X-AICRM-Signature": signPayload(config.secret, timestampSec, rawBody),
  };

  let attempt = await postOnce(config.url, headers, rawBody);
  const shouldRetry = !attempt.ok && (attempt.httpStatus === null || attempt.httpStatus >= 500);
  if (shouldRetry) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    attempt = await postOnce(config.url, headers, rawBody);
  }

  await db.collection("webhook_logs").add({
    empresa_id: config.empresa_id,
    event,
    url: config.url,
    status: attempt.ok ? "ok" : "erro",
    http_status: attempt.httpStatus,
    error: attempt.error,
    delivery_id: deliveryId,
    created_at: Timestamp.now(),
  });

  return {
    ok: attempt.ok,
    httpStatus: attempt.httpStatus,
    error: attempt.error,
    deliveryId,
  };
}

export async function dispatchTenantWebhook(
  empresaId: string,
  event: WebhookEventType,
  data: Record<string, unknown>,
): Promise<void> {
  if (!empresaId) return;
  const snap = await db.collection("webhooks_config").doc(empresaId).get();
  if (!snap.exists) return;
  const raw = snap.data() ?? {};
  if (raw.enabled !== true) return;
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  const secret = typeof raw.secret === "string" ? raw.secret : "";
  const events = Array.isArray(raw.events) ? raw.events : [];
  if (!url || !secret || !events.includes(event)) return;

  await deliverWebhook({ empresa_id: empresaId, url, secret }, event, data);
}
