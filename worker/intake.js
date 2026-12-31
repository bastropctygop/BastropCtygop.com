/**
 * POST /api/event-request and POST /api/volunteer-signup.
 * Turnstile, a honeypot, and a per-IP limit. Success is a 303 to the thank-you page.
 */
import { clientIp, originAllowed } from "./admin/auth.js";
import {
  createEventRequest,
  createVolunteerSignup,
  formRateLimited,
  recordFormAttempt,
} from "./admin/intake-data.js";
import { listStaffMailRecipients, logNotification } from "./admin/data.js";
import { sendIntakeEmail, sendTransactionalEmail } from "./admin/mail.js";
import { ensureSchema } from "./admin/schema.js";
import { formBlock, formList, formText, htmlResponse, jsonResponse, redirect } from "./admin/http.js";
import { PARTY_INBOX } from "./contact-directory.js";
import { validateEventRequest, validateVolunteerSignup } from "./intake-fields.js";
import { verifyTurnstile } from "./turnstile.js";

const EVENT_SUCCESS = "/events/submit-success/";
const VOLUNTEER_SUCCESS = "/resources/volunteer-success/";
const REQUESTS_URL = "https://www.bastropctygop.com/admin/requests";
const UNAVAILABLE = "The form is temporarily unavailable. Please call the office at 512.409.1415.";

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, TURNSTILE_SECRET_KEY?: string, PUBLIC_ORIGIN?: string, APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {string} path
 */
export async function handleIntake(request, env, path) {
  const url = new URL(request.url);
  const eventForm = path === "/api/event-request";
  const success = eventForm ? EVENT_SUCCESS : VOLUNTEER_SUCCESS;
  if (request.method !== "POST") {
    return fail(request, "That action is not available.", 405, {}, { Allow: "POST" });
  }
  if (!env.DB) return fail(request, UNAVAILABLE, 503);
  try {
    await ensureSchema(env.DB);
    if (!originAllowed(request, url)) {
      return fail(request, "That request was blocked.", 403);
    }
    const ip = clientIp(request);
    const ipHash = await hashIp(ip, env.TURNSTILE_SECRET_KEY || "bcrp-intake");
    const formName = eventForm ? "event" : "volunteer";
    if (await formRateLimited(env.DB, formName, ipHash)) {
      return fail(request, "Too many submissions from this network. Please wait 15 minutes and try again.", 429);
    }
    await recordFormAttempt(env.DB, formName, ipHash);

    const form = await readBody(request);
    const possibleSpam = honeypotFilled(form);
    const input = eventForm ? readEvent(form) : readVolunteer(form);
    const errors = eventForm ? validateEventRequest(input) : validateVolunteerSignup(input);
    if (Object.keys(errors).length) {
      return fail(request, "Check the form and try again.", 400, errors);
    }
    if (!env.TURNSTILE_SECRET_KEY) {
      console.error(JSON.stringify({ message: "intake form unavailable", reason: "TURNSTILE_SECRET_KEY" }));
      return fail(request, UNAVAILABLE, 503);
    }
    const turnstile = await verifyTurnstile(input.turnstile, env.TURNSTILE_SECRET_KEY, ip, url.hostname);
    if (!turnstile.ok) {
      console.error(JSON.stringify({ message: "intake turnstile rejected", form: formName, reason: turnstile.reason }));
      return fail(request, "Verification failed. Please try again.", 403, {
        turnstile: "Verification failed. Please try again.",
      });
    }

    if (eventForm) {
      const row = await createEventRequest(env.DB, { ...input, possible_spam: possibleSpam ? 1 : 0 }, ipHash);
      if (!row?.id) throw new Error("event request was not saved");
      await notifyCoordinators(env, env.DB, row);
    } else {
      const { signup } = await createVolunteerSignup(env.DB, { ...input, possible_spam: possibleSpam ? 1 : 0 }, ipHash);
      if (!signup?.id) throw new Error("volunteer signup was not saved");
      await notifyIntake(env, env.DB, {
        kind: "volunteer_signup",
        dedupeKey: `intake-now:${signup.id}`,
        subject: `[bastropctygop.com] New volunteer sign-up: ${signup.name}`,
        message: [
          "Someone offered to volunteer.",
          "",
          `Name: ${signup.name}`,
          `Email: ${signup.email}`,
          `Phone: ${signup.phone}`,
          signup.precinct ? `Precinct: ${signup.precinct}` : "",
          `Interests: ${signup.interests}`,
          `Availability: ${signup.hours}`,
          signup.comments ? `Comments: ${signup.comments}` : "",
          signup.possible_spam ? "Possible spam: the hidden field was filled." : "",
          "",
          `Open their record: ${adminUrl(env, url, `/admin/people/${signup.person_id}`)}`,
        ].filter((line) => line !== "").join("\n"),
      });
    }
    if ((request.headers.get("accept") || "").includes("application/json")) {
      return jsonResponse({ ok: true });
    }
    return redirect(success);
  } catch (error) {
    const code = error && /** @type {{ code?: string }} */ (error).code;
    if (code === "too_large") return fail(request, "That submission is too long.", 413);
    console.error(JSON.stringify({ message: "intake form failed", reason: error instanceof Error ? error.name : "error" }));
    return fail(request, "Something went wrong. Please try again.", 500);
  }
}

