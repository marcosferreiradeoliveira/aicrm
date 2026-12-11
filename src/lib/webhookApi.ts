import { getFunctions, httpsCallable } from "firebase/functions";
import { app } from "./firebase";

const functions = getFunctions(app, "southamerica-east1");

export type WebhookEventType =
  | "lead_created"
  | "lead_stage_changed"
  | "booking_confirmed";

export interface WebhookLogItem {
  id: string;
  event: string;
  status: string;
  httpStatus: number | null;
  error: string | null;
  deliveryId: string;
  createdAt: string;
}

export interface WebhookConfigResponse {
  enabled: boolean;
  url: string;
  events: WebhookEventType[];
  hasSecret: boolean;
  secretPreview: string;
  recentLogs: WebhookLogItem[];
}

export interface WebhookSaveResponse {
  enabled: boolean;
  url: string;
  events: WebhookEventType[];
  hasSecret: boolean;
  secretPreview: string;
  newSecret: string | null;
}

export interface WebhookTestResponse {
  ok: boolean;
  httpStatus: number | null;
  error: string | null;
  deliveryId: string;
}

export async function getWebhookConfig(): Promise<WebhookConfigResponse> {
  const call = httpsCallable<undefined, WebhookConfigResponse>(
    functions,
    "webhookObterConfig",
  );
  const res = await call();
  return res.data;
}

export async function saveWebhookConfig(input: {
  enabled: boolean;
  url: string;
  events: WebhookEventType[];
  rotateSecret?: boolean;
}): Promise<WebhookSaveResponse> {
  const call = httpsCallable<typeof input, WebhookSaveResponse>(
    functions,
    "webhookSalvarConfig",
  );
  const res = await call(input);
  return res.data;
}

export async function testWebhook(): Promise<WebhookTestResponse> {
  const call = httpsCallable<undefined, WebhookTestResponse>(
    functions,
    "webhookTestar",
  );
  const res = await call();
  return res.data;
}
