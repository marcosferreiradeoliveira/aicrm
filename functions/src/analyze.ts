import { getAuth } from "firebase-admin/auth";
import { onRequest } from "firebase-functions/v2/https";
import { db } from "./admin";
import { ApiError } from "./errors";
import { REGION, geminiApiKey } from "./params";
import { assertRateLimit } from "./rateLimit";
import { rejectReadOnlyBearerOnWriteRoutes } from "./readOnlyAuth";
import { clipText } from "./validate";

const MODELS = ["gemini-4-hydrogen", "gemini-2.5-flash"];

interface LeadBody {
  nome?: unknown;
  empresa?: unknown;
  segmento?: unknown;
  demanda?: unknown;
  volume?: unknown;
  urgencia?: unknown;
  sentimento?: unknown;
  nota?: unknown;
  resumo?: unknown;
  handoff?: unknown;
}

interface InteractionBody {
  tipo?: unknown;
  conteudo?: unknown;
  created_at?: unknown;
}

function jsonError(res: { status: (code: number) => { json: (body: unknown) => void } }, status: number, error: string) {
  res.status(status).json({ error });
}

function promptFor(lead: LeadBody, interacoes: InteractionBody[]): string {
  const timeline = interacoes.length
    ? interacoes
        .map((item) => {
          const when = clipText(item.created_at, 40);
          const tipo = clipText(item.tipo, 40);
          const conteudo = clipText(item.conteudo, 2000);
          return `[${when}] (${tipo}): ${conteudo}`;
        })
        .join("\n")
    : "Sem interações registradas ainda.";
  return `Você é um analista comercial sênior da BuildAI (empresa brasileira de atendentes de IA no WhatsApp).
Releia os dados atuais do lead e todo o histórico de interações abaixo para sugerir uma atualização precisa e objetiva em português do Brasil.

Dados atuais do lead:
- Nome: ${clipText(lead.nome, 120) || "Não informado"}
- Empresa: ${clipText(lead.empresa, 160) || "Não informada"}
- Segmento atual: ${clipText(lead.segmento, 120) || "Não informado"}
- Demanda atual: ${clipText(lead.demanda, 500) || "Não informada"}
- Volume informado: ${clipText(lead.volume, 160) || "Não informado"}
- Urgência atual: ${clipText(lead.urgencia, 20) || "media"}
- Sentimento atual: ${clipText(lead.sentimento, 20) || "neutro"}
- Nota atual (0-10): ${Number(lead.nota) || 0}
- Handoff para humano: ${lead.handoff === true ? "Sim" : "Não"}
- Resumo atual: ${clipText(lead.resumo, 1000) || "Sem resumo"}

Histórico cronológico de interações:
${timeline}

Critérios para a nota (0 a 10):
- 8 a 10: fit claro, volume relevante, urgência alta, pediu proposta/reunião/humano ou sinal positivo forte.
- 5 a 7: interesse real, em qualificação, precisa de follow-up ou definição de prazo/orçamento.
- 0 a 4: curioso sem fit, fora de ICP, objeção forte de preço ou sentimento negativo.

Retorne apenas JSON válido no schema solicitado.`;
}

async function askGemini(apiKey: string, prompt: string): Promise<string> {
  let lastError = "A IA não respondeu.";
  for (const model of MODELS) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: "Você analisa conversas comerciais de WhatsApp em português do Brasil para o CRM BuildAI Leads. Seja direto, prático e fiel aos fatos das interações.",
            }],
          },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                segmento: { type: "STRING" },
                demanda: { type: "STRING" },
                urgencia: { type: "STRING", enum: ["baixa", "media", "alta"] },
                sentimento: { type: "STRING", enum: ["positivo", "neutro", "negativo"] },
                nota: { type: "INTEGER" },
                resumo: { type: "STRING" },
                justificativa: { type: "STRING" },
              },
              required: ["segmento", "demanda", "urgencia", "sentimento", "nota", "resumo", "justificativa"],
            },
          },
        }),
      },
    );
    const text = await response.text();
    if (!response.ok) {
      lastError = response.status === 404 ? "Modelo indisponível." : "A IA recusou a análise.";
      continue;
    }
    let payload: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    try {
      payload = JSON.parse(text) as typeof payload;
    } catch {
      lastError = "A IA devolveu um formato inválido.";
      continue;
    }
    const answer = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
    if (answer) return answer;
    lastError = "A IA não retornou conteúdo analisável.";
  }
  throw new Error(lastError);
}

export const analyzeLead = onRequest(
  {
    region: REGION,
    cors: true,
    invoker: "public",
    timeoutSeconds: 60,
    secrets: [geminiApiKey],
  },
  async (req, res) => {
    if (req.method !== "POST") {
      jsonError(res, 405, "Método não disponível.");
      return;
    }
    try {
      rejectReadOnlyBearerOnWriteRoutes(req);
    } catch (error) {
      if (error instanceof ApiError) {
        jsonError(res, error.status, error.message);
        return;
      }
      throw error;
    }
    const header = req.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) {
      jsonError(res, 401, "Entre com a conta da empresa para analisar.");
      return;
    }
    let uid = "";
    try {
      uid = (await getAuth().verifyIdToken(token)).uid;
    } catch {
      jsonError(res, 401, "A sessão expirou. Entre de novo e tente analisar.");
      return;
    }
    const membro = await db.collection("membros").doc(uid).get();
    if (!membro.exists) {
      jsonError(res, 403, "Esta conta não pertence a uma empresa.");
      return;
    }
    try {
      await assertRateLimit("analise", uid);
    } catch {
      jsonError(res, 429, "Muitas análises. Espere um pouco e tente de novo.");
      return;
    }
    const apiKey = geminiApiKey.value().trim();
    if (!apiKey) {
      jsonError(res, 500, "A chave da IA não está configurada.");
      return;
    }
    const body = (req.body ?? {}) as { lead?: LeadBody; interacoes?: unknown };
    if (!body.lead || typeof body.lead !== "object") {
      jsonError(res, 400, "Dados do lead são obrigatórios.");
      return;
    }
    const interacoes = Array.isArray(body.interacoes)
      ? (body.interacoes as InteractionBody[]).slice(-40)
      : [];
    try {
      const raw = await askGemini(apiKey, promptFor(body.lead, interacoes));
      const parsed = JSON.parse(raw) as {
        segmento?: string;
        demanda?: string;
        urgencia?: string;
        sentimento?: string;
        nota?: number;
        resumo?: string;
        justificativa?: string;
      };
      const urgencia = parsed.urgencia === "baixa" || parsed.urgencia === "alta" ? parsed.urgencia : "media";
      const sentimento = parsed.sentimento === "positivo" || parsed.sentimento === "negativo"
        ? parsed.sentimento
        : "neutro";
      res.json({
        suggestion: {
          segmento: clipText(parsed.segmento, 120),
          demanda: clipText(parsed.demanda, 500),
          urgencia,
          sentimento,
          nota: Math.max(0, Math.min(10, Math.round(Number(parsed.nota) || 0))),
          resumo: clipText(parsed.resumo, 500),
          justificativa: clipText(parsed.justificativa, 500),
        },
      });
    } catch (error) {
      jsonError(res, 502, error instanceof Error ? error.message : "Erro ao consultar a IA.");
    }
  },
);
