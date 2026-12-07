/**
 * Sends through the same Apps Script relay as /api/contact.
 * The relay accepts any valid "to" address. See docs/admin.md.
 */
import { PARTY_INBOX } from "../contact-directory.js";
import { appsScriptIsConfigured } from "../contact.js";

/**
 * @param {D1Database} db
 */
export async function emailsEnabled(db) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'emails_enabled'").first();
  return row?.value === "1";
}

/**
 * Separate from the reminder switch. Off until a chair turns it on.
 * @param {D1Database} db
 */
export async function intakeEmailsEnabled(db) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'intake_emails_enabled'").first();
  return row?.value === "1";
}

/**
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {D1Database} db
 * @param {{ to: string, subject: string, message: string }} message
 */
export async function sendAdminEmail(env, db, message) {
  if (!(await emailsEnabled(db))) {
    return { ok: false, sent: false, reason: "disabled" };
  }
  return deliverAdminEmail(env, message);
}

/**
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {D1Database} db
 * @param {{ to: string, subject: string, message: string }} message
 */
export async function sendIntakeEmail(env, db, message) {
  if (!(await intakeEmailsEnabled(db))) {
    return { ok: false, sent: false, reason: "disabled" };
  }
  return deliverAdminEmail(env, message);
}

/**
 * Approval notes and new-request notes. These do not look at the Settings switches.
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {{ to: string, subject: string, message: string }} message
 */
export async function sendTransactionalEmail(env, message) {
  return deliverAdminEmail(env, message);
}

/**
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {{ to: string, subject: string, message: string }} message
 */
async function deliverAdminEmail(env, message) {
  if (!appsScriptIsConfigured(env)) {
    return { ok: false, sent: false, reason: "mailer_not_configured" };
  }
  const subject = message.subject.replace(/[\r\n]/g, " ").slice(0, 180);
  const payload = {
    token: env.APPS_SCRIPT_TOKEN,
    to: message.to,
    replyTo: PARTY_INBOX,
    subject,
    message: message.message,
    bccParty: false,
  };
  let upstream;
  try {
    upstream = await fetch(String(env.APPS_SCRIPT_URL), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "admin mail failed",
        reason: error instanceof Error ? error.name : "fetch",
      }),
    );
    return { ok: false, sent: false, reason: "fetch_failed" };
  }
  /** @type {{ ok?: boolean } | null} */
  let body = null;
  try {
    body = await upstream.json();
  } catch {
    body = null;
  }
  if (!upstream.ok || body?.ok !== true) {
    console.error(JSON.stringify({ message: "admin mail rejected", status: upstream.status }));
    return { ok: false, sent: false, reason: "rejected" };
  }
  return { ok: true, sent: true };
}
