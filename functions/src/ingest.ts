import { createHash, createHmac, timingSafeEqual } from "crypto";
import { Timestamp, type DocumentData, type DocumentReference } from "firebase-admin/firestore";
import { onRequest, type Request } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { REGION } from "./params";
import { assertRateLimit } from "./rateLimit";
import {
  WRITE_TOKEN_PREFIX,
  authenticateApiToken,
  extractBearerToken,
  rejectReadOnlyBearerOnWriteRoutes,
  type ApiTokenAuth,
} from "./apiTokenAuth";
import {
  ETAPAS,
  FONTES_IMPORTACAO,
  ORIGENS,
  URGENCIAS,
  clipText,
  normalizeEmail,
  optionalPhone,
  phoneLookupVariants,
  type Etapa,
  type Origem,
} from "./validate";

type WriteProvenance = { via: "api_token_rw"; token_label: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const UTM_KEYS = ["source", "medium", "campaign", "content", "term"] as const;
const EVENT_KEYS = ["cadastro", "primeira_avaliacao", "creditos_esgotados", "pagante"] as const;
const ESTAGIOS = ["lead", "conta_criada", "cadastro", "primeira_avaliacao", "pago", "pagante"] as const;
const EVENTOS = [
  "cadastro",
  "conta_criada",
  "primeira_avaliacao",
  "pago",
  "pagante",
  "creditos_esgotados",
] as const;

type EventKey = (typeof EVENT_KEYS)[number];
type IngestResult = {
  ok: true;
  lead_id: string;
  criado: boolean;
  atualizado: string[];
  etapa: Etapa;
};

const RANK: Record<Etapa, number> = {
  novo: 0,
  qualificando: 1,
  reuniao_agendada: 2,
  proposta: 3,
  ganho: 4,
  perdido: -1,
};

function header(req: Request, name: string): string {
  return (req.get(name) ?? "").trim();
}

function sameHex(expected: string, provided: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(provided.trim().toLowerCase());
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function asEtapa(value: unknown): Etapa | null {
  return typeof value === "string" && (ETAPAS as readonly string[]).includes(value)
    ? (value as Etapa)
    : null;
}

function asOrigem(value: unknown): Origem | null {
  return typeof value === "string" && (ORIGENS as readonly string[]).includes(value)
    ? (value as Origem)
    : null;
}

function textOf(data: DocumentData, key: string): string {
  const value = data[key];
  return typeof value === "string" ? value.trim() : "";
}

function choice<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new ApiError(400, `Valor inválido em ${label}.`);
}

function optionalChoice<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T | null {
  if (value == null || value === "") return null;
  return choice(value, allowed, label);
}

function eventKeyOf(value: string): EventKey | null {
  if (value === "conta_criada" || value === "cadastro") return "cadastro";
  if (value === "primeira_avaliacao") return "primeira_avaliacao";
  if (value === "pago" || value === "pagante") return "pagante";
  if (value === "creditos_esgotados") return "creditos_esgotados";
  return null;
}

function parseWhen(value: unknown, label: string): Date | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value > 10_000_000_000 ? value : value * 1000);
    if (!Number.isNaN(date.getTime())) return date;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  throw new ApiError(400, `Data inválida em ${label}.`);
}

function floorFor(key: EventKey, current: Etapa | null): Etapa | null {
  if (key === "pagante") return "ganho";
  if (key === "cadastro") return "qualificando";
  if (key === "primeira_avaliacao") {
    if (!current || current === "novo" || current === "perdido") return "qualificando";
    return null;
  }
  return null;
}

function advanceTo(current: Etapa | null, floors: Etapa[], requested: Etapa | null, conversion: boolean) {
  const pick = (base: Etapa): Etapa => {
    let etapa = base;
    for (const floor of floors) {
      if (RANK[floor] > RANK[etapa]) etapa = floor;
    }
    if (!conversion && requested && requested !== "perdido" && RANK[requested] > RANK[etapa]) {
      etapa = requested;
    }
    return etapa;
  };
  if (!current || current === "perdido") {
    if (current === "perdido" && !conversion) return { etapa: "perdido" as Etapa, reopened: false };
    return { etapa: pick("novo"), reopened: current === "perdido" };
  }
  return { etapa: pick(current), reopened: false };
}

