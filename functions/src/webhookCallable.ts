import { Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { REGION } from "./params";
import {
  deliverWebhook,
  generateWebhookSecret,
  maskSecret,
  validateWebhookEvents,
  validateWebhookUrl,
} from "./webhooks";

async function requireDono(uid: string | undefined): Promise<string> {
  if (!uid) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const snap = await db.collection("membros").doc(uid).get();
  const data = snap.data();
  if (!snap.exists || data?.papel !== "dono") {
    throw new HttpsError("permission-denied", "Só o dono da empresa configura webhooks.");
  }
  const empresaId = String(data?.empresa_id ?? "");
  if (!empresaId) {
    throw new HttpsError("failed-precondition", "Crie a empresa antes de configurar webhooks.");
  }
  return empresaId;
}

function publicMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof HttpsError) return error.message;
  return fallback;
}

export const webhookObterConfig = onCall({ region: REGION, cors: true }, async (request) => {
  const empresaId = await requireDono(request.auth?.uid);
  const [configSnap, logsSnap] = await Promise.all([
    db.collection("webhooks_config").doc(empresaId).get(),
    db
      .collection("webhook_logs")
      .where("empresa_id", "==", empresaId)
      .orderBy("created_at", "desc")
      .limit(10)
      .get()
      .catch(() => null),
  ]);

  const data = configSnap.data() ?? {};
  const secret = typeof data.secret === "string" ? data.secret : "";
  const recentLogs = logsSnap
    ? logsSnap.docs.map((doc) => {
        const item = doc.data();
        const createdAt =
          item.created_at instanceof Timestamp ? item.created_at.toDate().toISOString() : "";
        return {
          id: doc.id,
          event: String(item.event ?? ""),
          status: String(item.status ?? ""),
          httpStatus: typeof item.http_status === "number" ? item.http_status : null,
          error: typeof item.error === "string" ? item.error : null,
          deliveryId: String(item.delivery_id ?? ""),
          createdAt,
        };
      })
    : [];

  return {
    enabled: data.enabled === true,
    url: typeof data.url === "string" ? data.url : "",
    events: validateWebhookEvents(data.events),
    hasSecret: Boolean(secret),
    secretPreview: maskSecret(secret),
    recentLogs,
  };
});

export const webhookSalvarConfig = onCall({ region: REGION, cors: true }, async (request) => {
  const empresaId = await requireDono(request.auth?.uid);
  const body = (request.data ?? {}) as Record<string, unknown>;
  try {
    const enabled = body.enabled === true;
    const url = validateWebhookUrl(body.url);
    const events = validateWebhookEvents(body.events);
    const rotateSecret = body.rotateSecret === true;

    if (enabled && !url) {
      throw new ApiError(400, "Informe a URL HTTPS antes de ativar o webhook.");
    }
    if (enabled && events.length === 0) {
      throw new ApiError(400, "Selecione pelo menos um evento para disparar.");
    }

    const ref = db.collection("webhooks_config").doc(empresaId);
    const existing = await ref.get();
    const existingSecret = typeof existing.data()?.secret === "string" ? existing.data()?.secret : "";
    const shouldMint = !existingSecret || rotateSecret;
    const secret = shouldMint ? generateWebhookSecret() : existingSecret;

    await ref.set(
      {
        empresa_id: empresaId,
        enabled,
        url,
        events,
        secret,
        updated_at: Timestamp.now(),
      },
      { merge: true },
    );

    return {
      enabled,
      url,
      events,
      hasSecret: true,
      secretPreview: maskSecret(secret),
      newSecret: shouldMint ? secret : null,
    };
  } catch (error) {
    throw new HttpsError("invalid-argument", publicMessage(error, "Não foi possível salvar o webhook."));
  }
});

export const webhookTestar = onCall({ region: REGION, cors: true }, async (request) => {
  const empresaId = await requireDono(request.auth?.uid);
  const snap = await db.collection("webhooks_config").doc(empresaId).get();
  const data = snap.data() ?? {};
  const url = typeof data.url === "string" ? data.url.trim() : "";
  const secret = typeof data.secret === "string" ? data.secret : "";
  if (!url || !secret) {
    throw new HttpsError("failed-precondition", "Salve uma URL válida antes de testar o webhook.");
  }

  return deliverWebhook({ empresa_id: empresaId, url, secret }, "webhook_test", {
    message: "Evento de teste enviado pelo BuildAI Leads.",
  });
});
