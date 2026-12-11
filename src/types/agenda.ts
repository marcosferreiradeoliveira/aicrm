export interface BrandColors {
  primary: string;
  secondary: string;
  background: string;
  text: string;
}

export interface AgendaItem {
  title: string;
  description: string;
}

export interface SocialProofItem {
  type: "logo" | "texto";
  label: string;
  imageUrl: string;
}

export interface BookingQuestion {
  id: string;
  label: string;
  type: "texto" | "opcoes";
  options: string[];
  required: boolean;
}

export interface BookingPage {
  headline: string;
  subheadline: string;
  hostName: string;
  hostRole: string;
  hostPhotoUrl: string;
  brandColors: BrandColors;
  agendaItems: AgendaItem[];
  socialProof: SocialProofItem[];
  preBookingQuestions: BookingQuestion[];
  confirmationText: string;
  whatsappNotice: string;
  maxSlotsPerDay: number | null;
}

export interface AgendaConfig {
  slug: string;
  titulo: string;
  descricao: string;
  logoUrl: string;
  pagina: BookingPage;
  duracaoMin: number;
  dias: number[];
  horaInicio: string;
  horaFim: string;
  intervaloMin: number;
  antecedenciaHoras: number;
  janelaDias: number;
  googleConectado: boolean;
  googleEmail: string;
}

export interface Agendamento {
  id: string;
  empresa_id: string;
  lead_id: string;
  inicio: string;
  fim: string;
  meet_link: string;
  status: "confirmado" | "cancelado" | "remarcado";
  convidado_nome: string;
}

export interface PublicAgenda {
  slug: string;
  titulo: string;
  descricao: string;
  logoUrl: string;
  empresaNome: string;
  duracaoMin: number;
  fuso: string;
  googleConectado: boolean;
  pagina: BookingPage;
}

export interface AgendaDay {
  data: string;
  horarios: string[];
}

export interface BookingConfirmation {
  inicio: string;
  fim: string;
  meetLink: string;
  manageUrl: string;
  titulo: string;
}