async function findLead(empresaId: string, email: string, phone: string, metaLeadId: string) {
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

  const byMeta = await first("meta_lead_id", metaLeadId);
  if (byMeta) return byMeta;
  const byEmail = await first("email", email);
  if (byEmail) return byEmail;
  if (!phone) return null;
  for (const variant of phoneLookupVariants(phone)) {
    const byNorm = await first("telefone_normalizado", variant);
    if (byNorm) return byNorm;
    const byPhone = await first("telefone", variant);
    if (byPhone) return byPhone;
    const plus = await first("telefone", `+${variant}`);
    if (plus) return plus;
  }
  return null;
}

function sendError(
  res: { status: (code: number) => { json: (body: unknown) => void } },
  error: unknown,
) {
  if (error instanceof ApiError && error.status === 404) {
    res.status(404).json({ ok: false, motivo: "lead_nao_encontrado" });
    return;
  }
  if (error instanceof ApiError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error(error instanceof Error ? error.message : "ingest failed");
  res.status(500).json({ error: "Não foi possível gravar o lead." });
}

async function previousResult(empresaId: string, idempotencyKey: string): Promise<IngestResult | null> {
  if (!idempotencyKey) return null;
  const hash = createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 32);
  const ref = db.collection("ingest_log").doc(`${empresaId}_${hash}`);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const exp = snap.get("exp");
  if (!(exp instanceof Timestamp) || exp.toMillis() <= Date.now()) {
    await ref.delete();
    return null;
  }
  const stored = snap.get("resultado");
  if (!stored || stored.ok !== true || typeof stored.lead_id !== "string") return null;
  return stored as IngestResult;
}

async function remember(empresaId: string, idempotencyKey: string, resultado: IngestResult) {
  if (!idempotencyKey) return;
  const hash = createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 32);
  await db.collection("ingest_log").doc(`${empresaId}_${hash}`).set({
    empresa_id: empresaId,
    resultado,
    created_at: Timestamp.now(),
    exp: Timestamp.fromMillis(Date.now() + 30 * DAY_MS),
  });
}

