import { useEffect, useMemo, useState } from "react";
import {
  confirmHorario,
  fetchHorarios,
  fetchPublicAgenda,
  googleCalendarUrl,
} from "../lib/agendaApi";
import {
  bookingPageFromRaw,
  emptyBookingPage,
  presentBookingPage,
  readBookingQuery,
  withOccupancy,
} from "../lib/bookingPage";
import type { AgendaDay, BookingConfirmation, PublicAgenda } from "../types/agenda";
import { BookingLoadingProcess } from "../components/BookingLoadingProcess";
import { BookingConfirmed, BookingPublicView, BookingStatus } from "../components/BookingPublicView";

interface PublicBookingPageProps {
  slug: string;
}

function withPage(raw: PublicAgenda): PublicAgenda {
  const page = raw.pagina ? bookingPageFromRaw(raw.pagina) : emptyBookingPage();
  return {
    ...raw,
    pagina: presentBookingPage(page, {
      titulo: raw.titulo,
      descricao: raw.descricao,
      empresaNome: raw.empresaNome,
    }),
  };
}

export function PublicBookingPage({ slug }: PublicBookingPageProps) {
  const prefill = useMemo(readBookingQuery, []);
  const [profile, setProfile] = useState<PublicAgenda | null>(null);
  const [days, setDays] = useState<AgendaDay[]>([]);
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedSlot, setSelectedSlot] = useState("");
  const [showAllSlots, setShowAllSlots] = useState(false);
  const [nome, setNome] = useState(prefill.nome);
  const [telefone, setTelefone] = useState(prefill.tel);
  const [email, setEmail] = useState("");
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<BookingConfirmation | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const profileRequest = fetchPublicAgenda(slug)
      .then(withPage)
      .then((next) => {
        if (!cancelled) setProfile(next);
        return next;
      });
    const slotsRequest = fetchHorarios(slug).catch(() => null);
    Promise.all([profileRequest, slotsRequest])
      .then(([next, slots]) => {
        if (cancelled) return;
        setProfile(next);
        if (next.googleConectado && slots) {
          setDays(slots.dias);
          setSelectedDay(slots.dias[0]?.data ?? "");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setProfile(null);
          setError(err instanceof Error ? err.message : "Agenda não encontrada.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const horarios = days.find((day) => day.data === selectedDay)?.horarios ?? [];
  const grade = useMemo(() => withOccupancy(horarios), [horarios]);

  const submit = async () => {
    if (!selectedSlot || !profile) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await confirmHorario(slug, {
        inicio: selectedSlot,
        nome,
        telefone,
        email,
        empresa: "",
        mensagem: "",
        leadId: prefill.lead,
        respostas,
        src: prefill.src,
        utm: prefill.utm,
      });
      setDone(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível confirmar.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <BookingLoadingProcess
        hostName={profile?.pagina.hostName || profile?.empresaNome || "Marcos"}
      />
    );
  }

  if (!profile) {
    return (
      <BookingStatus>
        <h1 className="font-display text-xl font-semibold">Agenda não encontrada</h1>
        <p className="text-sm text-slate-600 mt-2">{error || "Este link não está ativo."}</p>
      </BookingStatus>
    );
  }

  if (done) {
    const when = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      weekday: "long",
      day: "2-digit",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(done.inicio));
    return (
      <BookingConfirmed
        pagina={profile.pagina}
        when={when}
        duracaoMin={profile.duracaoMin}
        meetLink={done.meetLink}
        manageUrl={done.manageUrl}
        calendarUrl={googleCalendarUrl({
          title: done.titulo,
          start: done.inicio,
          end: done.fim,
          details: done.meetLink,
          location: done.meetLink,
        })}
      />
    );
  }

  return (
    <BookingPublicView
      empresaNome={profile.empresaNome}
      logoUrl={profile.logoUrl}
      duracaoMin={profile.duracaoMin}
      pagina={profile.pagina}
      googleConectado={profile.googleConectado}
      days={days}
      selectedDay={selectedDay}
      selectedSlot={selectedSlot}
      grade={grade}
      showAllSlots={showAllSlots}
      nome={nome}
      telefone={telefone}
      email={email}
      respostas={respostas}
      submitting={submitting}
      error={error}
      onSelectDay={(day) => {
        setSelectedDay(day);
        setSelectedSlot("");
        setShowAllSlots(false);
      }}
      onSelectSlot={setSelectedSlot}
      onShowAllSlots={() => setShowAllSlots(true)}
      onNome={setNome}
      onTelefone={setTelefone}
      onEmail={setEmail}
      onResposta={(id, value) => setRespostas((current) => ({ ...current, [id]: value }))}
      onSubmit={() => void submit()}
    />
  );
}
