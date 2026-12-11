import fs from "node:fs";
import path from "node:path";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

type Etapa = "novo" | "qualificando" | "reuniao_agendada" | "proposta" | "ganho" | "perdido";

interface ConversionEventDef {
  key: string;
  label: string;
  order: number;
  target_etapa: Etapa | null;
}

const DEFAULT_EVENTS: ConversionEventDef[] = [
  { key: "cadastro", label: "Cadastro", order: 0, target_etapa: "qualificando" },
  { key: "ativacao", label: "Ativação", order: 1, target_etapa: "qualificando" },
  { key: "assinatura", label: "Assinatura", order: 2, target_etapa: "ganho" },
];

const RANK: Record<Etapa, number> = {
  novo: 0,
  qualificando: 1,
  reuniao_agendada: 2,
  proposta: 3,
  ganho: 4,
  perdido: -1,
};

function argValue(flag: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? (process.argv[idx + 1] ?? "").trim() : "";
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const v = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : "";
}

function normalizePhone(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\D/g, "");
}

function parseDate(raw: unknown): Date | null {
  if (raw == null || raw === "" || raw === false || raw === "false" || raw === "0") return null;
  if (raw === true || raw === "true" || raw === "1") return new Date();
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const d = new Date(raw > 10_000_000_000 ? raw : raw * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === "string") {
    const d = new Date(raw.trim());
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function parseCsv(content: string): Record<string, string>[] {
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const sep = lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const splitLine = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().trim());
  return lines.slice(1).map((line) => {
    const cols = splitLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? "";
    });
    return row;
  });
}

function sourceLabel(data: Record<string, unknown>): string {
  if (data.fonte_importacao === "meta_form") return "Formulário Meta";
  if (data.fonte_importacao === "whatsapp_bot" || data.origem === "whatsapp") return "WhatsApp";
  if (data.fonte_importacao === "manychat") return "ManyChat";
  if (data.fonte_importacao === "hubspot") return "HubSpot";
  if (data.fonte_importacao === "snov" || data.origem === "outbound_snov") return "Outbound Snov";
  if (data.origem === "meta_ads") return "Meta Ads";
  if (data.origem === "site") return "Site";
  return String(data.fonte_importacao || data.origem || "Outro");
}

function advanceEtapa(current: Etapa, targets: (Etapa | null)[]): Etapa {
  let next = current;
  for (const target of targets) {
    if (!target) continue;
    if (next === "perdido" || RANK[target] > RANK[next]) {
      next = target;
    }
  }
  return next;
}

async function main() {
  const empresaId = argValue("--empresa-id");
  const inputPath = argValue("--input");
  const dryRun = process.argv.includes("--dry-run");
  const projectId = argValue("--project") || "aicrm-7246d";

  if (!empresaId || !inputPath) {
    console.error(
      "Uso: npx tsx scripts/backfill-conversions.ts --empresa-id <id> --input <arquivo.csv|json> [--dry-run]",
    );
    process.exit(1);
  }

  initializeApp({ credential: applicationDefault(), projectId });
  const db = getFirestore();

  const configSnap = await db.collection("conversion_events_config").doc(empresaId).get();
  const events: ConversionEventDef[] =
    configSnap.exists && Array.isArray(configSnap.data()?.events) && configSnap.data()?.events.length
      ? (configSnap.data()?.events as ConversionEventDef[])
      : DEFAULT_EVENTS;

  const rawText = fs.readFileSync(path.resolve(inputPath), "utf8");
  const rows: Record<string, unknown>[] = inputPath.endsWith(".json")
    ? (JSON.parse(rawText) as Record<string, unknown>[])
    : parseCsv(rawText);

  const byEmail = new Map<string, Record<string, Date>>();
  const byPhone = new Map<string, Record<string, Date>>();

  for (const row of rows) {
    const email = normalizeEmail(row.email);
    const phone = normalizePhone(row.telefone ?? row.whatsapp ?? row.phone);
    if (!email && !phone) continue;

    const eventMap: Record<string, Date> = {};
    for (const ev of events) {
      const dt = parseDate(row[ev.key]);
      if (dt) eventMap[ev.key] = dt;
    }
    if (Object.keys(eventMap).length === 0) continue;

    const mergeInto = (target: Map<string, Record<string, Date>>, key: string) => {
      const prev = target.get(key) ?? {};
      for (const [k, d] of Object.entries(eventMap)) {
        if (!prev[k] || d < prev[k]) prev[k] = d;
      }
      target.set(key, prev);
    };
    if (email) mergeInto(byEmail, email);
    if (phone) mergeInto(byPhone, phone);
  }

  const leadsSnap = await db.collection("leads").where("empresa_id", "==", empresaId).get();

  const stats = new Map<string, { total: number; counts: Record<string, number> }>();
  let matched = 0;
  let updated = 0;

  for (const doc of leadsSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    const src = sourceLabel(data);
    const agg = stats.get(src) ?? { total: 0, counts: {} };
    agg.total += 1;

    const existingConv: Record<string, unknown> = {
      ...(data.eventos_conversao && typeof data.eventos_conversao === "object"
        ? (data.eventos_conversao as Record<string, unknown>)
        : {}),
    };
    const email = normalizeEmail(data.email);
    const phone = normalizePhone(data.telefone_normalizado ?? data.telefone);
    const incoming = (email && byEmail.get(email)) || (phone && byPhone.get(phone)) || null;

    const patch: Record<string, unknown> = {};
    const appliedTargets: (Etapa | null)[] = [];

    if (incoming) {
      matched += 1;
      for (const ev of events) {
        const dt = incoming[ev.key];
        if (!dt) continue;
        if (!existingConv[ev.key]) {
          patch[`eventos_conversao.${ev.key}`] = Timestamp.fromDate(dt);
          existingConv[ev.key] = Timestamp.fromDate(dt);
        }
        appliedTargets.push(ev.target_etapa);
      }
    }

    const currentEtapa = (typeof data.etapa === "string" ? data.etapa : "novo") as Etapa;
    const nextEtapa = advanceEtapa(currentEtapa, appliedTargets);
    if (nextEtapa !== currentEtapa) {
      patch.etapa = nextEtapa;
    }

    if (Object.keys(patch).length > 0) {
      updated += 1;
      if (!dryRun) {
        patch.updated_at = Timestamp.now();
        await doc.ref.update(patch);
      }
    }

    for (const ev of events) {
      if (existingConv[ev.key]) {
        agg.counts[ev.key] = (agg.counts[ev.key] ?? 0) + 1;
      }
    }
    stats.set(src, agg);
  }

  // Output ONLY aggregates (zero PII)
  console.log(
    JSON.stringify(
      {
        dry_run: dryRun,
        empresa_id: empresaId,
        leads_total: leadsSnap.size,
        leads_matched: matched,
        leads_updated: updated,
        events: events.map((e) => e.key),
        by_source: Array.from(stats.entries()).map(([source, row]) => ({
          source,
          leads: row.total,
          ...Object.fromEntries(events.map((e) => [e.key, row.counts[e.key] ?? 0])),
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Erro no backfill.");
  process.exit(1);
});