async function upsert(
  empresaId: string,
  body: Record<string, unknown>,
  provenance: WriteProvenance | null = null,
): Promise<IngestResult> {
  const email = body.email == null || body.email === "" ? "" : normalizeEmail(body.email);
  const phone = optionalPhone(body.telefone ?? body.whatsapp);
  const metaLeadId = clipText(body.meta_lead_id, 80);
  const estagio = optionalChoice(body.estagio, ESTAGIOS, "estagio");
  const evento = optionalChoice(body.evento, EVENTOS, "evento");
  const requested = optionalChoice(body.etapa, ETAPAS, "etapa");
  if (requested === "perdido") {
    throw new ApiError(400, "A ingestão não marca lead como perdido.");
  }
  const incomingOrigem = optionalChoice(body.origem, ORIGENS, "origem");
  const fonte = optionalChoice(body.fonte_importacao, FONTES_IMPORTACAO, "fonte_importacao");
  const urgencia = optionalChoice(body.urgencia, URGENCIAS, "urgencia");
  const anuncio = readIncomingAnuncio(body.anuncio);
  const ocorrido = parseWhen(body.ocorrido_em, "ocorrido_em");

  const eventTimes = new Map<EventKey, Date>();
  if (body.eventos != null) {
    if (typeof body.eventos !== "object" || Array.isArray(body.eventos)) {
      throw new ApiError(400, "Valor inválido em eventos.");
    }
    for (const [key, value] of Object.entries(body.eventos as Record<string, unknown>)) {
      const eventKey = eventKeyOf(key);
      if (!eventKey) throw new ApiError(400, "Valor inválido em eventos.");
      const when = parseWhen(value, `eventos.${key}`);
      if (when) eventTimes.set(eventKey, when);
    }
  }
  for (const token of [estagio, evento]) {
    if (!token || token === "lead") continue;
    const eventKey = eventKeyOf(token);
    if (eventKey && !eventTimes.has(eventKey)) {
      eventTimes.set(eventKey, ocorrido ?? new Date());
    }
  }
  const conversion = [...eventTimes.keys()].some((key) => key !== "creditos_esgotados");

  const existing = await findLead(empresaId, email, phone, metaLeadId);
  if (!existing && !email && !phone) {
    if (conversion) throw new ApiError(404, "lead_nao_encontrado");
    throw new ApiError(400, "Informe o e-mail ou o telefone.");
  }

  const data = existing?.data() ?? {};
  const currentEtapa = asEtapa(data.etapa);
  const floors: Etapa[] = [];
  for (const key of eventTimes.keys()) {
    const floor = floorFor(key, currentEtapa);
    if (floor) floors.push(floor);
  }
  const stage = advanceTo(currentEtapa, floors, requested, conversion);
  const atualizado: string[] = [];
  const patch: Record<string, unknown> = { updated_at: Timestamp.now() };
  const now = Timestamp.now();

  const fill = (field: string, incoming: string, max: number) => {
    const next = clipText(incoming, max);
    if (!next || textOf(data, field)) return;
    patch[field] = next;
    atualizado.push(field);
  };

  if (provenance) {
    patch.via = provenance.via;
    patch.api_token_label = provenance.token_label;
  }

  if (!existing) {
    patch.empresa_id = empresaId;
    patch.created_at = now;
    patch.imported_at = now;
    patch.nome = clipText(body.nome, 120) || "Lead";
    patch.telefone = phone;
    patch.telefone_normalizado = phone;
    patch.email = email || null;
    patch.empresa = clipText(body.empresa, 160) || null;
    patch.segmento = clipText(body.segmento, 80) || null;
    patch.demanda = clipText(body.demanda, 500) || null;
    patch.volume = clipText(body.volume, 80) || null;
    patch.urgencia = urgencia ?? "media";
    patch.sentimento = "neutro";
    patch.nota = 5;
    patch.handoff = false;
    patch.proximo_passo = clipText(body.proximo_passo, 300) || null;
    patch.data_proximo_passo = null;
    patch.responsavel = clipText(body.responsavel, 80) || null;
    patch.origem = incomingOrigem ?? "outro";
    patch.etapa = stage.etapa;
    patch.fonte_importacao = fonte ?? (provenance ? "app" : null);
    patch.meta_lead_id = metaLeadId || null;
    patch.form_id = clipText(body.form_id, 40) || null;
    patch.campanha = clipText(body.campanha, 180) || null;
    patch.produto = clipText(body.produto, 80) || null;
    patch.resumo = clipText(body.resumo, 2000) || null;
    patch.anuncio = anuncio;
    const utm = readIncomingUtm(body.utm);
    patch.utm = utm;
  } else {
    fill("nome", String(body.nome ?? ""), 120);
    fill("email", email, 160);
    if (phone && !textOf(data, "telefone")) {
      patch.telefone = phone;
      patch.telefone_normalizado = phone;
      atualizado.push("telefone");
    }
    fill("campanha", String(body.campanha ?? ""), 180);
    fill("produto", String(body.produto ?? ""), 80);
    fill("form_id", String(body.form_id ?? ""), 40);
    fill("meta_lead_id", metaLeadId, 80);
    fill("fonte_importacao", fonte ?? "", 40);
    fill("empresa", String(body.empresa ?? ""), 160);
    fill("segmento", String(body.segmento ?? ""), 80);
    fill("demanda", String(body.demanda ?? ""), 500);
    fill("volume", String(body.volume ?? ""), 80);
    fill("proximo_passo", String(body.proximo_passo ?? ""), 300);
    fill("responsavel", String(body.responsavel ?? ""), 80);
    if (urgencia && urgenciaRank(urgencia) > urgenciaRank(textOf(data, "urgencia"))) {
      patch.urgencia = urgencia;
      atualizado.push("urgencia");
    }
    if (anuncio && !hasAnuncio(data.anuncio)) {
      patch.anuncio = anuncio;
      atualizado.push("anuncio");
    }
    if (!textOf(data, "resumo") && clipText(body.resumo, 2000)) {
      patch.resumo = clipText(body.resumo, 2000);
      atualizado.push("resumo");
    }
    const origem = chooseOrigem(asOrigem(data.origem), incomingOrigem);
    if (origem !== asOrigem(data.origem)) {
      patch.origem = origem;
      atualizado.push("origem");
    }
    if (!textOf(data, "imported_at") && !(data.imported_at instanceof Timestamp)) {
      patch.imported_at = now;
      atualizado.push("imported_at");
    }
    mergeUtm(data.utm, readIncomingUtm(body.utm), patch, atualizado);
  }

  if (stage.reopened) {
    const note = `Reaberto pela ingestão (${[...eventTimes.keys()].join(", ")}).`;
    const previous = textOf(data, "resumo");
    patch.resumo = clipText(previous ? `${previous} ${note}` : note, 2000);
    if (!atualizado.includes("resumo")) atualizado.push("resumo");
  }
  if (!existing || stage.etapa !== currentEtapa) {
    patch.etapa = stage.etapa;
    if (existing) atualizado.push("etapa");
  }

  const newEvents = applyEvents(data.eventos_app, eventTimes, patch, atualizado);
  const ref: DocumentReference = existing?.ref ?? db.collection("leads").doc();
  if (existing) await ref.update(patch);
  else await ref.set(patch);

  if (newEvents.length || stage.reopened) {
    const prefix = provenance ? `[${provenance.via}:${provenance.token_label}] ` : "";
    const conteudo = clipText(
      `${prefix}Evento do app: ${newEvents.join(", ") || "reabertura"}. Etapa: ${stage.etapa}.`,
      4000,
    );
    await db.collection("interacoes").add({
      empresa_id: empresaId,
      lead_id: ref.id,
      tipo: "evento_app",
      conteudo,
      created_at: now,
      ...(provenance
        ? { via: provenance.via, api_token_label: provenance.token_label }
        : {}),
    });
  }

  return {
    ok: true,
    lead_id: ref.id,
    criado: !existing,
    atualizado: existing ? atualizado : [],
    etapa: stage.etapa,
  };
}

