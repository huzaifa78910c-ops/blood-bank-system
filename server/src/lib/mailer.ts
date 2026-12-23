/**
 * Outgoing email. MAIL_DRIVER=smtp (default) sends over SMTP with Nodemailer; in
 * development the SMTP server is Mailpit on localhost, which captures every message
 * in a local inbox. MAIL_DRIVER=brevo sends through Brevo's HTTPS API, for hosting
 * platforms that block SMTP ports. In tests nothing is sent: messages go to
 * `testOutbox` for assertions.
 */
import nodemailer from 'nodemailer';
import { env, isTest } from '../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export const testOutbox: MailMessage[] = [];
/** Tests set fail = true to simulate an unreachable mail server. */
export const testMailControl = { fail: false };

const transport =
  isTest || env.MAIL_DRIVER !== 'smtp'
    ? null
    : nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
      });

/** Sends an email. Throws when the SMTP server refuses or cannot be reached. */
export async function sendMail(message: MailMessage): Promise<void> {
  if (isTest) {
    if (testMailControl.fail) throw new Error('Simulated SMTP failure');
    testOutbox.push(message);
    return;
  }
  if (env.MAIL_DRIVER === 'brevo') {
    await sendWithBrevo(message);
    return;
  }
  await transport!.sendMail({ from: env.MAIL_FROM, ...message });
}

/** Splits "Name <address>" (or a bare address) into its parts. */
export function parseMailbox(value: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<\s*([^>]+?)\s*>\s*$/.exec(value);
  if (!match) return { email: value.trim() };
  const name = match[1]!.replace(/^"|"$/g, '').trim();
  return name ? { name, email: match[2]! } : { email: match[2]! };
}

/** Brevo transactional email API (https://developers.brevo.com/reference/sendtransacemail). */
async function sendWithBrevo(message: MailMessage): Promise<void> {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: parseMailbox(env.MAIL_FROM),
      to: [{ email: message.to }],
      subject: message.subject,
      textContent: message.text,
      ...(message.html ? { htmlContent: message.html } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Brevo refused the email (HTTP ${res.status}): ${detail.slice(0, 300)}`);
  }
}

/** Escapes text for safe use inside an HTML email. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
