import { clipText } from "./validate";

export interface BookingMailInput {
  toEmail: string;
  toName: string;
  titulo: string;
  hostName: string;
  duracaoMin: number;
  inicio: Date;
  fim: Date;
  meetLink: string;
  manageUrl: string;
  confirmationText: string;
  apiKey: string;
  senderEmail: string;
  senderName: string;
}

function formatWhen(date: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendBrevoEmail(input: {
  apiKey: string;
  senderEmail: string;
  senderName: string;
  toEmail: string;
  toName: string;
  subject: string;
  html: string;
  text: string;
  tags: string[];
  scheduledAt?: string;
}): Promise<void> {
  const body: Record<string, unknown> = {
    sender: { email: input.senderEmail, name: input.senderName },
    to: [{ email: input.toEmail, name: input.toName }],
    subject: input.subject,
    htmlContent: input.html,
    textContent: input.text,
    tags: input.tags,
  };
  if (input.scheduledAt) body.scheduledAt = input.scheduledAt;

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": input.apiKey,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Brevo ${response.status}: ${detail.slice(0, 300)}`);
  }
}

function mailBodies(input: BookingMailInput, kind: "confirmacao" | "lembrete") {
  const when = formatWhen(input.inicio);
  const title = escapeHtml(input.titulo);
  const host = escapeHtml(input.hostName);
  const name = escapeHtml(input.toName);
  const meet = escapeHtml(input.meetLink);
  const manage = escapeHtml(input.manageUrl);
  const note = escapeHtml(input.confirmationText);
  const heading = kind === "confirmacao" ? "Conversa confirmada" : "Lembrete da sua conversa";
  const intro =
    kind === "confirmacao"
      ? note || "Sua conversa está marcada. O convite fica no calendário."
      : `Falta pouco para a conversa com ${host}.`;

  const html = `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:0;background:#F8FAFC;color:#10152A;font-family:system-ui,-apple-system,Segoe UI,sans-serif;">
  <div style="max-width:560px;margin:0 auto;padding:28px 18px;">
    <p style="margin:0 0 8px;color:#F97316;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">BuildAI</p>
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">${heading}</h1>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.5;">Olá, ${name}. ${intro}</p>
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:18px;">
      <p style="margin:0 0 6px;font-size:13px;color:#64748b;">${title} · ${input.duracaoMin} minutos</p>
      <p style="margin:0 0 6px;font-size:18px;font-weight:700;text-transform:capitalize;">${escapeHtml(when)}</p>
      <p style="margin:0 0 14px;font-size:12px;color:#64748b;">Horário de Brasília · com ${host}</p>
      ${
        meet
          ? `<p style="margin:0 0 14px;"><a href="${meet}" style="color:#EA580C;font-weight:600;">Entrar no Google Meet</a></p>`
          : ""
      }
      <p style="margin:0;font-size:12px;color:#64748b;word-break:break-all;">Cancelar ou remarcar: <a href="${manage}" style="color:#10152A;">${manage}</a></p>
    </div>
  </div>
</body>
</html>`;

  const text = [
    heading,
    `Olá, ${input.toName}. ${intro}`,
    `${input.titulo} · ${when} (Brasília)`,
    input.meetLink ? `Meet: ${input.meetLink}` : "",
    `Cancelar ou remarcar: ${input.manageUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return { html, text, when };
}

export async function sendBookingEmails(input: BookingMailInput): Promise<{
  confirmacao: boolean;
  lembrete: boolean;
}> {
  const apiKey = input.apiKey.trim();
  const senderEmail = clipText(input.senderEmail, 160);
  const toEmail = clipText(input.toEmail, 160);
  if (!apiKey || !senderEmail || !toEmail) {
    return { confirmacao: false, lembrete: false };
  }

  const confirmation = mailBodies(input, "confirmacao");
  await sendBrevoEmail({
    apiKey,
    senderEmail,
    senderName: clipText(input.senderName, 80) || "BuildAI",
    toEmail,
    toName: clipText(input.toName, 120) || toEmail,
    subject: `Conversa confirmada · ${input.titulo}`.slice(0, 150),
    html: confirmation.html,
    text: confirmation.text,
    tags: ["agenda", "confirmacao"],
  });

  let lembrete = false;
  const reminderAt = new Date(input.inicio.getTime() - 2 * 60 * 60 * 1000);
  if (reminderAt.getTime() > Date.now() + 10 * 60 * 1000) {
    const reminder = mailBodies(input, "lembrete");
    await sendBrevoEmail({
      apiKey,
      senderEmail,
      senderName: clipText(input.senderName, 80) || "BuildAI",
      toEmail,
      toName: clipText(input.toName, 120) || toEmail,
      subject: `Lembrete · ${input.titulo}`.slice(0, 150),
      html: reminder.html,
      text: reminder.text,
      tags: ["agenda", "lembrete"],
      scheduledAt: reminderAt.toISOString(),
    });
    lembrete = true;
  }

  return { confirmacao: true, lembrete };
}
