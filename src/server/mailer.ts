// =============================================================================
// Gmail SMTP mailer (nodemailer) — sends real 6-digit Email OTP codes.
//
// Configuration (set in .env / Render env, never committed):
//   SMTP_USER                 — Gmail address that sends the OTP
//   SMTP_PASS / SMTP_PASSWORD  — Gmail App Password (16-char, not the login pwd)
//   SMTP_FROM                 — optional "Display Name <addr>" override
//
// Graceful by design: if SMTP is not configured or a send fails, the OTP is
// still issued and (in non-production) surfaced as a sandbox code, so the
// registration flow keeps working without live email delivery.
// =============================================================================

import nodemailer, { type Transporter } from 'nodemailer';

function smtpUser(): string | undefined {
  return process.env.SMTP_USER?.trim() || undefined;
}

function smtpPass(): string | undefined {
  // Gmail App Passwords are shown as four space-separated groups for readability
  // but are a single 16-char secret — strip all whitespace so a copied-with-spaces
  // value authenticates correctly.
  const raw = process.env.SMTP_PASS || process.env.SMTP_PASSWORD;
  return raw ? raw.replace(/\s+/g, '') || undefined : undefined;
}

/** True when a Gmail SMTP user + app password are both present in the env. */
export function isEmailConfigured(): boolean {
  return Boolean(smtpUser() && smtpPass());
}

let transporter: Transporter | null = null;
let initialised = false;

function getTransport(): Transporter | null {
  if (initialised) return transporter;
  initialised = true;
  const user = smtpUser();
  const pass = smtpPass();
  if (!user || !pass) {
    transporter = null;
    return null;
  }
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });
  return transporter;
}

function otpEmailBody(code: string, purpose: 'REGISTER' | 'RECOVERY'): { subject: string; text: string; html: string } {
  const action =
    purpose === 'RECOVERY'
      ? 'reset your ekID account password'
      : 'complete your Unified ekID account registration';
  const subject =
    purpose === 'RECOVERY'
      ? 'Nagorik Protikar — ekID Password Recovery OTP'
      : 'Nagorik Protikar — ekID Registration OTP';
  const text =
    `Nagorik Protikar (নাগরিক প্রতিকার)\n\n` +
    `Your 6-digit verification code to ${action} is: ${code}\n\n` +
    `This code is valid for 5 minutes. Do not share it with anyone.\n` +
    `আপনার ৬-সংখ্যার যাচাই কোড: ${code} (৫ মিনিট পর্যন্ত বৈধ)।`;
  const html =
    `<div style="font-family:system-ui,Segoe UI,Roboto,sans-serif;max-width:480px;margin:auto">
      <h2 style="color:#006A4E;margin:0 0 4px">Nagorik Protikar · নাগরিক প্রতিকার</h2>
      <p style="color:#334155;font-size:14px;margin:0 0 16px">Your 6-digit code to ${action}:</p>
      <div style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0f172a;background:#F7FAF8;border:1px solid #D5E8E0;border-radius:10px;padding:14px 0;text-align:center">${code}</div>
      <p style="color:#64748b;font-size:12px;margin:16px 0 0">Valid for 5 minutes. Do not share this code with anyone.<br/>এই কোডটি ৫ মিনিট পর্যন্ত বৈধ। কারও সাথে শেয়ার করবেন না।</p>
    </div>`;
  return { subject, text, html };
}

/**
 * Sends the 6-digit OTP to the given email address over Gmail SMTP.
 * Returns true if the message was accepted for delivery, false otherwise
 * (misconfigured SMTP or a send error — caller falls back gracefully).
 */
export async function sendOtpEmail(
  to: string,
  code: string,
  purpose: 'REGISTER' | 'RECOVERY'
): Promise<boolean> {
  const tx = getTransport();
  if (!tx) {
    console.warn('[mailer] SMTP not configured (SMTP_USER / SMTP_PASS) — Email OTP not delivered.');
    return false;
  }
  const { subject, text, html } = otpEmailBody(code, purpose);
  try {
    await tx.sendMail({
      from: process.env.SMTP_FROM?.trim() || `Nagorik Protikar <${smtpUser()}>`,
      to,
      subject,
      text,
      html,
    });
    return true;
  } catch (err) {
    console.error('[mailer] Failed to send Email OTP:', err instanceof Error ? err.message : err);
    return false;
  }
}
