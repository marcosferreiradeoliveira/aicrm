import type {
  AgendaItem,
  BookingPage,
  BookingQuestion,
  BrandColors,
  SocialProofItem,
} from "../types/agenda";

export const DEFAULT_BRAND: BrandColors = {
  primary: "#F97316",
  secondary: "#10152A",
  background: "#F8FAFC",
  text: "#10152A",
};

export function emptyBookingPage(): BookingPage {
  return {
    headline: "",
    subheadline: "",
    hostName: "",
    hostRole: "",
    hostPhotoUrl: "",
    brandColors: { ...DEFAULT_BRAND },
    agendaItems: [],
    socialProof: [],
    preBookingQuestions: [],
    confirmationText: "",
    whatsappNotice: "",
    maxSlotsPerDay: null,
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hex(value: unknown, fallback: string): string {
  const color = text(value);
  return /^#[0-9A-Fa-f]{6}$/.test(color) ? color : fallback;
}

function items(value: unknown): AgendaItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 4)
    .map((item) => {
      const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      return { title: text(row.title ?? row.titulo), description: text(row.description ?? row.descricao) };
    })
    .filter((item) => item.title);
}

function proof(value: unknown): SocialProofItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 4)
    .map((item) => {
      const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const type: "logo" | "texto" = row.type === "logo" ? "logo" : "texto";
      return {
        type,
        label: text(row.label),
        imageUrl: text(row.imageUrl ?? row.image_url),
      };
    })
    .filter((item) => item.label || item.imageUrl);
}

function questions(value: unknown): BookingQuestion[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).flatMap((item) => {
    const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const label = text(row.label);
    const id = text(row.id);
    if (!label || !id) return [];
    const options = Array.isArray(row.options)
      ? row.options.map((option) => text(option)).filter(Boolean).slice(0, 6)
      : [];
    return [{
      id,
      label,
      type: row.type === "opcoes" ? "opcoes" as const : "texto" as const,
      options,
      required: row.required === true,
    }];
  });
}

export function bookingPageFromRaw(value: unknown): BookingPage {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const colors = row.brandColors && typeof row.brandColors === "object"
    ? (row.brandColors as Record<string, unknown>)
    : row.brand_colors && typeof row.brand_colors === "object"
      ? (row.brand_colors as Record<string, unknown>)
      : {};
  const max = Number(row.maxSlotsPerDay ?? row.max_slots_per_day);
  return {
    headline: text(row.headline),
    subheadline: text(row.subheadline),
    hostName: text(row.hostName ?? row.host_name),
    hostRole: text(row.hostRole ?? row.host_role),
    hostPhotoUrl: text(row.hostPhotoUrl ?? row.host_photo_url),
    brandColors: {
      primary: hex(colors.primary, DEFAULT_BRAND.primary),
      secondary: hex(colors.secondary, DEFAULT_BRAND.secondary),
      background: hex(colors.background, DEFAULT_BRAND.background),
      text: hex(colors.text, DEFAULT_BRAND.text),
    },
    agendaItems: items(row.agendaItems ?? row.agenda_items),
    socialProof: proof(row.socialProof ?? row.social_proof),
    preBookingQuestions: questions(row.preBookingQuestions ?? row.perguntas),
    confirmationText: text(row.confirmationText ?? row.confirmation_text),
    whatsappNotice: text(row.whatsappNotice ?? row.whatsapp_notice),
    maxSlotsPerDay: Number.isInteger(max) && max >= 1 && max <= 24 ? max : null,
  };
}

export function presentBookingPage(
  page: BookingPage,
  fallback: { titulo: string; descricao: string; empresaNome: string },
): BookingPage {
  return {
    ...page,
    headline: page.headline || fallback.titulo || "Conversa de 30 minutos",
    subheadline: page.subheadline || fallback.descricao,
    hostName: page.hostName || fallback.empresaNome,
    confirmationText: page.confirmationText || "Sua conversa está marcada. O convite fica no calendário.",
    whatsappNotice: page.whatsappNotice || "Você recebe a confirmação e um lembrete por e-mail.",
  };
}

export function maskBrazilPhone(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) digits = digits.slice(2);
  digits = digits.slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function newQuestionId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function dayBits(data: string): { week: string; date: string } {
  const date = new Date(`${data}T12:00:00-03:00`);
  const week = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
  })
    .format(date)
    .replace(".", "");
  const label = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
  }).format(date);
  return { week, date: label };
}

function slotRank(iso: string): number {
  let hash = 0;
  for (const char of iso) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return hash;
}

export function withOccupancy(slots: string[]): Array<{ iso: string; ocupado: boolean }> {
  if (slots.length <= 1) return slots.map((iso) => ({ iso, ocupado: false }));
  const occupiedCount = Math.min(slots.length - 1, Math.round(slots.length * 0.7));
  const occupied = new Set(
    [...slots].sort((a, b) => slotRank(a) - slotRank(b)).slice(0, occupiedCount),
  );
  return slots.map((iso) => ({ iso, ocupado: occupied.has(iso) }));
}

export function readBookingQuery(): {
  tel: string;
  nome: string;
  lead: string;
  src: string;
  utm: Record<string, string>;
} {
  const params = new URLSearchParams(window.location.search);
  const utm: Record<string, string> = {};
  for (const key of ["source", "medium", "campaign", "content", "term"]) {
    const value = (params.get(`utm_${key}`) ?? "").trim();
    if (value) utm[key] = value.slice(0, 180);
  }
  return {
    tel: params.get("tel") ?? "",
    nome: params.get("nome") ?? "",
    lead: params.get("lead") ?? "",
    src: (params.get("src") ?? "").trim().slice(0, 80),
    utm,
  };
}
