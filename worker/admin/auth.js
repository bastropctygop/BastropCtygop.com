/**
 * Shared-password session. The password is compared in constant time and is never logged.
 * A later per-chair login can use users.login_kind = 'individual' and users.password_hash.
 */
import { singleLine } from "./http.js";
import { primaryRole, sortRoles } from "./roles.js";

const SESSION_SECONDS = 12 * 60 * 60;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const FAILURE_LIMIT = 10;
export const SHARED_USER_ID = "shared-admin";

/**
 * @param {string | undefined} value
 */
function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function missingAdminSecrets(env) {
  const missing = [];
  if (!nonEmpty(env.ADMIN_PASSWORD)) missing.push("ADMIN_PASSWORD");
  if (!nonEmpty(env.ADMIN_SESSION_SECRET)) missing.push("ADMIN_SESSION_SECRET");
  return missing;
}

/**
 * Secure on HTTPS. Local http (localhost and 127.0.0.1) omits Secure so the browser will store the cookie.
 * @param {URL} url
 */
export function cookieSecure(url) {
  if (url.protocol === "https:") return true;
  const host = url.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
  return true;
}

/**
 * Same-origin form posts are allowed. Browsers send `Origin: null` for a
 * same-origin POST when the page asked not to leak a referrer, so that value
 * is not treated as a foreign site. Cross-site requests are still rejected.
 * @param {Request} request
 * @param {URL} url
 */
export function originAllowed(request, url) {
  const site = (request.headers.get("Sec-Fetch-Site") || "").trim().toLowerCase();
  if (site === "cross-site") return false;

  const origin = request.headers.get("Origin");
  const opaque = origin == null || origin.trim() === "" || origin.trim().toLowerCase() === "null";
  if (!opaque) return origin === url.origin;
  if (site === "same-origin") return true;

  const referer = request.headers.get("Referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === url.origin;
  } catch {
    return false;
  }
}

/**
 * @param {Request} request
 */
export function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  ).slice(0, 64);
}

/**
 * Hash both sides first so a length mismatch cannot skip the constant-time compare.
 * @param {string} left
 * @param {string} right
 */
export async function hashesEqual(left, right) {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  return crypto.subtle.timingSafeEqual(leftHash, rightHash);
}

/**
 * @param {string} provided
 * @param {string} expected
 */
export async function passwordsMatch(provided, expected) {
  return hashesEqual(String(provided ?? "").trim(), expected);
}

/**
 * @param {string} secret
 * @param {string} data
 */
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return base64urlEncode(signature);
}

/**
 * @param {ArrayBuffer | Uint8Array} bytes
 */
function base64urlEncode(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * @param {string} value
 */
function base64urlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * @param {string} value
 * @param {{ secure: boolean, maxAge: number }} options
 */
function cookieHeader(value, options) {
  const parts = [
    `bcrp_admin=${value}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${options.maxAge}`,
  ];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

/**
 * @param {string} secret
 * @param {{ userId: string, name: string }} session
 * @param {boolean} secure
 */
export async function sessionCookie(secret, session, secure) {
  const payload = base64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        u: session.userId,
        n: session.name,
        exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
      }),
    ),
  );
  const signature = await hmac(secret, payload);
  return cookieHeader(`${payload}.${signature}`, { secure, maxAge: SESSION_SECONDS });
}

/**
 * @param {boolean} secure
 */
export function clearSessionCookie(secure) {
  return cookieHeader("", { secure, maxAge: 0 });
}

/**
 * @param {Request} request
 * @param {string} name
 */
export function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return rest.join("=");
  }
  return "";
}

/**
 * @param {Request} request
 * @param {{ ADMIN_SESSION_SECRET?: string }} env
 * @param {D1Database} db
 */
