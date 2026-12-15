import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { Timestamp } from "firebase-admin/firestore";
import type { Request } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";

export const READ_ONLY_TOKEN_PREFIX = "aicrm_ro_";
export const WRITE_TOKEN_PREFIX = "aicrm_rw_";
export const API_TOKENS_COLLECTION = "lookup_tokens";

export type ApiTokenKind = "read" | "write";

export interface ApiTokenAuth {
  empresaId: string;
  tokenId: string;
  kind: ApiTokenKind;
  label: string;
}

function header(req: Request, name: string): string {
  return (req.get(name) ?? "").trim();
}

export function extractBearerToken(req: Request): string | null {
  const auth = header(req, "authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(auth);
  return match ? match[1] : null;
}

export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function mintApiTokenPlain(kind: ApiTokenKind): string {
  const prefix = kind === "write" ? WRITE_TOKEN_PREFIX : READ_ONLY_TOKEN_PREFIX;
  return `${prefix}${randomBytes(32).toString("base64url")}`;
}

function sameHash(expectedHex: string, providedHex: string): boolean {
  const left = Buffer.from(expectedHex, "hex");
  const right = Buffer.from(providedHex, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function kindFromToken(token: string): ApiTokenKind | null {
  if (token.startsWith(WRITE_TOKEN_PREFIX)) return "write";
  if (token.startsWith(READ_ONLY_TOKEN_PREFIX)) return "read";
  return null;
}

/** Reject read-only tokens on write routes. Write tokens are allowed only where callers authenticate them. */
export function rejectReadOnlyBearerOnWriteRoutes(req: Request): void {
  const token = extractBearerToken(req);
  if (!token) return;
  if (token.startsWith(READ_ONLY_TOKEN_PREFIX)) {
    throw new ApiError(403, "Este token é somente leitura e não autoriza esta rota.");
  }
}

/** Reject any aicrm API token that is not allowed on this route. */
export function rejectApiTokenUnless(
  req: Request,
  allowed: ApiTokenKind[] | "none",
): void {
  const token = extractBearerToken(req);
  if (!token) return;
  const kind = kindFromToken(token);
  if (!kind) return;
  if (allowed === "none" || !allowed.includes(kind)) {
    throw new ApiError(403, "Este token não autoriza esta rota.");
  }
}

export async function authenticateApiToken(
  req: Request,
  allowed: ApiTokenKind[],
): Promise<ApiTokenAuth> {
  const token = extractBearerToken(req);
  if (!token) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  const kind = kindFromToken(token);
  if (!kind || !allowed.includes(kind)) {
    if (kind === "read" && !allowed.includes("read")) {
      throw new ApiError(403, "Este token é somente leitura e não autoriza esta rota.");
    }
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  const minLen =
    (kind === "write" ? WRITE_TOKEN_PREFIX.length : READ_ONLY_TOKEN_PREFIX.length) + 32;
  if (token.length < minLen) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }

  const tokenHash = hashApiToken(token);
  const snap = await db.collection(API_TOKENS_COLLECTION).doc(tokenHash).get();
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
  const storedKind: ApiTokenKind =
    data.kind === "write" || String(data.prefix ?? "").startsWith(WRITE_TOKEN_PREFIX)
      ? "write"
      : "read";
  if (storedKind !== kind || !allowed.includes(storedKind)) {
    throw new ApiError(403, "Este token não autoriza esta rota.");
  }
  const empresaId = typeof data.empresa_id === "string" ? data.empresa_id : "";
  if (!empresaId) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }
  if (data.expires_at instanceof Timestamp && data.expires_at.toMillis() < Date.now()) {
    throw new ApiError(401, "Token inválido ou revogado.");
  }

  await snap.ref.update({ last_used_at: Timestamp.now() }).catch(() => undefined);

  const label =
    typeof data.label === "string" && data.label.trim()
      ? data.label.trim().slice(0, 80)
      : kind === "write"
        ? "api_token_rw"
        : "api_token_ro";

  return { empresaId, tokenId: snap.id, kind: storedKind, label };
}

/** @deprecated use authenticateApiToken(req, ["read","write"]) */
export async function authenticateLookupBearer(req: Request): Promise<{
  empresaId: string;
  tokenId: string;
}> {
  const auth = await authenticateApiToken(req, ["read", "write"]);
  return { empresaId: auth.empresaId, tokenId: auth.tokenId };
}

export const hashLookupToken = hashApiToken;
export const mintLookupTokenPlain = () => mintApiTokenPlain("read");
