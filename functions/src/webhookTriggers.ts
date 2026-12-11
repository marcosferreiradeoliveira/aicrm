import { Timestamp } from "firebase-admin/firestore";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { REGION } from "./params";
import { dispatchTenantWebhook } from "./webhooks";

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && value.trim()) return value;
  return null;
}

function leadPayload(leadId: string, data: Record<string, unknown>): Record<string, unknown> {
  return {
    lead_id: leadId,
    nome: data.nome ?? null,
    telefone: data.telefone ?? null,
    email: data.email ?? null,
    empresa: data.empresa ?? null,
    segmento: data.segmento ?? null,
    demanda: data.demanda ?? null,
    etapa: data.etapa ?? null,
    origem: data.origem ?? null,
    nota: typeof data.nota === "number" ? data.nota : null,
    urgencia: data.urgencia ?? null,
    sentimento: data.sentimento ?? null,
    handoff: data.handoff === true,
    campanha: data.campanha ?? null,
    utm: data.utm ?? null,
    created_at: toIso(data.created_at),
    updated_at: toIso(data.updated_at),
  };
}

export const onLeadCreatedWebhook = onDocumentCreated(
  { document: "leads/{leadId}", region: REGION },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    const empresaId = typeof data.empresa_id === "string" ? data.empresa_id : "";
    if (!empresaId) return;
    await dispatchTenantWebhook(empresaId, "lead_created", leadPayload(snap.id, data));
  },
);

export const onLeadStageChangedWebhook = onDocumentUpdated(
  { document: "leads/{leadId}", region: REGION },
  async (event) => {
    const before = event.data?.before.data() as Record<string, unknown> | undefined;
    const after = event.data?.after.data() as Record<string, unknown> | undefined;
    if (!before || !after) return;
    if (before.etapa === after.etapa) return;
    const empresaId = typeof after.empresa_id === "string" ? after.empresa_id : "";
    if (!empresaId) return;
    await dispatchTenantWebhook(empresaId, "lead_stage_changed", {
      ...leadPayload(event.params.leadId, after),
      previous_etapa: before.etapa ?? null,
    });
  },
);

export const onBookingConfirmedWebhook = onDocumentCreated(
  { document: "agendamentos/{agendamentoId}", region: REGION },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== "confirmado") return;
    const empresaId = typeof data.empresa_id === "string" ? data.empresa_id : "";
    if (!empresaId) return;
    await dispatchTenantWebhook(empresaId, "booking_confirmed", {
      agendamento_id: snap.id,
      lead_id: data.lead_id ?? null,
      status: data.status,
      inicio: toIso(data.inicio),
      fim: toIso(data.fim),
      meet_link: data.meet_link ?? null,
      convidado_nome: data.convidado_nome ?? null,
      convidado_email: data.convidado_email ?? null,
      convidado_telefone: data.convidado_telefone ?? null,
    });
  },
);
