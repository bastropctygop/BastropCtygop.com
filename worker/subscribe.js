/**
 * GET/POST /api/subscribe
 *
 * Newsletter sign-up with precinct lookup. Dry-run when MAILCHIMP_API_KEY is
 * missing or SIGNUP_DRY_RUN is true, so a preview never writes to Mailchimp.
 */
import { clientIp, originAllowed } from "./admin/auth.js";
import { md5Hex } from "./md5.js";
import { lookupPrecinct } from "./precinct-lookup.js";

const LIST_ID = "9dd031ab2b";
const DATACENTER = "us17";
const MAX_BODY_BYTES = 20_000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 8;
const MAILCHIMP_TIMEOUT_MS = 12_000;

/** @type {Map<string, { count: number, reset: number }>} */
const rateBuckets = new Map();

/**
 * @param {Record<string, string | undefined>} env
 */
export function signupDryRun(env) {
  if (truthy(env.SIGNUP_DRY_RUN)) return true;
  return !nonEmpty(env.MAILCHIMP_API_KEY);
}

/**
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 */
export async function handleSubscribe(request, env) {
  const url = new URL(request.url);
  const preview = signupDryRun(env);

  if (request.method === "GET") {
    return json({ available: true, preview });
  }

  if (request.method !== "POST") {
    return json({ ok: false, error: "Method not allowed" }, 405, { Allow: "GET, POST" });
  }

  if (!originAllowed(request, url)) {
    return json({ ok: false, error: "That request was blocked." }, 403);
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: "That form is too long." }, 413);
  }

  const ip = clientIp(request);
  if (rateLimited(ip)) {
    return json({ ok: false, error: "Too many sign-ups from this network. Please wait a few minutes and try again." }, 429);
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

  const outcome = await resolveOutcome(fields);
  const payload = mailchimpPayload(fields, outcome);
  const tags = ["Website signup", outcome.tag, ...(possibleSpam ? ["Possible spam"] : [])];

  if (!preview) {
    try {
      await upsertMailchimp(env.MAILCHIMP_API_KEY || "", fields.email, payload, tags);
    } catch (error) {
      console.error(JSON.stringify({ message: "mailchimp signup failed", reason: error instanceof Error ? error.name : "error" }));
      return json({ ok: false, error: "We could not complete that sign-up. Please try again." }, 502);
    }
  }

  return json({
    ok: true,
    preview,
    firstName: fields.firstName,
    outcome: outcome.kind,
    precinct: outcome.precinct,
    chair: outcome.chair,
    vacant: outcome.vacant,
    message: thankYouMessage(fields.firstName, outcome),
    ...(preview
      ? {
          wouldSend: {
            listId: LIST_ID,
            datacenter: DATACENTER,
            memberHash: md5Hex(fields.email.toLowerCase()),
            payload,
            tags,
          },
        }
      : {}),
  });
}

/**
 * @param {ReturnType<typeof emptyFields>} fields
 */
async function resolveOutcome(fields) {
  if (fields.outOfCounty) {
    return {
      kind: "out_of_county",
      tag: "Out of county",
      precinct: null,
      chair: null,
      vacant: false,
    };
  }

  const lookup = await lookupPrecinct(fields);
  if (lookup.precinct) {
    return {
      kind: "matched",
      tag: `Precinct ${lookup.precinct}`,
      precinct: lookup.precinct,
      chair: lookup.chair,
      vacant: lookup.vacant,
    };
  }

  return {
    kind: "precinct_needed",
    tag: "Precinct needed",
    precinct: null,
    chair: null,
    vacant: false,
  };
}

/**
 * @param {string} firstName
 * @param {{ kind: string, precinct: string | null, chair: string | null, vacant: boolean }} outcome
 */
function thankYouMessage(firstName, outcome) {
  if (outcome.kind === "out_of_county") {
    return `Thanks, ${firstName}! You're signed up. We've noted that you don't live in Bastrop County.`;
  }
  if (outcome.kind === "precinct_needed") {
    return `Thanks, ${firstName}! You're signed up. We'll confirm your precinct.`;
  }
  if (outcome.vacant) {
    return `Thanks, ${firstName}! You're in Precinct ${outcome.precinct}. That precinct chair seat is currently vacant.`;
  }
  return `Thanks, ${firstName}! You're in Precinct ${outcome.precinct}, and your precinct chair is ${outcome.chair}.`;
}

/**
 * @param {ReturnType<typeof emptyFields>} fields
 * @param {{ precinct: string | null }} outcome
 */
function mailchimpPayload(fields, outcome) {
  /** @type {Record<string, unknown>} */
  const mergeFields = {
    FNAME: fields.firstName,
    LNAME: fields.lastName,
    ADDRESS: {
      addr1: fields.street,
      addr2: fields.addr2,
      city: fields.city,
      state: fields.state,
      zip: fields.zip,
      country: "US",
    },
  };
  if (fields.phone) mergeFields.PHONE = fields.phone;
  if (outcome.precinct) mergeFields.MMERGE7 = outcome.precinct;

  return {
    email_address: fields.email,
    status_if_new: "subscribed",
    merge_fields: mergeFields,
  };
}

/**
 * @param {string} apiKey
 * @param {string} email
 * @param {ReturnType<typeof mailchimpPayload>} payload
 * @param {string[]} tags
 */