function chooseOrigem(current: Origem | null, incoming: Origem | null): Origem {
  if (!current || current === "outro") return incoming ?? current ?? "outro";
  return current;
}

function urgenciaRank(value: string): number {
  if (value === "baixa") return 0;
  if (value === "media") return 1;
  if (value === "alta") return 2;
  return -1;
}

function hasAnuncio(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length);
}

function readIncomingAnuncio(value: unknown): Record<string, string> | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Valor inválido em anuncio.");
  }
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const name = clipText(key, 40);
    const text = clipText(item, 200);
    if (!name || !text || name in out) continue;
    if (Object.keys(out).length >= 12) break;
    out[name] = text;
  }
  return Object.keys(out).length ? out : null;
}

function readIncomingUtm(value: unknown): Record<string, string> | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Valor inválido em utm.");
  }
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const text = clipText((value as Record<string, unknown>)[key], 120);
    if (text) utm[key] = text;
  }
  return Object.keys(utm).length ? utm : null;
}

function mergeUtm(
  current: unknown,
  incoming: Record<string, string> | null,
  patch: Record<string, unknown>,
  atualizado: string[],
) {
  if (!incoming) return;
  const base =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};
  let changed = false;
  for (const key of UTM_KEYS) {
    const existing = typeof base[key] === "string" ? base[key].trim() : "";
    if (!existing && incoming[key]) {
      base[key] = incoming[key];
      atualizado.push(`utm.${key}`);
      changed = true;
    }
  }
  if (changed) patch.utm = base;
}