export async function readSession(request, env, db) {
  const secret = env.ADMIN_SESSION_SECRET || "";
  if (!nonEmpty(secret)) return null;
  const raw = readCookie(request, "bcrp_admin");
  const parts = raw.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = await hmac(secret, parts[0]);
  if (!(await hashesEqual(parts[1], expected))) return null;
  /** @type {{ u?: string, n?: string, exp?: number }} */
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0])));
  } catch {
    return null;
  }
  if (!data || typeof data.u !== "string" || typeof data.n !== "string" || typeof data.exp !== "number") {
    return null;
  }
  if (!/^[a-z0-9-]{1,64}$/.test(data.u)) return null;
  const now = Date.now();
  if (data.exp * 1000 < now) return null;
  if (data.exp * 1000 - now > SESSION_SECONDS * 1000 + 60_000) return null;
  const user = await db
    .prepare("SELECT id, display_name, role_id, person_id, active, login_kind FROM users WHERE id = ? AND active = 1")
    .bind(data.u)
    .first();
  if (!user) return null;
  const assigned = await db.prepare("SELECT role_id FROM user_roles WHERE user_id = ?").bind(user.id).all();
  let roleIds = sortRoles((assigned.results || []).map((row) => String(row.role_id || "")));
  if (!roleIds.length && user.role_id) roleIds = [String(user.role_id)];
  const namedAccount = user.login_kind !== "shared";
  const name = namedAccount
    ? singleLine(user.display_name, 80) || "Admin"
    : singleLine(data.n, 80) || "Admin";
  return {
    userId: String(user.id),
    name,
    roleId: primaryRole(roleIds) || String(user.role_id || ""),
    roleIds,
    personId: user.person_id ? String(user.person_id) : null,
  };
}

/**
 * @param {D1Database} db
 * @param {string} ip
 */
export async function loginLimited(db, ip) {
  const since = new Date(Date.now() - FAILURE_WINDOW_MS).toISOString();
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND succeeded = 0 AND created_at > ?",
    )
    .bind(ip, since)
    .first();
  return Number(row?.n || 0) >= FAILURE_LIMIT;
}

/**
 * @param {D1Database} db
 * @param {string} ip
 */
export async function recordLoginFailure(db, ip) {
  await db
    .prepare("INSERT INTO login_attempts (ip, succeeded, created_at) VALUES (?, 0, ?)")
    .bind(ip, new Date().toISOString())
    .run();
}

/**
 * @param {string} secret
 * @param {string} inviteId
 */
export async function signRsvpToken(secret, inviteId) {
  const payload = base64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        iid: inviteId,
        exp: Math.floor(Date.now() / 1000) + 120 * 24 * 60 * 60,
      }),
    ),
  );
  const signature = await hmac(secret, payload);
  return `${payload}.${signature}`;
}

/**
 * @param {string} secret
 * @param {string} token
 */
export async function readRsvpToken(secret, token) {
  if (!nonEmpty(secret) || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = await hmac(secret, parts[0]);
  if (!(await hashesEqual(parts[1], expected))) return null;
  /** @type {{ iid?: string, exp?: number }} */
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0])));
  } catch {
    return null;
  }
  if (!data || typeof data.iid !== "string" || typeof data.exp !== "number") return null;
  if (!/^[0-9a-f-]{36}$/i.test(data.iid)) return null;
  if (data.exp * 1000 < Date.now()) return null;
  return { inviteId: data.iid };
}

/**
 * @param {string} secret
 * @param {Record<string, string>} payload
 */
export async function signShiftToken(secret, payload) {
  const body = base64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        ...payload,
        exp: Math.floor(Date.now() / 1000) + 14 * 24 * 60 * 60,
      }),
    ),
  );
  const signature = await hmac(secret, body);
  return `${body}.${signature}`;
}

/**
 * @param {string} secret
 * @param {string} token
 */
export async function readShiftToken(secret, token) {
  if (!nonEmpty(secret) || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = await hmac(secret, parts[0]);
  if (!(await hashesEqual(parts[1], expected))) return null;
  /** @type {{ kind?: string, pid?: string, eid?: string, sid?: string, exp?: number }} */
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0])));
  } catch {
    return null;
  }
  if (!data || typeof data.exp !== "number" || data.exp * 1000 < Date.now()) return null;
  if (data.kind === "optout" && typeof data.pid === "string" && /^[0-9a-f-]{36}$/i.test(data.pid)) {
    return { kind: "optout", personId: data.pid };
  }
  if (
    data.kind === "shift" &&
    typeof data.pid === "string" &&
    typeof data.eid === "string" &&
    typeof data.sid === "string" &&
    /^[0-9a-f-]{36}$/i.test(data.pid) &&
    /^[0-9a-f-]{36}$/i.test(data.eid) &&
    /^[0-9a-f-]{36}$/i.test(data.sid)
  ) {
    return { kind: "shift", personId: data.pid, eventId: data.eid, slotId: data.sid };
  }
  return null;
}
