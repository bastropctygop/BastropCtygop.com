/**
 * @param {string} value
 */
export function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || "");
}

/**
 * @param {string} value
 * @param {number} max
 */
export function singleLine(value, max) {
  return String(value || "")
    .replace(/[\u0000\r\n]/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * @param {Request} request
 */
export async function readForm(request) {
  const length = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(length) && length > 100_000) {
    const error = new Error("too_large");
    error.code = "too_large";
    throw error;
  }
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const parsed = await request.json();
    const form = new FormData();
    if (parsed && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed)) {
        if (Array.isArray(value)) {
          for (const item of value) {
            if (typeof item === "string") form.append(key, item);
          }
        } else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
          form.set(key, String(value));
        }
      }
    }
    return form;
  }
  return request.formData();
}

/**
 * @param {FormData} form
 * @param {string} key
 * @param {number} max
 */
export function formText(form, key, max) {
  const value = form.get(key);
  if (typeof value !== "string") return "";
  return singleLine(value, max);
}

/**
 * @param {FormData} form
 * @param {string} key
 * @param {number} max
 */
export function formBlock(form, key, max) {
  const value = form.get(key);
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

/**
 * @param {FormData} form
 * @param {string} key
 */
export function formChecked(form, key) {
  const value = form.get(key);
  return value === "1" || value === "on" || value === "true";
}

/**
 * @param {FormData} form
 * @param {string} key
 */
export function formList(form, key) {
  return form
    .getAll(key)
    .filter((value) => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * @param {string} body
 * @param {number} [status]
 * @param {Record<string, string>} [extra]
 */
export function htmlResponse(body, status = 200, extra = {}) {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return new Response(body, { status, headers });
}

/**
 * @param {Record<string, unknown>} body
 * @param {number} [status]
 * @param {Record<string, string>} [extra]
 */
export function jsonResponse(body, status = 200, extra = {}) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  });
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return new Response(JSON.stringify(body), { status, headers });
}

/**
 * @param {string} location
 * @param {Record<string, string>} [extra]
 */
export function redirect(location, extra = {}) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  });
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return new Response(null, { status: 303, headers });
}