/**
 * A filled hidden field is only a flag. Turnstile decides whether the form is accepted.
 * @param {FormData} form
 */
function honeypotFilled(form) {
  return Boolean(formText(form, "hp_field_x", 200) || formText(form, "bcrp_extra", 200) || formText(form, "company_url", 200));
}

/**
 * @param {Request} request
 */
async function readBody(request) {
  const length = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(length) && length > 100_000) {
    const error = new Error("too_large");
    error.code = "too_large";
    throw error;
  }
  return request.formData();
}

/**
 * @param {FormData} form
 */
function readEvent(form) {
  return {
    submitter_name: formText(form, "Submitter Name", 120),
    submitter_email: formText(form, "Submitter Email", 254),
    submitter_phone: formText(form, "Submitter Phone", 40),
    organization: formText(form, "Organization", 160),
    title: formText(form, "Event Title", 200),
    category: formText(form, "Event Category", 40),
    event_date: formText(form, "Event Date", 10),
    event_end_date: formText(form, "Event End Date", 10),
    event_time: formText(form, "Event Time", 120),
    location: formText(form, "Event Location", 200),
    address: formText(form, "Event Address", 300),
    description: formBlock(form, "Event Description", 5000),
    registration_url: formText(form, "Registration URL", 500),
    notes: formBlock(form, "Additional Notes", 2000),
    turnstile: formText(form, "cf-turnstile-response", 2048),
  };
}

/**
 * @param {FormData} form
 */
function readVolunteer(form) {
  return {
    name: formText(form, "name", 120),
    email: formText(form, "email", 254),
    phone: formText(form, "phone", 40),
    precinct: formText(form, "precinct", 32),
    interests: formList(form, "interests").map((item) => item.slice(0, 80)).slice(0, 12),
    hours: formText(form, "hours", 20),
    availability: formList(form, "availability").map((item) => item.slice(0, 40)).slice(0, 8),
    comments: formBlock(form, "comments", 2000),
    turnstile: formText(form, "cf-turnstile-response", 2048),
  };
}

/**
 * @param {string} ip
 * @param {string} pepper
 */
async function hashIp(ip, pepper) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${pepper}\n${ip}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * @param {{ PUBLIC_ORIGIN?: string }} env
 * @param {URL} url
 * @param {string} path
 */
function adminUrl(env, url, path) {
  const origin = env.PUBLIC_ORIGIN || url.origin;
  return new URL(path, origin).href;
}

