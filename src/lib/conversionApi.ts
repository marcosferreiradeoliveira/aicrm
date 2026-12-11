import { getFunctions, httpsCallable } from "firebase/functions";
import { doc, getDoc } from "firebase/firestore";
import {
  DEFAULT_CONVERSION_EVENTS,
  type ConversionEventDef,
  type Lead,
} from "../types/crm";
import { app, db } from "./firebase";

const functions = getFunctions(app, "southamerica-east1");

export async function fetchConversionEventsConfig(
  empresaId: string,
): Promise<ConversionEventDef[]> {
  try {
    const snap = await getDoc(doc(db, "conversion_events_config", empresaId));
    if (!snap.exists()) return DEFAULT_CONVERSION_EVENTS;
    const raw = snap.data()?.events;
    if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_CONVERSION_EVENTS;
    return raw
      .filter((item): item is ConversionEventDef => Boolean(item && typeof item === "object" && item.key && item.label))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  } catch {
    return DEFAULT_CONVERSION_EVENTS;
  }
}

export async function saveConversionEventsConfig(
  events: ConversionEventDef[],
): Promise<ConversionEventDef[]> {
  const call = httpsCallable<{ events: ConversionEventDef[] }, { events: ConversionEventDef[] }>(
    functions,
    "conversionSalvarConfig",
  );
  const res = await call({ events });
  return res.data.events;
}

/**
 * Returns a unified map of conversion event keys -> ISO timestamp for a lead,
 * merging `eventos_conversao` with legacy `eventos_app` fields.
 */
export function getLeadConversionMap(lead: Lead): Record<string, string> {
  const result: Record<string, string> = {};
  if (lead.eventos_app) {
    if (lead.eventos_app.cadastro) result.cadastro = lead.eventos_app.cadastro;
    if (lead.eventos_app.primeira_avaliacao) {
      result.primeira_avaliacao = lead.eventos_app.primeira_avaliacao;
    }
    if (lead.eventos_app.creditos_esgotados) {
      result.creditos_esgotados = lead.eventos_app.creditos_esgotados;
    }
    if (lead.eventos_app.pagante) {
      result.pagante = lead.eventos_app.pagante;
      result.assinatura = lead.eventos_app.pagante;
    }
  }
  if (lead.eventos_conversao) {
    for (const [k, v] of Object.entries(lead.eventos_conversao)) {
      if (v) result[k] = v;
    }
  }
  return result;
}

export function getLeadSourceLabel(lead: Lead): string {
  if (lead.fonte_importacao === "meta_form") return "Formulário Meta";
  if (lead.fonte_importacao === "whatsapp_bot" || lead.origem === "whatsapp") return "WhatsApp";
  if (lead.fonte_importacao === "manychat") return "ManyChat";
  if (lead.fonte_importacao === "hubspot") return "HubSpot";
  if (lead.fonte_importacao === "snov" || lead.origem === "outbound_snov") return "Outbound Snov";
  if (lead.fonte_importacao === "brevo" || lead.origem === "email") return "E-mail";
  if (lead.origem === "meta_ads") return "Meta Ads";
  if (lead.origem === "site") return "Site";
  if (lead.origem === "instagram") return "Instagram";
  if (lead.origem === "linkedin") return "LinkedIn";
  if (lead.origem === "indicacao") return "Indicação";
  return "Outro";
}
