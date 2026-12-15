import { createHmac, timingSafeEqual } from "crypto";
import type { Request } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { phoneLookupVariants } from "./validate";

function header(req: Request, name: string): string {
  return (req.get(name) ?? "").trim();
}

function sameHex(expected: string, provided: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(provided.trim().toLowerCase());
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function authenticateTenant(
  req: Request,
  rawBody: string,
): Promise<{ empresaId: string; keyId: string }> {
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

export async function findLeadByContact(empresaId: string, email: string, phone: string) {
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
