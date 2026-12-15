import { createHash } from "node:crypto";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

function arg(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : "";
  if (!value || value.startsWith("--")) {
    console.error(`Informe ${name}.`);
    process.exit(1);
  }
  return value.trim();
}

const token = process.argv.includes("--token") ? arg("--token") : "";
const hashArg = process.argv.includes("--hash") ? arg("--hash") : "";
if (!token && !hashArg) {
  console.error("Use --token <valor> ou --hash <sha256>.");
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: "aicrm-7246d" });
const db = getFirestore();
const tokenHash = hashArg || createHash("sha256").update(token).digest("hex");
const ref = db.collection("lookup_tokens").doc(tokenHash);
const snap = await ref.get();
if (!snap.exists) {
  console.error("Token não encontrado.");
  process.exit(1);
}
await ref.update({ ativo: false, revoked_at: Timestamp.now() });
console.log(`revogado: ${tokenHash.slice(0, 12)}… label=${snap.data()?.label ?? ""}`);
