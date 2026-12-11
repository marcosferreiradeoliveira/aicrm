export type Urgencia = "baixa" | "media" | "alta";
export type Sentimento = "positivo" | "neutro" | "negativo";
export type Origem =
  | "site"
  | "instagram"
  | "linkedin"
  | "indicacao"
  | "meta_ads"
  | "outbound_snov"
  | "email"
  | "whatsapp"
  | "outro";

export type FonteImportacao =
  | "hubspot"
  | "meta_form"
  | "snov"
  | "brevo"
  | "whatsapp_bot"
  | "app"
  | "manychat"
  | "waalaxy"
  | "manual";
export type Etapa =
  | "novo"
  | "qualificando"
  | "reuniao_agendada"
  | "proposta"
  | "ganho"
  | "perdido";

export type TipoInteracao =
  | "whatsapp_entrada"
  | "whatsapp_saida"
  | "nota"
  | "ligacao"
  | "reuniao"
  | "evento_app"
  | "email_entrada"
  | "email_saida"
  | "linkedin";

export interface LeadUtm {
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  content?: string | null;
  term?: string | null;
}

export interface EventosApp {
  cadastro?: string | null;
  primeira_avaliacao?: string | null;
  creditos_esgotados?: string | null;
  pagante?: string | null;
}

export interface ConversionEventDef {
  key: string;
  label: string;
  order: number;
  target_etapa: Etapa | null;
}

export const DEFAULT_CONVERSION_EVENTS: ConversionEventDef[] = [
  { key: "cadastro", label: "Cadastro", order: 0, target_etapa: "qualificando" },
  { key: "ativacao", label: "Ativação", order: 1, target_etapa: "qualificando" },
  { key: "assinatura", label: "Assinatura", order: 2, target_etapa: "ganho" },
];

export type Papel = "dono" | "membro";

export interface Lead {
  id: string;
  empresa_id: string;
  created_at: string;
  updated_at: string;
  nome: string;
  telefone: string;
  telefone_normalizado: string;
  email: string | null;
  empresa: string | null;
  segmento: string | null;
  demanda: string | null;
  volume: string | null;
  urgencia: Urgencia;
  sentimento: Sentimento;
  nota: number;
  origem: Origem;
  etapa: Etapa;
  fonte_importacao: FonteImportacao | null;
  meta_lead_id: string | null;
  form_id: string | null;
  campanha: string | null;
  utm: LeadUtm | null;
  produto: string | null;
  imported_at: string | null;
  eventos_app: EventosApp | null;
  eventos_conversao: Record<string, string> | null;
  anuncio: Record<string, string> | null;
  resumo: string | null;
  handoff: boolean;
  proximo_passo: string | null;
  data_proximo_passo: string | null;
  responsavel: string | null;
}

export interface Interacao {
  id: string;
  empresa_id: string;
  lead_id: string;
  created_at: string;
  tipo: TipoInteracao;
  conteudo: string;
}

export interface CreateLeadInput {
  nome: string;
  telefone: string;
  email?: string;
  empresa?: string;
  segmento?: string;
  demanda?: string;
  volume?: string;
  urgencia: Urgencia;
  sentimento: Sentimento;
  nota: number;
  origem: Origem;
  etapa: Etapa;
  resumo?: string;
  handoff: boolean;
  proximo_passo?: string;
  data_proximo_passo?: string | null;
  responsavel?: string;
  mensagemInicial?: string;
}

export interface AiLeadSuggestion {
  segmento: string;
  demanda: string;
  urgencia: Urgencia;
  sentimento: Sentimento;
  nota: number;
  resumo: string;
  justificativa: string;
}

export const ETAPAS: Array<{ id: Etapa; label: string; shortLabel: string }> = [
  { id: "novo", label: "Novo", shortLabel: "Novo" },
  { id: "qualificando", label: "Qualificando", shortLabel: "Qualificando" },
  { id: "reuniao_agendada", label: "Reunião Agendada", shortLabel: "Reunião" },
  { id: "proposta", label: "Proposta", shortLabel: "Proposta" },
  { id: "ganho", label: "Ganho", shortLabel: "Ganho" },
  { id: "perdido", label: "Perdido", shortLabel: "Perdido" },
];

export const ETAPA_LABEL: Record<Etapa, string> = {
  novo: "Novo",
  qualificando: "Qualificando",
  reuniao_agendada: "Reunião Agendada",
  proposta: "Proposta",
  ganho: "Ganho",
  perdido: "Perdido",
};

export const URGENCIA_LABEL: Record<Urgencia, string> = {
  baixa: "Baixa",
  media: "Média",
  alta: "Alta",
};

export const SENTIMENTO_LABEL: Record<Sentimento, string> = {
  positivo: "Positivo",
  neutro: "Neutro",
  negativo: "Negativo",
};

export const ORIGEM_LABEL: Record<Origem, string> = {
  site: "Site",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  indicacao: "Indicação",
  meta_ads: "Meta Ads",
  outbound_snov: "Outbound Snov",
  email: "E-mail",
  whatsapp: "WhatsApp",
  outro: "Outro",
};

export const FONTE_LABEL: Record<FonteImportacao, string> = {
  hubspot: "HubSpot",
  meta_form: "Formulário Meta",
  snov: "Snov",
  brevo: "Brevo",
  whatsapp_bot: "WhatsApp",
  app: "App",
  manychat: "Manychat",
  waalaxy: "Waalaxy",
  manual: "Manual",
};

export const TIPO_INTERACAO_LABEL: Record<TipoInteracao, string> = {
  whatsapp_entrada: "WhatsApp (Entrada)",
  whatsapp_saida: "WhatsApp (Saída)",
  nota: "Nota Interna",
  ligacao: "Ligação",
  reuniao: "Reunião",
  evento_app: "Evento do app",
  email_entrada: "E-mail (Entrada)",
  email_saida: "E-mail (Saída)",
  linkedin: "LinkedIn",
};
