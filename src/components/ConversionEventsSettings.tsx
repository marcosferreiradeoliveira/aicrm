import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { callableError } from "../lib/agendaAdminApi";
import { saveConversionEventsConfig } from "../lib/conversionApi";
import {
  ETAPAS,
  type ConversionEventDef,
  type Etapa,
} from "../types/crm";

interface ConversionEventsSettingsProps {
  events: ConversionEventDef[];
  isOwner: boolean;
  isDemoMode: boolean;
  onSaved: (next: ConversionEventDef[]) => void;
}

export function ConversionEventsSettings({
  events,
  isOwner,
  isDemoMode,
  onSaved,
}: ConversionEventsSettingsProps) {
  const [draft, setDraft] = useState<ConversionEventDef[]>(events);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDraft(events);
  }, [events]);

  const updateRow = (
    idx: number,
    patch: Partial<ConversionEventDef>,
  ) => {
    setDraft((curr) =>
      curr.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  };

  const addRow = () => {
    if (draft.length >= 12) return;
    setDraft((curr) => [
      ...curr,
      {
        key: "",
        label: "",
        order: curr.length,
        target_etapa: "qualificando",
      },
    ]);
  };

  const removeRow = (idx: number) => {
    if (draft.length <= 1) return;
    setDraft((curr) =>
      curr.filter((_, i) => i !== idx).map((item, i) => ({ ...item, order: i })),
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const normalized = draft.map((item, idx) => ({
        key: item.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_"),
        label: item.label.trim(),
        order: idx,
        target_etapa: item.target_etapa || null,
      }));
      const saved = await saveConversionEventsConfig(normalized);
      onSaved(saved);
      setFeedback("Eventos de conversão salvos.");
    } catch (err) {
      setFeedback(callableError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-base font-bold text-[#10152A]">
          Eventos de conversão do produto
        </h3>
        <p className="text-xs text-slate-600 mt-1">
          Defina os marcos que o seu produto envia via{" "}
          <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">
            POST /api/conversion
          </code>
          . Cada evento aparece no lead, no filtro da lista e no funil por fonte.
        </p>
      </div>

      {isDemoMode ? (
        <p className="text-sm text-slate-600">
          Configuração de eventos fica disponível fora do modo demonstração.
        </p>
      ) : !isOwner ? (
        <p className="text-sm text-slate-600">
          Só o dono da empresa pode alterar os eventos de conversão.
        </p>
      ) : (
        <>
          <div className="space-y-2">
            {draft.map((item, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_170px_auto] gap-2 items-center p-2.5 rounded-lg border border-slate-200 bg-slate-50/50"
              >
                <input
                  type="text"
                  value={item.key}
                  onChange={(e) => updateRow(idx, { key: e.target.value })}
                  placeholder="chave (ex: cadastro)"
                  className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white font-mono"
                />
                <input
                  type="text"
                  value={item.label}
                  onChange={(e) => updateRow(idx, { label: e.target.value })}
                  placeholder="Rótulo (ex: Cadastro)"
                  className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
                />
                <select
                  value={item.target_etapa ?? ""}
                  onChange={(e) =>
                    updateRow(idx, {
                      target_etapa: (e.target.value || null) as Etapa | null,
                    })
                  }
                  className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="">Não muda etapa</option>
                  {ETAPAS.filter((e) => e.id !== "perdido").map((e) => (
                    <option key={e.id} value={e.id}>
                      Etapa: {e.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeRow(idx)}
                  disabled={draft.length <= 1}
                  title="Remover evento"
                  className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={addRow}
              disabled={draft.length >= 12}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Adicionar evento
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? "Salvando..." : "Salvar eventos"}
            </button>
          </div>

          {feedback && <p className="text-sm text-[#10152A]">{feedback}</p>}
        </>
      )}
    </div>
  );
}
