import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw, Send } from "lucide-react";
import { callableError } from "../lib/agendaAdminApi";
import {
  getWebhookConfig,
  saveWebhookConfig,
  testWebhook,
  type WebhookEventType,
  type WebhookLogItem,
} from "../lib/webhookApi";

interface WebhookSettingsSectionProps {
  isOwner: boolean;
  isDemoMode: boolean;
}

const EVENT_OPTIONS: { id: WebhookEventType; label: string; desc: string }[] = [
  {
    id: "lead_created",
    label: "Lead criado",
    desc: "Dispara quando um novo lead entra no CRM (manual, ingestão ou bot).",
  },
  {
    id: "lead_stage_changed",
    label: "Mudança de etapa",
    desc: "Dispara quando o lead muda de etapa no funil.",
  },
  {
    id: "booking_confirmed",
    label: "Agendamento confirmado",
    desc: "Dispara quando uma conversa é confirmada na página pública.",
  },
];

export function WebhookSettingsSection({
  isOwner,
  isDemoMode,
}: WebhookSettingsSectionProps) {
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEventType[]>([
    "lead_created",
    "lead_stage_changed",
    "booking_confirmed",
  ]);
  const [secretPreview, setSecretPreview] = useState("");
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const [logs, setLogs] = useState<WebhookLogItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    if (isDemoMode || !isOwner) return;
    setLoading(true);
    try {
      const cfg = await getWebhookConfig();
      setEnabled(cfg.enabled);
      setUrl(cfg.url);
      setEvents(
        cfg.events.length
          ? cfg.events
          : ["lead_created", "lead_stage_changed", "booking_confirmed"],
      );
      setSecretPreview(cfg.secretPreview);
      setLogs(cfg.recentLogs);
    } catch (err) {
      setFeedback(callableError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [isDemoMode, isOwner]);

  const toggleEvent = (id: WebhookEventType) => {
    setEvents((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  };

  const handleSave = async (rotateSecret = false) => {
    setSaving(true);
    setFeedback(null);
    setNewSecret(null);
    try {
      const res = await saveWebhookConfig({
        enabled,
        url: url.trim(),
        events,
        rotateSecret,
      });
      setSecretPreview(res.secretPreview);
      if (res.newSecret) setNewSecret(res.newSecret);
      setFeedback(
        rotateSecret
          ? "Novo segredo gerado. Copie agora, ele não será exibido novamente."
          : "Configuração de webhook salva.",
      );
    } catch (err) {
      setFeedback(callableError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await testWebhook();
      setFeedback(
        res.ok
          ? `Teste enviado com sucesso (HTTP ${res.httpStatus ?? 200}).`
          : `Falha no envio de teste: ${res.error ?? "erro desconhecido"}.`,
      );
      await load();
    } catch (err) {
      setFeedback(callableError(err));
    } finally {
      setTesting(false);
    }
  };

  const copySecret = async () => {
    if (!newSecret) return;
    await navigator.clipboard.writeText(newSecret);
    setSecretCopied(true);
    window.setTimeout(() => setSecretCopied(false), 2000);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#10152A]">
            Webhooks de saída
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            Envie eventos do CRM em tempo real (POST JSON assinado com HMAC-SHA256)
            para n8n, Zapier ou seu backend.
          </p>
        </div>
        {!isDemoMode && isOwner && (
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-slate-300"
            />
            Ativo
          </label>
        )}
      </div>

      {isDemoMode ? (
        <p className="text-sm text-slate-600">
          Webhooks de saída ficam disponíveis fora do modo demonstração.
        </p>
      ) : !isOwner ? (
        <p className="text-sm text-slate-600">
          Só o dono da empresa pode configurar webhooks de saída.
        </p>
      ) : loading ? (
        <p className="text-sm text-slate-500">Carregando configuração...</p>
      ) : (
        <>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600">
              URL de destino (HTTPS)
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://seu-n8n.exemplo.com/webhook/aicrm"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">Eventos</p>
            <div className="space-y-2">
              {EVENT_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={events.includes(opt.id)}
                    onChange={() => toggleEvent(opt.id)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <span className="block text-sm font-medium text-[#10152A]">
                      {opt.label}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {opt.desc}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {secretPreview && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-600">
                    Segredo de assinatura (header{" "}
                    <code className="text-[11px]">X-AICRM-Signature</code>)
                  </p>
                  <code className="text-xs text-[#10152A]">{secretPreview}</code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSave(true)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Girar segredo
                </button>
              </div>
              {newSecret && (
                <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 space-y-1.5">
                  <p className="text-xs font-semibold text-amber-900">
                    Copie o novo segredo agora (exibido apenas uma vez):
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs break-all text-amber-950 bg-white px-2 py-1 rounded border border-amber-200">
                      {newSecret}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copySecret()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      {secretCopied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {secretCopied ? "Copiado" : "Copiar"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSave(false)}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? "Salvando..." : "Salvar webhook"}
            </button>
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing || !url.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {testing ? "Enviando..." : "Testar envio"}
            </button>
          </div>

          {feedback && <p className="text-sm text-[#10152A]">{feedback}</p>}

          {logs.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-semibold text-slate-600">
                Últimos envios
              </p>
              <div className="space-y-1.5">
                {logs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded bg-slate-50 border border-slate-100"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          log.status === "ok"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-red-100 text-red-800"
                        }`}
                      >
                        {log.httpStatus ?? (log.status === "ok" ? "OK" : "ERRO")}
                      </span>
                      <code className="text-slate-700 truncate">
                        {log.event}
                      </code>
                    </div>
                    <span className="text-slate-500 shrink-0">
                      {log.createdAt
                        ? new Date(log.createdAt).toLocaleString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
