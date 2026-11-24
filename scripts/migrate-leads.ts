import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const apply = process.argv.includes("--apply");

function phoneDigits(value: unknown): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith("55")) {
    digits = `55${digits}`;
  }
  return digits.length >= 8 && digits.length <= 32 ? digits : "";
}

function normalizedEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) return null;
  return email;
}

initializeApp({ projectId: "aicrm-7246d" });
const db = getFirestore();
const snap = await db.collection("leads").get();

let scanned = 0;
let emailChanges = 0;
let phoneChanges = 0;
let unchanged = 0;
let invalidEmail = 0;

for (const item of snap.docs) {
  scanned += 1;
  const data = item.data();
  const patch: Record<string, string> = {};
  if (typeof data.email === "string" && data.email.trim()) {
    const email = normalizedEmail(data.email);
    if (!email) invalidEmail += 1;
    else if (email !== data.email) patch.email = email;
  }
  const digits = phoneDigits(data.telefone_normalizado || data.telefone);
  if (digits && digits !== data.telefone_normalizado) patch.telefone_normalizado = digits;
  if (Object.keys(patch).length === 0) {
    unchanged += 1;
    continue;
  }
  if (patch.email) emailChanges += 1;
  if (patch.telefone_normalizado) phoneChanges += 1;
  if (apply) await item.ref.update(patch);
}

console.log(
  JSON.stringify({
    modo: apply ? "apply" : "dry-run",
    scanned,
    unchanged,
    emailChanges,
    phoneChanges,
    invalidEmail,
  }),
);