async function upsertMailchimp(apiKey, email, payload, tags) {
  const hash = md5Hex(email.toLowerCase());
  const memberUrl = `https://${DATACENTER}.api.mailchimp.com/3.0/lists/${LIST_ID}/members/${hash}`;
  const existing = await mailchimpGet(apiKey, memberUrl);
  const mergeFields = preserveExistingMergeFields(payload.merge_fields, existing?.merge_fields);
  const body = {
    email_address: payload.email_address,
    status_if_new: payload.status_if_new,
    merge_fields: mergeFields,
  };

  const put = await fetch(memberUrl, {
    method: "PUT",
    headers: mailchimpHeaders(apiKey),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MAILCHIMP_TIMEOUT_MS),
  });
  if (!put.ok) {
    throw new Error(`mailchimp_put_${put.status}`);
  }

  const tagResponse = await fetch(`${memberUrl}/tags`, {
    method: "POST",
    headers: mailchimpHeaders(apiKey),
    body: JSON.stringify({
      tags: tags.map((name) => ({ name, status: "active" })),
    }),
    signal: AbortSignal.timeout(MAILCHIMP_TIMEOUT_MS),
  });
  if (!tagResponse.ok) {
    throw new Error(`mailchimp_tags_${tagResponse.status}`);
  }
}

/**
 * Keep an existing non-empty value when the new value is blank.
 * @param {Record<string, unknown>} incoming
 * @param {Record<string, unknown> | undefined} existing
 */
function preserveExistingMergeFields(incoming, existing) {
  /** @type {Record<string, unknown>} */
  const merged = { ...incoming };
  if (!existing) return merged;

  for (const [key, current] of Object.entries(existing)) {
    if (key === "ADDRESS") {
      if (!addressFilled(merged.ADDRESS) && addressFilled(current)) {
        merged.ADDRESS = current;
      }
      continue;
    }
    if (!filled(merged[key]) && filled(current)) {
      merged[key] = current;
    }
  }
  return merged;
}

/**
 * @param {string} apiKey
 * @param {string} url
 */
async function mailchimpGet(apiKey, url) {
  const response = await fetch(url, {
    headers: mailchimpHeaders(apiKey),
    signal: AbortSignal.timeout(MAILCHIMP_TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`mailchimp_get_${response.status}`);
  return response.json();
}

/**
 * @param {string} apiKey
 */
function mailchimpHeaders(apiKey) {
  return {
    Authorization: `Basic ${btoa(`anystring:${apiKey}`)}`,
    "Content-Type": "application/json",
  };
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
      if (typeof value === "string" || typeof value === "boolean") raw[key] = String(value);
    }
  } else {
    const form = await request.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") raw[key] = value;
    }
  }

  const fields = emptyFields();
  fields.firstName = singleLine(raw.firstName || raw.FNAME || "", 80);
  fields.lastName = singleLine(raw.lastName || raw.LNAME || "", 80);
  fields.email = singleLine(raw.email || raw.EMAIL || "", 254).toLowerCase();
  fields.phone = singleLine(raw.phone || raw.PHONE || "", 40);
  fields.street = singleLine(raw.street || raw.addr1 || "", 120);
  fields.addr2 = singleLine(raw.addr2 || "", 120);
  fields.city = singleLine(raw.city || "", 80);
  fields.state = singleLine(raw.state || "TX", 2).toUpperCase() || "TX";
  fields.zip = singleLine(raw.zip || "", 10);
  fields.outOfCounty = truthy(raw.outOfCounty || raw.out_of_county);
  fields.company_url = (raw.company_url || "").trim();
  fields.bcrp_extra = (raw.bcrp_extra || "").trim();
  fields.hp_field_x = (raw.hp_field_x || "").trim();
  return fields;
}

function emptyFields() {
  return {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    street: "",
    addr2: "",
    city: "",
    state: "TX",
    zip: "",
    outOfCounty: false,
    company_url: "",
    bcrp_extra: "",
    hp_field_x: "",
  };
}

/**
 * @param {ReturnType<typeof emptyFields>} fields
 */
function validateFields(fields) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!fields.firstName) errors.firstName = "Enter your first name.";
  if (!fields.lastName) errors.lastName = "Enter your last name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) errors.email = "Enter a valid email address.";
  if (!fields.street) errors.street = "Enter your street address.";
  if (!fields.city) errors.city = "Enter your city.";
  if (!/^[A-Z]{2}$/.test(fields.state)) errors.state = "Enter a two-letter state.";
  if (!/^\d{5}(?:-\d{4})?$/.test(fields.zip)) errors.zip = "Enter a 5-digit ZIP code.";
  if (fields.phone && !/^[0-9+().\-\s]{7,40}$/.test(fields.phone)) {
    errors.phone = "Enter a valid phone number, or leave it blank.";
  }
  return errors;
}

/**
 * @param {string} ip
 */
function rateLimited(ip) {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now >= bucket.reset) {
    rateBuckets.set(ip, { count: 1, reset: now + RATE_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
}

/**
 * @param {string} value
 * @param {number} max
 */
function singleLine(value, max) {
  return value.replace(/[\u0000\r\n]/g, " ").trim().slice(0, max);
}

/**
 * @param {unknown} value
 */
function filled(value) {
  if (value == null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "object") return addressFilled(value);
  return true;
}

/**
 * @param {unknown} value
 */
function addressFilled(value) {
  if (!value || typeof value !== "object") return false;
  const address = /** @type {Record<string, unknown>} */ (value);
  return filled(address.addr1) && filled(address.city) && filled(address.zip);
}

/**
 * @param {unknown} value
 */
function nonEmpty(value) {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * @param {unknown} value
 */
function truthy(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  return text === "true" || text === "1" || text === "yes" || text === "on";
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
