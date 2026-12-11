import { useEffect, useState } from "react";

const STEPS = [
  "Abrindo a conversa com a BuildAI…",
  "Fazendo consulta automatizada na agenda de Marcos…",
  "Lendo compromissos e bloqueios do calendário…",
  "Otimizando a grade de horários…",
  "Escolhendo a melhor grade de horário para você…",
  "Montando os dias com vagas reais…",
  "Quase lá — preparando a tela de agendamento…",
] as const;

interface BookingLoadingProcessProps {
  hostName?: string;
}

export function BookingLoadingProcess({ hostName }: BookingLoadingProcessProps) {
  const [step, setStep] = useState(0);
  const name = (hostName || "Marcos").trim() || "Marcos";
  const lines = STEPS.map((line) =>
    line.includes("agenda de Marcos")
      ? line.replace("agenda de Marcos", `agenda de ${name}`)
      : line,
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStep((current) => (current + 1) % STEPS.length);
    }, 1100);
    return () => window.clearInterval(timer);
  }, []);

  const progress = ((step + 1) / lines.length) * 100;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#10152A]">
      <div
        className="h-1.5 w-full overflow-hidden"
        style={{ background: "linear-gradient(90deg, #10152A, #1B2342)" }}
        aria-hidden
      >
        <div
          className="h-full origin-left booking-load-bar"
          style={{
            width: `${Math.max(18, progress)}%`,
            background: "linear-gradient(90deg, #F97316, #EA580C)",
          }}
        />
      </div>

      <main className="max-w-lg mx-auto px-5 py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F97316]">
          BuildAI
        </p>
        <h1 className="font-display text-2xl font-semibold mt-3 leading-tight">
          Preparando sua conversa
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Em poucos segundos a grade aparece com horários reais da agenda.
        </p>

        <div
          className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_40px_-28px_rgba(16,21,42,0.45)]"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#10152A] text-[#F97316]"
              aria-hidden
            >
              <span className="booking-load-pulse h-2.5 w-2.5 rounded-full bg-current" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Etapa {step + 1} de {lines.length}
              </p>
              <p
                key={step}
                className="booking-load-copy mt-1.5 text-sm font-medium leading-relaxed text-[#10152A]"
              >
                {lines[step]}
              </p>
            </div>
          </div>

          <ul className="mt-5 space-y-2.5" aria-hidden>
            {lines.map((line, index) => {
              const done = index < step;
              const active = index === step;
              return (
                <li
                  key={line}
                  className={`flex items-center gap-2.5 text-xs transition-opacity duration-300 ${
                    active ? "opacity-100" : done ? "opacity-55" : "opacity-25"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? "bg-[#F97316] booking-load-pulse" : done ? "bg-[#10152A]" : "bg-slate-300"
                    }`}
                  />
                  <span className={active ? "font-semibold text-[#10152A]" : "text-slate-600"}>
                    {line}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </main>
    </div>
  );
}
