import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { Timestamp } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";

export const READ_ONLY_TOKEN_PREFIX = "aicrm_ro_";
const COLLECTION = "lookup_tokens";

function header(req: Request, name: string): string {
  return (req.get(name) ?? "").trim();
}

export function extractBearerToken(req: Request): string | null {
  const auth = header(req, "authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(auth);
  return match ? match[1] : null;
}

/** Reject read-only lookup tokens on any non-lookup route. */
export function rejectReadOnlyBearerOnWriteRoutes(req: Request): void {
  const token = extractBearerToken(req);
  if (!token) return;
  if (token.startsWith(READ_ONLY_TOKEN_PREFIX)) {
    throw new ApiError(403, "Este token é somente leitura e não autoriza esta rota.");
  }
}

export function hashLookupToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function mintLookupTokenPlain(): string {
  return `${READ_ONLY_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

function sameHash(expectedHex: string, providedHex: string): boolean {
  const left = Buffer.from(expectedHex, "hex");
  const right = Buffer.from(providedHex, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function authenticateLookupBearer(
  req: Request,
): Promise<{ empresaId: string; tokenId: string }> {
  const token = extractBearerToken(req);
  if (!token || !token.startsWith(READ_ONLY_TOKEN_PREFIX)) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  if (token.length < READ_ONLY_TOKEN_PREFIX.length + 32) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }

  const tokenHash = hashLookupToken(token);
  const snap = await db.collection(COLLECTION).doc(tokenHash).get();
  if (!snap.exists) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  const data = snap.data() ?? {};
  const storedHash = typeof data.token_hash === "string" ? data.token_hash : snap.id;
  if (!sameHash(storedHash, tokenHash)) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  if (data.ativo !== true) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  const empresaId = typeof data.empresa_id === "string" ? data.empresa_id : "";
  if (!empresaId) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  if (data.expires_at instanceof Timestamp && data.expires_at.toMillis() < Date.now()) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }

  // last_used_at only — never write the plaintext token
  await snap.ref.update({ last_used_at: Timestamp.now() }).catch(() => undefined);

  return { empresaId, tokenId: snap.id };
}
