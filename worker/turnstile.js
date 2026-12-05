/**
 * Server-side Turnstile siteverify.
 * The site key is public (src/config/site.ts). The secret is env.TURNSTILE_SECRET_KEY.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Production hostnames registered on the existing widget. Local dev is not included. */
export const TURNSTILE_HOSTNAMES = new Set([
  "bastropctygop.com",
  "www.bastropctygop.com",
  "bastropctygop-com.bastropctygop.workers.dev",
]);

export const TURNSTILE_ACTION = "contact";

/**
 * Cloudflare's published test secrets. The always-pass secret accepts the
 * dummy token (and, in practice, other tokens) but always reports hostname
 * "example.com" and does not return an action. That exception is allowed
 * only when the request itself is on a local dev host. A production hostname
 * still requires action "contact" and a widget hostname.
 */
const TEST_SECRET_KEYS = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);

/**
 * @param {string} hostname
 */
function isLocalDevHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/**
 * @param {string} token
 * @param {string} secret
 * @param {string} remoteIp
 * @param {string} requestHostname
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 */
export async function verifyTurnstile(token, secret, remoteIp, requestHostname) {
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: "missing-token" };
  }
  if (typeof secret !== "string" || secret.length === 0) {
    return { ok: false, reason: "missing-secret" };
  }

  let result;
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: remoteIp || "",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { ok: false, reason: "siteverify-http" };
    }
    result = await response.json();
  } catch {
    return { ok: false, reason: "siteverify-network" };
  }

  if (result?.success !== true) {
    return { ok: false, reason: "rejected" };
  }

  if (TEST_SECRET_KEYS.has(secret) && isLocalDevHost(requestHostname)) {
    if (result.hostname === "example.com") {
      return { ok: true };
    }
    return { ok: false, reason: "test-hostname" };
  }

  if (result.action !== TURNSTILE_ACTION || !TURNSTILE_HOSTNAMES.has(result.hostname)) {
    return { ok: false, reason: "action-or-hostname" };
  }

  return { ok: true };
}
