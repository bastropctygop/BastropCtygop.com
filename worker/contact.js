/**
 * POST /api/contact
 *
 * Validates the form, checks Turnstile, and forwards the message to the
 * Apps Script web app. Recipient addresses are resolved here and are not
 * returned to the browser.
 */
import contacts from "../src/data/contacts.json" with { type: "json" };
import { lookupRecipient, PARTY_INBOX } from "./contact-directory.js";
import { verifyTurnstile } from "./turnstile.js";

const MAX_BODY_BYTES = 20_000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;

const UNAVAILABLE_MESSAGE =
  "The contact form is temporarily unavailable. Please call the office at 512.409.1415.";

/** @type {Map<string, { count: number, reset: number }>} */
const rateBuckets = new Map();

/**
 * @param {unknown} env
 */
export function contactIsConfigured(env) {
  const record = /** @type {Record<string, unknown>} */ (env ?? {});
  return (
    nonEmpty(record.TURNSTILE_SECRET_KEY) &&
    nonEmpty(record.APPS_SCRIPT_URL) &&
    nonEmpty(record.APPS_SCRIPT_TOKEN) &&
    appsScriptUrlAllowed(String(record.APPS_SCRIPT_URL))
  );
}

/**
 * Mail relay only. Admin notifications do not use Turnstile.
 * @param {unknown} env
 */
export function appsScriptIsConfigured(env) {
  const record = /** @type {Record<string, unknown>} */ (env ?? {});
  return (
    nonEmpty(record.APPS_SCRIPT_URL) &&
    nonEmpty(record.APPS_SCRIPT_TOKEN) &&
    appsScriptUrlAllowed(String(record.APPS_SCRIPT_URL))
  );
}

/**
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 */
export async function handleContact(request, env) {
  const url = new URL(request.url);

  if (request.method === "GET") {
    return json({
      available: contactIsConfigured(env),
      message: contactIsConfigured(env) ? undefined : UNAVAILABLE_MESSAGE,
    });
  }

  if (request.method !== "POST") {
    return json({ ok: false, error: "Method not allowed" }, 405, { Allow: "GET, POST" });
  }

  if (!contactIsConfigured(env)) {
    console.error(JSON.stringify({ message: "contact form unavailable", reason: missingSecretNames(env) }));
    return json({ ok: false, code: "unavailable", error: UNAVAILABLE_MESSAGE }, 503);
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: "That message is too long." }, 413);
  }

  const ip = clientIp(request);
  if (rateLimited(ip)) {
    console.error(JSON.stringify({ message: "contact form rate limited" }));
    return json(
      { ok: false, error: "Too many messages. Please wait a few minutes and try again." },
      429,
    );
  }

  let fields;
  try {
    fields = await readFields(request);
  } catch {
    return json({ ok: false, error: "We could not read that form. Please try again." }, 400);
  }

  const possibleSpam = Boolean(fields.hp_field_x || fields.company_url || fields.bcrp_extra);

  const errors = validateFields(fields);
  if (Object.keys(errors).length > 0) {
    return json({ ok: false, error: "Check the form and try again.", fields: errors }, 400);
  }

  const recipient = lookupRecipient(fields.to);
  const personLabel = labelFor(fields.to);
  if (!recipient || !personLabel) {
    return json(
      { ok: false, error: "Check the form and try again.", fields: { to: "Choose a person from the list." } },
      400,
    );
  }

  const turnstile = await verifyTurnstile(
    fields["cf-turnstile-response"],
    env.TURNSTILE_SECRET_KEY || "",
    ip,
    url.hostname,
  );
  if (!turnstile.ok) {
    console.error(JSON.stringify({ message: "contact form turnstile rejected", reason: turnstile.reason }));
    return json({ ok: false, error: "Verification failed. Please try again." }, 403);
  }

  const subject = `[bastropctygop.com] ${possibleSpam ? "Possible spam: " : ""}${fields.subject}`;
  const message = [
    "A visitor sent this message through bastropctygop.com.",
    ...(possibleSpam ? ["Possible spam: the hidden field was filled."] : []),
    "",
    `For: ${personLabel}`,
    `From: ${fields.name} <${fields.email}>`,
    "",
    fields.message,
  ].join("\n");

  const bccParty = env.BCC_PARTY !== "false";
  const payload = {
    token: env.APPS_SCRIPT_TOKEN,
    to: recipient,
    replyTo: fields.email,
    subject,
    message,
    bccParty: bccParty && recipient.toLowerCase() !== PARTY_INBOX,
  };

  let upstream;
  try {
    upstream = await fetch(env.APPS_SCRIPT_URL || "", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "contact form relay failed",
        slug: fields.to,
        reason: error instanceof Error ? error.name : "fetch",
      }),
    );
    return json(
      { ok: false, error: "We could not send your message. Please try again in a few minutes." },
      502,
    );
  }

  let body = null;
  try {
    body = await upstream.json();
  } catch {
    body = null;
  }

  if (!upstream.ok || body?.ok !== true) {
    console.error(
      JSON.stringify({
        message: "contact form relay rejected",
        slug: fields.to,
        status: upstream.status,
      }),
    );
    return json(
      { ok: false, error: "We could not send your message. Please try again in a few minutes." },
      502,
    );
  }

  console.log(JSON.stringify({ message: "contact form sent", slug: fields.to }));
  return json({ ok: true });
}

