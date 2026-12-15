import { createHash, randomBytes } from "node:crypto";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const PREFIX = {
  read: "aicrm_ro_",
  write: "aicrm_rw_",
} as const;

function arg(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : "";
  if (!value || value.startsWith("--")) {
    console.error(`Informe ${name}.`);
    process.exit(1);
  }
  return value.trim();
}

function optionalArg(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : "";
  if (!value || value.startsWith("--")) return "";
  return value.trim();
}

const kindRaw = optionalArg("--kind") || "read";
if (kindRaw !== "read" && kindRaw !== "write") {
  console.error('Use --kind read|write.');
  process.exit(1);
}
const kind = kindRaw as "read" | "write";
const empresaId = arg("--empresa");
const label = arg("--label");
const expiresDaysRaw = optionalArg("--expires-days");
if (!/^[A-Za-z0-9]{10,128}$/.test(empresaId)) {
  console.error("empresa_id inválido.");
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: "aicrm-7246d" });
const db = getFirestore();

const prefix = PREFIX[kind];
const plain = `${prefix}${randomBytes(32).toString("base64url")}`;
const tokenHash = createHash("sha256").update(plain).digest("hex");
const expiresAt =
  expiresDaysRaw && Number.isFinite(Number(expiresDaysRaw))
    ? Timestamp.fromMillis(Date.now() + Number(expiresDaysRaw) * 24 * 60 * 60 * 1000)
    : null;

await db.collection("lookup_tokens").doc(tokenHash).set({
  empresa_id: empresaId,
  token_hash: tokenHash,
  prefix,
  kind,
  label: label.slice(0, 80),
  ativo: true,
  expires_at: expiresAt,
  last_used_at: null,
  created_at: Timestamp.now(),
});

console.log(`empresa_id: ${empresaId}`);
console.log(`kind: ${kind}`);
console.log(`label: ${label}`);
console.log(`token: ${plain}`);
console.log("Guarde o token agora. Só o hash ficou no Firestore; o valor não será mostrado de novo.");
