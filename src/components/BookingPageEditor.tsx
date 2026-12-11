import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import type { ChangeEvent, ReactNode } from "react";
import { newQuestionId } from "../lib/bookingPage";
import type { BookingPage, BookingQuestion } from "../types/agenda";

interface BookingPageEditorProps {
  pagina: BookingPage;
  logoUrl: string;
  onLogoUrl: (value: string) => void;
  onChange: (pagina: BookingPage) => void;
  onPickImage: (file: File, target: string) => void;
  uploading: string | null;
}

function move<T>(list: T[], index: number, delta: number): T[] {
  const next = index + delta;
  if (next < 0 || next >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  return copy;
}

function ImageUpload({
  label,
  url,
  round,
  uploading,
  onPick,
}: {
  label: string;
  url: string;
  round?: boolean;
  uploading: boolean;
  onPick: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="text-sm">
      <span className="text-slate-600">{label}</span>
      <div className="mt-1 flex items-center gap-3">
        {url ? (
          <img
            src={url}
            alt=""
            className={`w-14 h-14 object-cover border border-slate-200 ${round ? "rounded-full" : "rounded-lg bg-white"}`}
          />
        ) : (
          <div
            className={`w-14 h-14 border border-dashed border-slate-300 bg-slate-50 ${round ? "rounded-full" : "rounded-lg"}`}
          />
        )}
        <label className="px-3 py-2 rounded-lg bg-[#10152A] text-white text-xs font-semibold cursor-pointer">
          {uploading ? "Enviando..." : url ? "Trocar imagem" : "Enviar imagem"}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={onPick} />
        </label>
        <span className="text-xs text-slate-500">PNG, JPG ou WebP, até 2 MB.</span>
      </div>
    </div>
  );
}

function field(label: string, children: ReactNode) {
  return (
    <label className="block text-sm">
      <span className="text-slate-600">{label}</span>
      {children}
    </label>
  );
}

const inputClass = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2";

export function BookingPageEditor({
  pagina,
  logoUrl,
  onLogoUrl,
  onChange,
  onPickImage,
  uploading,
}: BookingPageEditorProps) {
  const patch = (partial: Partial<BookingPage>) => onChange({ ...pagina, ...partial });
  const pick = (target: string) => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onPickImage(file, target);
  };

  const updateQuestion = (index: number, partial: Partial<BookingQuestion>) => {
    patch({
      preBookingQuestions: pagina.preBookingQuestions.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...partial } : item,
      ),
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-display text-base font-semibold text-[#10152A]">Página de agendamento</h3>
        <p className="text-sm text-slate-600 mt-1">
          O que a pessoa vê em /agendar. Campos vazios usam o título, a descrição e o nome da empresa.
        </p>
      </div>

      {field(
        "Título da página",
        <input
          value={pagina.headline}
          onChange={(event) => patch({ headline: event.target.value })}
          className={inputClass}
        />,
      )}
      {field(
        "Subtítulo",
        <textarea
          value={pagina.subheadline}
          onChange={(event) => patch({ subheadline: event.target.value })}
          rows={2}
          className={inputClass}
        />,
      )}
      <div className="grid grid-cols-2 gap-3">
        {field(
          "Nome de quem recebe",
          <input
            value={pagina.hostName}
            onChange={(event) => patch({ hostName: event.target.value })}
            className={inputClass}
          />,
        )}
        {field(
          "Cargo",
          <input
            value={pagina.hostRole}
            onChange={(event) => patch({ hostRole: event.target.value })}
            className={inputClass}
          />,
        )}
      </div>

      <ImageUpload
        label="Foto de quem recebe"
        url={pagina.hostPhotoUrl}
        round
        uploading={uploading === "host"}
        onPick={pick("host")}
      />
      <ImageUpload
        label="Logo"
        url={logoUrl}
        uploading={uploading === "logo"}
        onPick={pick("logo")}
      />

      <fieldset className="grid grid-cols-2 gap-3">
        <legend className="text-sm text-slate-600 mb-1">Cores</legend>
        {(
          [
            ["primary", "Destaque"],
            ["secondary", "Base"],
            ["background", "Fundo"],
            ["text", "Texto"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="text-sm text-slate-600">
            {label}
            <span className="mt-1 flex items-center gap-2">
              <input
                type="color"
                value={pagina.brandColors[key]}
                onChange={(event) =>
                  patch({ brandColors: { ...pagina.brandColors, [key]: event.target.value } })
                }
                className="h-9 w-12 rounded border border-slate-300 bg-white cursor-pointer"
              />
              <input
                value={pagina.brandColors[key]}
                onChange={(event) =>
                  patch({ brandColors: { ...pagina.brandColors, [key]: event.target.value } })
                }
                className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs"
              />
            </span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600">Como é a conversa</p>
          <button
            type="button"
            disabled={pagina.agendaItems.length >= 4}
            onClick={() => patch({ agendaItems: [...pagina.agendaItems, { title: "", description: "" }] })}
            className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" /> Item
          </button>
        </div>
        {pagina.agendaItems.map((item, index) => (
          <div key={index} className="border border-slate-200 rounded-lg p-3 space-y-2">
            <div className="flex justify-end gap-1">
              <button type="button" aria-label="Subir" onClick={() => patch({ agendaItems: move(pagina.agendaItems, index, -1) })} className="cursor-pointer"><ChevronUp className="w-4 h-4" /></button>
              <button type="button" aria-label="Descer" onClick={() => patch({ agendaItems: move(pagina.agendaItems, index, 1) })} className="cursor-pointer"><ChevronDown className="w-4 h-4" /></button>
              <button type="button" aria-label="Remover" onClick={() => patch({ agendaItems: pagina.agendaItems.filter((_, itemIndex) => itemIndex !== index) })} className="cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            </div>
            <input
              value={item.title}
              placeholder="Título"
              onChange={(event) =>
                patch({
                  agendaItems: pagina.agendaItems.map((entry, itemIndex) =>
                    itemIndex === index ? { ...entry, title: event.target.value } : entry,
                  ),
                })
              }
              className={inputClass}
            />
            <input
              value={item.description}
              placeholder="Descrição curta"
              onChange={(event) =>
                patch({
                  agendaItems: pagina.agendaItems.map((entry, itemIndex) =>
                    itemIndex === index ? { ...entry, description: event.target.value } : entry,
                  ),
                })
              }
              className={inputClass}
            />
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600">Prova social</p>
          <button
            type="button"
            disabled={pagina.socialProof.length >= 4}
            onClick={() =>
              patch({ socialProof: [...pagina.socialProof, { type: "texto", label: "", imageUrl: "" }] })
            }
            className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" /> Item
          </button>
        </div>
        {pagina.socialProof.map((item, index) => (
          <div key={index} className="border border-slate-200 rounded-lg p-3 space-y-2">
            <div className="flex justify-between gap-2">
              <select
                value={item.type}
                onChange={(event) =>
                  patch({
                    socialProof: pagina.socialProof.map((entry, itemIndex) =>
                      itemIndex === index
                        ? { ...entry, type: event.target.value === "logo" ? "logo" : "texto" }
                        : entry,
                    ),
                  })
                }
                className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="texto">Texto</option>
                <option value="logo">Logo</option>
              </select>
              <span className="flex gap-1">
                <button type="button" aria-label="Subir" onClick={() => patch({ socialProof: move(pagina.socialProof, index, -1) })} className="cursor-pointer"><ChevronUp className="w-4 h-4" /></button>
                <button type="button" aria-label="Descer" onClick={() => patch({ socialProof: move(pagina.socialProof, index, 1) })} className="cursor-pointer"><ChevronDown className="w-4 h-4" /></button>
                <button type="button" aria-label="Remover" onClick={() => patch({ socialProof: pagina.socialProof.filter((_, itemIndex) => itemIndex !== index) })} className="cursor-pointer"><Trash2 className="w-4 h-4" /></button>
              </span>
            </div>
            <input
              value={item.label}
              placeholder="Texto"
              onChange={(event) =>
                patch({
                  socialProof: pagina.socialProof.map((entry, itemIndex) =>
                    itemIndex === index ? { ...entry, label: event.target.value } : entry,
                  ),
                })
              }
              className={inputClass}
            />
            {item.type === "logo" && (
              <div className="flex items-center gap-2">
                <input
                  value={item.imageUrl}
                  placeholder="https://"
                  onChange={(event) =>
                    patch({
                      socialProof: pagina.socialProof.map((entry, itemIndex) =>
                        itemIndex === index ? { ...entry, imageUrl: event.target.value } : entry,
                      ),
                    })
                  }
                  className={inputClass}
                />
                <label className="shrink-0 text-xs font-semibold cursor-pointer">
                  {uploading === `proof-${index}` ? "Enviando..." : "Enviar"}
                  <input type="file" accept="image/*" className="sr-only" onChange={pick(`proof-${index}`)} />
                </label>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600">Perguntas antes de confirmar</p>
          <button
            type="button"
            disabled={pagina.preBookingQuestions.length >= 8}
            onClick={() =>
              patch({
                preBookingQuestions: [
                  ...pagina.preBookingQuestions,
                  { id: newQuestionId(), label: "", type: "texto", options: [], required: false },
                ],
              })
            }
            className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" /> Pergunta
          </button>
        </div>
        {pagina.preBookingQuestions.map((question, index) => (
          <div key={question.id} className="border border-slate-200 rounded-lg p-3 space-y-2">
            <div className="flex justify-end gap-1">
              <button type="button" aria-label="Subir" onClick={() => patch({ preBookingQuestions: move(pagina.preBookingQuestions, index, -1) })} className="cursor-pointer"><ChevronUp className="w-4 h-4" /></button>
              <button type="button" aria-label="Descer" onClick={() => patch({ preBookingQuestions: move(pagina.preBookingQuestions, index, 1) })} className="cursor-pointer"><ChevronDown className="w-4 h-4" /></button>
              <button type="button" aria-label="Remover" onClick={() => patch({ preBookingQuestions: pagina.preBookingQuestions.filter((_, itemIndex) => itemIndex !== index) })} className="cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            </div>
            <input
              value={question.label}
              placeholder="Pergunta"
              onChange={(event) => updateQuestion(index, { label: event.target.value })}
              className={inputClass}
            />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <select
                value={question.type}
                onChange={(event) =>
                  updateQuestion(index, { type: event.target.value === "opcoes" ? "opcoes" : "texto" })
                }
                className="rounded-lg border border-slate-300 px-2 py-1"
              >
                <option value="texto">Texto</option>
                <option value="opcoes">Opções</option>
              </select>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={question.required}
                  onChange={(event) => updateQuestion(index, { required: event.target.checked })}
                />
                Obrigatória
              </label>
            </div>
            {question.type === "opcoes" && (
              <textarea
                value={question.options.join("\n")}
                rows={3}
                placeholder={"Uma opção por linha"}
                onChange={(event) =>
                  updateQuestion(index, {
                    options: event.target.value.split("\n").slice(0, 6),
                  })
                }
                className={inputClass}
              />
            )}
          </div>
        ))}
      </div>

      {field(
        "Texto da confirmação",
        <textarea
          value={pagina.confirmationText}
          onChange={(event) => patch({ confirmationText: event.target.value })}
          rows={2}
          className={inputClass}
        />,
      )}
      {field(
        "Aviso na confirmação",
        <input
          value={pagina.whatsappNotice}
          onChange={(event) => patch({ whatsappNotice: event.target.value })}
          placeholder="Você recebe a confirmação e um lembrete por e-mail."
          className={inputClass}
        />,
      )}
      {field(
        "Horários visíveis por dia (vazio mostra todos)",
        <input
          type="number"
          min={1}
          max={24}
          value={pagina.maxSlotsPerDay ?? ""}
          onChange={(event) => {
            const raw = event.target.value;
            patch({ maxSlotsPerDay: raw === "" ? null : Number(raw) });
          }}
          className={inputClass}
        />,
      )}
    </div>
  );
}