function applyEvents(
  current: unknown,
  eventTimes: Map<EventKey, Date>,
  patch: Record<string, unknown>,
  atualizado: string[],
): EventKey[] {
  const written: EventKey[] = [];
  const base =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};
  for (const [key, when] of eventTimes) {
    if (base[key]) continue;
    base[key] = Timestamp.fromDate(when);
    written.push(key);
    atualizado.push(`eventos_app.${key}`);
  }
  if (written.length) patch.eventos_app = base;
  return written;
}

async function resolveIngestAuth(
  req: Request,
  raw: Buffer,
): Promise<{ empresaId: string; rateKey: string; provenance: WriteProvenance | null }> {
  const bearer = extractBearerToken(req);
  if (bearer) {
    if (bearer.startsWith(WRITE_TOKEN_PREFIX)) {
      const auth: ApiTokenAuth = await authenticateApiToken(req, ["write"]);
      return {
        empresaId: auth.empresaId,
        rateKey: auth.tokenId,
        provenance: { via: "api_token_rw", token_label: auth.label },
      };
    }
    throw new ApiError(403, "Este token não autoriza esta rota.");
  }

  const keyId = header(req, "x-aicrm-key-id");
  const timestamp = header(req, "x-aicrm-timestamp");
  const signature = header(req, "x-aicrm-signature");
  if (!keyId || !timestamp || !signature) {
    throw new ApiError(401, "Informe a chave, o timestamp e a assinatura.");
  }
  if (!/^[\w-]{6,80}$/.test(keyId)) throw new ApiError(401, "Chave não encontrada.");
  if (!/^\d{10,11}$/.test(timestamp)) {
    throw new ApiError(401, "Timestamp fora da janela de 5 minutos.");
  }
  const skew = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (skew > 5 * 60) throw new ApiError(401, "Timestamp fora da janela de 5 minutos.");

  const key = await db.collection("ingest_keys").doc(keyId).get();
  const secret = String(key.get("secret") ?? "");
  const empresaId = String(key.get("empresa_id") ?? "");
  if (!key.exists || !secret || !empresaId) throw new ApiError(401, "Chave não encontrada.");
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(raw).digest("hex");
  if (!sameHex(expected, signature)) throw new ApiError(401, "Assinatura inválida.");
  return { empresaId, rateKey: keyId, provenance: null };
}

async function handle(req: Request): Promise<IngestResult> {
  if (req.method !== "POST") throw new ApiError(405, "Use POST.");

  const raw = req.rawBody;
  if (!raw || raw.length === 0) throw new ApiError(400, "O corpo da requisição está vazio.");
  if (raw.length > 100_000) throw new ApiError(400, "O corpo da requisição é grande demais.");

  const { empresaId, rateKey, provenance } = await resolveIngestAuth(req, raw);
  await assertRateLimit(provenance ? "escrita" : "ingest", rateKey);
  const idempotencyKey = header(req, "x-idempotency-key").slice(0, 200);
  const cached = await previousResult(empresaId, idempotencyKey);
  if (cached) return cached;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new ApiError(400, "O corpo precisa ser JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "O corpo precisa ser um objeto JSON.");
  }

  const resultado = await upsert(empresaId, parsed as Record<string, unknown>, provenance);
  await remember(empresaId, idempotencyKey, resultado);
  return resultado;
}

export const ingestLead = onRequest(
  {
    region: REGION,
    invoker: "public",
    timeoutSeconds: 60,
  },
  async (req, res) => {
    try {
      rejectReadOnlyBearerOnWriteRoutes(req);
      res.json(await handle(req));
    } catch (error) {
      sendError(res, error);
    }
  },
);