/**
 * Mail failure does not fail the visitor's submission.
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {D1Database} db
 * @param {{ kind: string, dedupeKey: string, subject: string, message: string }} notice
 */
/**
 * Emails every active admin or event coordinator who has an address.
 * This does not use the volunteer-notification switch, and a mail failure
 * does not reject the visitor's submission.
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {D1Database} db
 * @param {Record<string, any>} row
 */
async function notifyCoordinators(env, db, row) {
  let recipients = [];
  try {
    recipients = await listStaffMailRecipients(db);
  } catch (error) {
    console.error(JSON.stringify({ message: "event request recipients failed", reason: error instanceof Error ? error.name : "error" }));
    return;
  }
  const subject = `[bastropctygop.com] New event request: ${row.title}`;
  const message = [
    "A new event request is waiting for review.",
    "",
    `Title: ${row.title}`,
    `When: ${row.event_date}${row.event_end_date ? ` through ${row.event_end_date}` : ""} · ${row.event_time}`,
    `Where: ${row.location}${row.address ? `, ${row.address}` : ""}`,
    `From: ${row.submitter_name} <${row.submitter_email}>`,
    row.possible_spam ? "Possible spam: the hidden field was filled." : "",
    "",
    String(row.description || ""),
    "",
    `Review it: ${REQUESTS_URL}`,
  ].join("\n");
  for (const person of recipients) {
    try {
      const result = await sendTransactionalEmail(env, { to: String(person.email), subject, message });
      await logNotification(db, {
        kind: "event_request",
        dedupeKey: result.sent ? `event-request:${row.id}:${person.id}` : `event-request:${row.id}:${person.id}:failed:${new Date().toISOString()}`,
        email: String(person.email),
        personId: null,
        subject,
        body: message,
        status: result.sent ? "sent" : "failed",
        detail: result.sent ? "" : result.reason || "",
      });
    } catch (error) {
      console.error(JSON.stringify({ message: "event request mail failed", reason: error instanceof Error ? error.name : "error" }));
    }
  }
}

/**
 * Mail failure does not fail the visitor's submission.
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {D1Database} db
 * @param {{ kind: string, dedupeKey: string, subject: string, message: string }} notice
 */
async function notifyIntake(env, db, notice) {
  try {
    const result = await sendIntakeEmail(env, db, {
      to: PARTY_INBOX,
      subject: notice.subject,
      message: notice.message,
    });
    if (result.reason === "disabled") return;
    await logNotification(db, {
      kind: notice.kind,
      dedupeKey: result.sent ? notice.dedupeKey : `${notice.dedupeKey}:failed:${new Date().toISOString()}`,
      email: PARTY_INBOX,
      subject: notice.subject,
      body: notice.message,
      status: result.sent ? "sent" : "failed",
      detail: result.sent ? "" : result.reason || "",
    });
  } catch (error) {
    console.error(JSON.stringify({ message: "intake mail failed", reason: error instanceof Error ? error.name : "error" }));
  }
}

/**
 * @param {Request} request
 * @param {string} message
 * @param {number} status
 * @param {Record<string, string>} [fields]
 * @param {Record<string, string>} [headers]
 */
function fail(request, message, status, fields = {}, headers = {}) {
  const accept = request.headers.get("accept") || "";
  if (accept.includes("application/json")) {
    return jsonResponse({ ok: false, error: message, fields }, status, headers);
  }
  const list = Object.values(fields).filter(Boolean).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const body = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Please check the form</title></head>
<body style="font-family:Georgia,serif;color:#1A1A1A;max-width:36rem;margin:2rem auto;padding:0 1rem">
<h1 style="color:#0D3B66">Please check the form</h1>
<p>${escapeHtml(message)}</p>
${list ? `<ul>${list}</ul>` : ""}
<p><a href="javascript:history.back()">Go back and correct the form</a>. What you typed should still be there.</p>
</body></html>`;
  return htmlResponse(body, status, headers);
}

/**
 * @param {string} value
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
