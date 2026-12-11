import type { FormEvent, ReactNode } from "react";
import { formatTimeSP } from "../lib/date";
import { dayBits, maskBrazilPhone } from "../lib/bookingPage";
import type { AgendaDay, BookingPage, BookingQuestion } from "../types/agenda";

export interface SlotChoice {
  iso: string;
  ocupado: boolean;
}

interface BookingPublicViewProps {
  empresaNome: string;
  logoUrl: string;
  duracaoMin: number;
  pagina: BookingPage;
  googleConectado: boolean;
  days: AgendaDay[];
  selectedDay: string;
  selectedSlot: string;
  grade: SlotChoice[];
  showAllSlots: boolean;
  nome: string;
  telefone: string;
  email: string;
  respostas: Record<string, string>;
  submitting: boolean;
  error: string | null;
  onSelectDay: (day: string) => void;
  onSelectSlot: (iso: string) => void;
  onShowAllSlots: () => void;
  onNome: (value: string) => void;
  onTelefone: (value: string) => void;
  onEmail: (value: string) => void;
  onResposta: (id: string, value: string) => void;
  onSubmit: () => void;
}

function questionControl(
  question: BookingQuestion,
  value: string,
  onChange: (value: string) => void,
) {
  if (question.type === "opcoes") {
    return (
      <select
        required={question.required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
      >
        <option value="">Escolha</option>
        {question.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      required={question.required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
    />
  );
}

export function BookingPublicView({
  empresaNome,
  logoUrl,
  duracaoMin,
  pagina,
  googleConectado,
  days,
  selectedDay,
  selectedSlot,
  grade,
  showAllSlots,
  nome,
  telefone,
  email,
  respostas,
  submitting,
  error,
  onSelectDay,
  onSelectSlot,
  onShowAllSlots,
  onNome,
  onTelefone,
  onEmail,
  onResposta,
  onSubmit,
}: BookingPublicViewProps) {
  const colors = pagina.brandColors;
  const limit = pagina.maxSlotsPerDay;
  const visible = limit && !showAllSlots ? grade.slice(0, limit) : grade;
  const hidden = limit ? Math.max(0, grade.length - visible.length) : 0;
  const selected = grade.find((slot) => slot.iso === selectedSlot && !slot.ocupado);
  const initial = (pagina.hostName || empresaNome || "B").trim().charAt(0).toUpperCase();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <div className="min-h-screen" style={{ background: colors.background, color: colors.text }}>
      <header
        className="text-white"
        style={{ background: `linear-gradient(145deg, ${colors.primary}, ${colors.secondary})` }}
      >
        <div className="max-w-lg mx-auto px-5 pt-8 pb-10">
          <div className="flex items-center justify-between gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="h-10 w-auto max-w-[140px] object-contain" />
            ) : (
              <span className="text-sm font-semibold tracking-wide">{empresaNome}</span>
            )}
            <span className="text-xs text-white/80">{duracaoMin} min</span>
          </div>
          <div className="mt-6 flex items-center gap-3">
            {pagina.hostPhotoUrl ? (
              <img
                src={pagina.hostPhotoUrl}
                alt=""
                className="w-14 h-14 rounded-full object-cover border-2 border-white/40"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-white/15 text-xl font-semibold flex items-center justify-center">
                {initial}
              </div>
            )}
            <div className="min-w-0">
              <p className="font-semibold truncate">{pagina.hostName || empresaNome}</p>
              {pagina.hostRole && <p className="text-sm text-white/80 truncate">{pagina.hostRole}</p>}
            </div>
          </div>
          <h1 className="font-display text-3xl font-semibold leading-tight mt-6">{pagina.headline}</h1>
          {pagina.subheadline && (
            <p className="mt-3 text-base text-white/90 leading-relaxed">{pagina.subheadline}</p>
          )}
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-6">
        {pagina.agendaItems.length > 0 && (
          <section aria-labelledby="como-e" className="space-y-3">
            <h2 id="como-e" className="text-sm font-semibold uppercase tracking-wide">
              Como é a conversa
            </h2>
            <ul className="space-y-2">
              {pagina.agendaItems.map((item) => (
                <li key={item.title} className="bg-white rounded-2xl border border-black/5 p-4 flex gap-3">
                  <span
                    aria-hidden
                    className="mt-0.5 w-8 h-8 rounded-full text-white text-sm font-semibold flex items-center justify-center shrink-0"
                    style={{ background: colors.primary }}
                  >
                    {item.title.trim().charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <p className="font-semibold">{item.title}</p>
                    {item.description && <p className="text-sm mt-1 opacity-80">{item.description}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {pagina.socialProof.length > 0 && (
          <ul className="flex gap-3 overflow-x-auto pb-1" aria-label="Prova social">
            {pagina.socialProof.map((item) => (
              <li
                key={`${item.type}-${item.label}`}
                className="shrink-0 bg-white rounded-xl border border-black/5 px-3 py-2 flex items-center gap-2"
              >
                {item.type === "logo" && item.imageUrl ? (
                  <img src={item.imageUrl} alt={item.label || ""} className="h-8 w-auto max-w-[120px] object-contain" />
                ) : (
                  <span className="text-sm font-medium">{item.label}</span>
                )}
              </li>
            ))}
          </ul>
        )}

        {!googleConectado && (
          <p className="text-sm bg-white border border-black/5 rounded-xl p-4" role="status">
            Esta agenda ainda não está conectada ao calendário.
          </p>
        )}
        {googleConectado && days.length === 0 && (
          <p className="text-sm bg-white border border-black/5 rounded-xl p-4" role="status">
            Nenhum horário livre nesta janela.
          </p>
        )}

        {days.length > 0 && (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Dias">
              {days.map((day) => {
                const bits = dayBits(day.data);
                const active = day.data === selectedDay;
                return (
                  <button
                    key={day.data}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectDay(day.data)}
                    className={`shrink-0 w-16 rounded-xl border px-2 py-2 text-center cursor-pointer ${
                      active ? "text-white border-transparent" : "bg-white border-black/10"
                    }`}
                    style={active ? { background: colors.secondary, borderColor: colors.secondary } : undefined}
                  >
                    <span className="block text-[11px] uppercase">{bits.week}</span>
                    <span className="block text-sm font-semibold">{bits.date}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {visible.map((slot) => {
                const active = slot.iso === selectedSlot && !slot.ocupado;
                return (
                  <button
                    key={slot.iso}
                    type="button"
                    disabled={slot.ocupado}
                    aria-disabled={slot.ocupado}
                    onClick={() => onSelectSlot(slot.iso)}
                    className={`rounded-lg border px-2 py-2 text-sm font-medium ${
                      slot.ocupado
                        ? "bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed"
                        : active
                          ? "text-white border-transparent cursor-pointer"
                          : "bg-white border-black/10 cursor-pointer"
                    }`}
                    style={active ? { background: colors.primary } : undefined}
                  >
                    <span className="block">{formatTimeSP(slot.iso)}</span>
                    {slot.ocupado && (
                      <span className="block text-[10px] font-normal no-underline">Ocupado</span>
                    )}
                  </button>
                );
              })}
            </div>
            {hidden > 0 && (
              <button
                type="button"
                onClick={onShowAllSlots}
                className="text-sm font-semibold underline cursor-pointer"
                style={{ color: colors.primary }}
              >
                Ver mais {hidden} horários
              </button>
            )}
          </>
        )}

        {selected && (
          <form className="bg-white border border-black/5 rounded-2xl p-4 space-y-3" onSubmit={submit}>
            <p className="text-sm font-semibold">
              {dayBits(selectedDay).date} às {formatTimeSP(selected.iso)}
            </p>
            <label className="block text-sm">
              Nome
              <input
                required
                value={nome}
                onChange={(event) => onNome(event.target.value)}
                autoComplete="name"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block text-sm">
              WhatsApp
              <input
                required
                value={telefone}
                onChange={(event) => onTelefone(maskBrazilPhone(event.target.value))}
                inputMode="tel"
                autoComplete="tel"
                placeholder="(11) 90000-0000"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block text-sm">
              E-mail
              <input
                required
                type="email"
                value={email}
                onChange={(event) => onEmail(event.target.value)}
                autoComplete="email"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            {pagina.preBookingQuestions.map((question) => (
              <label key={question.id} className="block text-sm">
                {question.label}
                {question.required ? "" : " (opcional)"}
                {questionControl(question, respostas[question.id] ?? "", (value) => onResposta(question.id, value))}
              </label>
            ))}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg text-white py-3 text-sm font-semibold disabled:opacity-60 cursor-pointer"
              style={{ background: colors.secondary }}
            >
              {submitting ? "Confirmando..." : "Confirmar conversa"}
            </button>
          </form>
        )}
        {error && (
          <p className="text-sm" role="alert" style={{ color: colors.primary }}>
            {error}
          </p>
        )}
      </main>
    </div>
  );
}

export function BookingConfirmed({
  pagina,
  when,
  duracaoMin,
  meetLink,
  calendarUrl,
  manageUrl,
}: {
  pagina: BookingPage;
  when: string;
  duracaoMin: number;
  meetLink: string;
  calendarUrl: string;
  manageUrl: string;
}) {
  const colors = pagina.brandColors;
  return (
    <div className="min-h-screen" style={{ background: colors.background, color: colors.text }}>
      <main className="max-w-lg mx-auto px-4 py-10">
        <div className="bg-white border border-black/5 rounded-2xl p-5 space-y-4">
          <h1 className="font-display text-2xl font-semibold">Conversa confirmada</h1>
          <p className="text-sm leading-relaxed">{pagina.confirmationText}</p>
          <p className="font-display text-xl font-semibold capitalize">{when}</p>
          <p className="text-xs opacity-70">{duracaoMin} minutos · Horário de Brasília</p>
          {meetLink && (
            <a href={meetLink} target="_blank" rel="noopener noreferrer" className="block text-sm font-semibold break-all">
              {meetLink}
            </a>
          )}
          <a
            href={calendarUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex px-4 py-2.5 rounded-lg text-white text-sm font-semibold"
            style={{ background: colors.primary }}
          >
            Adicionar ao calendário
          </a>
          <p className="text-sm">{pagina.whatsappNotice}</p>
          <p className="text-xs opacity-70 break-all">Para cancelar ou remarcar: {manageUrl}</p>
        </div>
      </main>
    </div>
  );
}

export function BookingStatus({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#10152A]">
      <main className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 min-h-40">{children}</div>
      </main>
    </div>
  );
}
