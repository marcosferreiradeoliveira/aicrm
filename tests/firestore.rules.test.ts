import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, Timestamp } from "firebase/firestore";

const ORACULO = "bQvulZJke2E9PUECLTDL";
const BUILD = "7lIWxE2MOyEQGDwZZq6z";

let env: RulesTestEnvironment;

function lead(empresaId: string, extra: Record<string, unknown> = {}) {
  return {
    empresa_id: empresaId,
    nome: "Pessoa",
    telefone: "5521985015148",
    telefone_normalizado: "5521985015148",
    empresa: null,
    segmento: null,
    demanda: null,
    volume: null,
    urgencia: "media",
    sentimento: "neutro",
    nota: 5,
    origem: "meta_ads",
    etapa: "novo",
    resumo: null,
    handoff: false,
    proximo_passo: null,
    data_proximo_passo: null,
    responsavel: null,
    created_at: Timestamp.now(),
    updated_at: Timestamp.now(),
    email: "pessoa@example.com",
    meta_lead_id: null,
    fonte_importacao: "meta_form",
    ...extra,
  };
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-aicrm-rules",
    firestore: {
      rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"),
    },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "membros/oraculo"), { empresa_id: ORACULO, papel: "dono" });
    await setDoc(doc(db, "membros/build"), { empresa_id: BUILD, papel: "dono" });
    await setDoc(doc(db, "leads/build-lead"), lead(BUILD, { nome: "Build" }));
    await setDoc(doc(db, "leads/oraculo-com-eventos"), lead(ORACULO, {
      campanha: "Avalie seu projeto | Lead Form | Nov26",
      eventos_app: { cadastro: Timestamp.now() },
      produto: "Oráculo Cultural",
    }));
    await setDoc(doc(db, "ingest_keys/ik_teste"), {
      empresa_id: ORACULO,
      secret: "nao-usar",
      created_at: Timestamp.now(),
    });
  });
});

after(async () => {
  await env.cleanup();
});

test("membro do Oráculo não lê lead da Build AI", async () => {
  const db = env.authenticatedContext("oraculo").firestore();
  await assertFails(getDoc(doc(db, "leads/build-lead")));
});

test("cliente não lê ingest_keys", async () => {
  const db = env.authenticatedContext("oraculo").firestore();
  await assertFails(getDoc(doc(db, "ingest_keys/ik_teste")));
});

test("update com e-mail e sem telefone passa", async () => {
  const db = env.authenticatedContext("oraculo").firestore();
  await assertSucceeds(setDoc(doc(db, "leads/so-email"), lead(ORACULO, {
    telefone: "",
    telefone_normalizado: "",
    email: "so-email@example.com",
  })));
});

test("origem meta_ads passa", async () => {
  const db = env.authenticatedContext("oraculo").firestore();
  await assertSucceeds(setDoc(doc(db, "leads/meta"), lead(ORACULO, {
    email: "meta@example.com",
    origem: "meta_ads",
  })));
});

test("mudar empresa_id falha", async () => {
  const db = env.authenticatedContext("oraculo").firestore();
  await assertFails(updateDoc(doc(db, "leads/oraculo-com-eventos"), { empresa_id: BUILD }));
});

test("editar um lead que já tem eventos_app e campanha passa", async () => {
  const db = env.authenticatedContext("oraculo").firestore();
  await assertSucceeds(updateDoc(doc(db, "leads/oraculo-com-eventos"), {
    nome: "Pessoa atualizada",
    updated_at: Timestamp.now(),
  }));
});
