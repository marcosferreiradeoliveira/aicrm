import { ApiError } from "./errors";
import { clipText, optionalHttpsUrl } from "./validate";

export interface PublicPage {
  headline: string;
  subheadline: string;
  hostName: string;
  hostRole: string;
  hostPhotoUrl: string;
  brandColors: { primary: string; secondary: string; background: string; text: string };
  agendaItems: Array<{ title: string; description: string }>;
  socialProof: Array<{ type: "logo" | "texto"; label: string; imageUrl: string }>;
  preBookingQuestions: Array<{
    id: string;
    label: string;
    type: "texto" | "opcoes";
    options: string[];
    required: boolean;
  }>;
  confirmationText: string;
  whatsappNotice: string;
  maxSlotsPerDay: number | null;
}

const DEFAULT_COLORS = {
  primary: "#F97316",
  secondary: "#10152A",
  background: "#F8FAFC",
  text: "#10152A",
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function hex(value: unknown, fallback: string): string {
  const color = String(value ?? "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(color) ? color : fallback;
}

export function readStoredPage(value: unknown): PublicPage {
  const row = asRecord(value);
  const colors = asRecord(row.brand_colors);
  const max = Number(row.max_slots_per_day);
  const agenda = Array.isArray(row.agenda_items) ? row.agenda_items : [];
  const proof = Array.isArray(row.social_proof) ? row.social_proof : [];
  const questions = Array.isArray(row.perguntas) ? row.perguntas : [];
  return {
    headline: String(row.headline ?? ""),
    subheadline: String(row.subheadline ?? ""),
    hostName: String(row.host_name ?? ""),
    hostRole: String(row.host_role ?? ""),
    hostPhotoUrl: String(row.host_photo_url ?? ""),
    brandColors: {
      primary: hex(colors.primary, DEFAULT_COLORS.primary),
      secondary: hex(colors.secondary, DEFAULT_COLORS.secondary),
      background: hex(colors.background, DEFAULT_COLORS.background),
      text: hex(colors.text, DEFAULT_COLORS.text),
    },
    agendaItems: agenda.slice(0, 4).flatMap((item) => {
      const entry = asRecord(item);
      const title = String(entry.title ?? "");
      if (!title) return [];
      return [{ title, description: String(entry.description ?? "") }];
    }),
    socialProof: proof.slice(0, 4).flatMap((item) => {
      const entry = asRecord(item);
      const label = String(entry.label ?? "");
      const imageUrl = String(entry.image_url ?? "");
      if (!label && !imageUrl) return [];
      return [{
        type: entry.type === "logo" ? "logo" as const : "texto" as const,
        label,
        imageUrl,
      }];
    }),
    preBookingQuestions: questions.slice(0, 8).flatMap((item) => {
      const entry = asRecord(item);
      const id = String(entry.id ?? "");
      const label = String(entry.label ?? "");
      if (!id || !label) return [];
      const options = Array.isArray(entry.options)
        ? entry.options.map((option) => String(option)).filter(Boolean).slice(0, 6)
        : [];
      return [{
        id,
        label,
        type: entry.type === "opcoes" ? "opcoes" as const : "texto" as const,
        options,
        required: entry.required === true,
      }];
    }),
    confirmationText: String(row.confirmation_text ?? ""),
    whatsappNotice: String(row.whatsapp_notice ?? ""),
    maxSlotsPerDay: Number.isInteger(max) && max >= 1 && max <= 24 ? max : null,
  };
}

export function presentPage(
  page: PublicPage,
  fallback: { titulo: string; descricao: string; empresaNome: string },
): PublicPage {
  return {
    ...page,
    headline: page.headline || fallback.titulo || "Conversa de 30 minutos",
    subheadline: page.subheadline || fallback.descricao,
    hostName: page.hostName || fallback.empresaNome,
    confirmationText: page.confirmationText || "Sua conversa está marcada. O convite fica no calendário.",
    whatsappNotice: page.whatsappNotice || "Você recebe a confirmação e um lembrete por e-mail.",
  };
}

export function pageForStorage(value: unknown): Record<string, unknown> {
  const row = asRecord(value);
  const colors = asRecord(row.brandColors ?? row.brand_colors);
  const agenda = Array.isArray(row.agendaItems) ? row.agendaItems : [];
  const proof = Array.isArray(row.socialProof) ? row.socialProof : [];
  const questions = Array.isArray(row.preBookingQuestions) ? row.preBookingQuestions : [];
  if (agenda.length > 4 || proof.length > 4 || questions.length > 8) {
    throw new ApiError(400, "A página aceita até 4 itens de conversa, 4 provas e 8 perguntas.");
  }
  const maxRaw = row.maxSlotsPerDay;
  let maxSlots: number | null = null;
  if (maxRaw !== null && maxRaw !== undefined && maxRaw !== "") {
    const max = Number(maxRaw);
    if (!Number.isInteger(max) || max < 1 || max > 24) {
      throw new ApiError(400, "O limite de horários por dia fica entre 1 e 24.");
    }
    maxSlots = max;
  }
  return {
    headline: clipText(row.headline, 120),
    subheadline: clipText(row.subheadline, 280),
    host_name: clipText(row.hostName, 80),
    host_role: clipText(row.hostRole, 80),
    host_photo_url: optionalHttpsUrl(row.hostPhotoUrl),
    brand_colors: {
      primary: hex(colors.primary, DEFAULT_COLORS.primary),
      secondary: hex(colors.secondary, DEFAULT_COLORS.secondary),
      background: hex(colors.background, DEFAULT_COLORS.background),
      text: hex(colors.text, DEFAULT_COLORS.text),
    },
    agenda_items: agenda.map((item) => {
      const entry = asRecord(item);
      const title = clipText(entry.title, 80);
      if (!title) throw new ApiError(400, "Cada item da conversa precisa de um título.");
      return { title, description: clipText(entry.description, 180) };
    }),
    social_proof: proof.map((item) => {
      const entry = asRecord(item);
      const label = clipText(entry.label, 80);
      const imageUrl = optionalHttpsUrl(entry.imageUrl);
      if (!label && !imageUrl) throw new ApiError(400, "A prova social precisa de um texto ou de uma imagem.");
      return {
        type: entry.type === "logo" ? "logo" : "texto",
        label,
        image_url: imageUrl,
      };
    }),
    perguntas: questions.map((item) => {
      const entry = asRecord(item);
      const label = clipText(entry.label, 160);
      const id = clipText(entry.id, 40);
      if (!id || !label) throw new ApiError(400, "Cada pergunta precisa de um texto.");
      const type = entry.type === "opcoes" ? "opcoes" : "texto";
      const options = Array.isArray(entry.options)
        ? entry.options.map((option) => clipText(option, 80)).filter(Boolean).slice(0, 6)
        : [];
      if (type === "opcoes" && options.length < 2) {
        throw new ApiError(400, "Uma pergunta de opções precisa de pelo menos duas respostas.");
      }
      return { id, label, type, options, required: entry.required === true };
    }),
    confirmation_text: clipText(row.confirmationText, 500),
    whatsapp_notice: clipText(row.whatsappNotice, 200),
    max_slots_per_day: maxSlots,
  };
}

export function publicPageDoc(input: {
  empresaNome: string;
  titulo: string;
  descricao: string;
  logoUrl: string;
  pagina: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    titulo: input.titulo,
    descricao: input.descricao,
    logo_url: input.logoUrl,
    empresa_nome: input.empresaNome,
    pagina: input.pagina,
  };
}