/**
 * @param {string | undefined} value
 */
function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * @param {string} raw
 */
function appsScriptUrlAllowed(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * @param {Record<string, string | undefined>} env
 */
function missingSecretNames(env) {
  const missing = [];
  if (!nonEmpty(env.TURNSTILE_SECRET_KEY)) missing.push("TURNSTILE_SECRET_KEY");
  if (!nonEmpty(env.APPS_SCRIPT_URL) || !appsScriptUrlAllowed(String(env.APPS_SCRIPT_URL || ""))) {
    missing.push("APPS_SCRIPT_URL");
  }
  if (!nonEmpty(env.APPS_SCRIPT_TOKEN)) missing.push("APPS_SCRIPT_TOKEN");
  return missing;
}

/**
 * @param {Request} request
 */
function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/**
 * Best-effort limit inside one Worker isolate.
 * @param {string} ip
 */
function rateLimited(ip) {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [key, bucket] of rateBuckets) {
      if (bucket.reset <= now) rateBuckets.delete(key);
    }
  }
  const bucket = rateBuckets.get(ip);
  if (!bucket || bucket.reset <= now) {
    rateBuckets.set(ip, { count: 1, reset: now + RATE_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
}

/**
 * @param {Request} request
 */
async function readFields(request) {
  const contentType = request.headers.get("content-type") || "";
  /** @type {Record<string, string>} */
  const raw = {};

  if (contentType.includes("application/json")) {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object") throw new Error("json");
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") raw[key] = value;
    }
  } else {
    const form = await request.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") raw[key] = value;
    }
  }

  return {
    to: (raw.to || "").trim(),
    name: singleLine(raw.name || "", 100),
    email: singleLine(raw.email || "", 254),
    subject: singleLine(raw.subject || "", 150),
    message: (raw.message || "").replace(/\u0000/g, "").trim().slice(0, 5000),
    company_url: (raw.company_url || "").trim(),
    bcrp_extra: (raw.bcrp_extra || "").trim(),
    hp_field_x: (raw.hp_field_x || "").trim(),
    "cf-turnstile-response": (raw["cf-turnstile-response"] || "").trim(),
  };
}

/**
 * Public name and role. Comes from the email-free contact list, not the browser.
 * @param {string} slug
 */
function labelFor(slug) {
  const person = contacts.find((entry) => entry.slug === slug);
  if (!person) return null;
  return `${person.name} — ${person.label}`;
}

/**
 * @param {string} value
 * @param {number} max
 */
function singleLine(value, max) {
  return value.replace(/[\u0000\r\n]/g, " ").trim().slice(0, max);
}

/**
 * @param {ReturnType<typeof Object>} fields
 */
function validateFields(fields) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!/^[a-z0-9-]{1,64}$/.test(fields.to)) {
    errors.to = "Choose a person from the list.";
  }
  if (!fields.name) errors.name = "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
    errors.email = "Enter a valid email address.";
  }
  if (!fields.subject) errors.subject = "Enter a subject.";
  if (!fields.message) errors.message = "Enter a message.";
  if (!fields["cf-turnstile-response"]) {
    errors.turnstile = "Complete the verification check.";
  }
  return errors;
}

/**
 * @param {Record<string, unknown>} body
 * @param {number} [status]
 * @param {Record<string, string>} [extraHeaders]
 */
function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}
