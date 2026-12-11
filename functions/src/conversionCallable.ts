import { Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { REGION } from "./params";
import {
  getTenantConversionEvents,
  validateConversionEvents,
} from "./conversion";

async function requireDono(uid: string | undefined): Promise<string> {
  if (!uid) throw new HttpsError("unauthenticated", "Entre na sua conta.");
  const snap = await db.collection("membros").doc(uid).get();
  const data = snap.data();
  if (!snap.exists || data?.papel !== "dono") {
    throw new HttpsError("permission-denied", "Só o dono da empresa configura eventos de conversão.");
  }
  const empresaId = String(data?.empresa_id ?? "");
  if (!empresaId) {
    throw new HttpsError("failed-precondition", "Crie a empresa antes de configurar eventos.");
  }
  return empresaId;
}

export const conversionObterConfig = onCall({ region: REGION, cors: true }, async (request) => {
  const empresaId = await requireDono(request.auth?.uid);
  const events = await getTenantConversionEvents(empresaId);
  return { events };
});

export const conversionSalvarConfig = onCall({ region: REGION, cors: true }, async (request) => {
  const empresaId = await requireDono(request.auth?.uid);
  const body = (request.data ?? {}) as Record<string, unknown>;
  try {
    const events = validateConversionEvents(body.events);
    await db.collection("conversion_events_config").doc(empresaId).set(
      {
        empresa_id: empresaId,
        events,
        updated_at: Timestamp.now(),
      },
      { merge: true },
    );
    return { events };
  } catch (error) {
    const msg = error instanceof ApiError ? error.message : "Não foi possível salvar os eventos.";
    throw new HttpsError("invalid-argument", msg);
  }
});
