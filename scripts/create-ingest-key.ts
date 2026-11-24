import { randomBytes } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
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

const empresaId = arg("--empresa");
const label = arg("--label");
if (!/^[A-Za-z0-9]{10,128}$/.test(empresaId)) {
  console.error("empresa_id inválido.");
  process.exit(1);
}

initializeApp({ projectId: "aicrm-7246d" });
const db = getFirestore();
const keyId = `ik_${randomBytes(9).toString("hex")}`;
const secret = randomBytes(32).toString("hex");

await db.collection("ingest_keys").doc(keyId).set({
  empresa_id: empresaId,
  secret,
  label: label.slice(0, 80),
  created_at: Timestamp.now(),
});

console.log(`key_id: ${keyId}`);
console.log(`secret: ${secret}`);
console.log("Guarde o segredo agora. Ele não será mostrado de novo.");
