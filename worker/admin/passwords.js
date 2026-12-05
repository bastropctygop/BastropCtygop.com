/**
 * PBKDF2-SHA256 passwords for named staff accounts.
 * The hash, salt, and iteration count are stored on the user row.
 * The password itself is never stored or written into history.
 */
import { hashesEqual } from "./auth.js";

export const PASSWORD_ITERATIONS = 100_000;
const PASSWORD_BITS = 256;
const SALT_BYTES = 16;

const DUMMY_SALT = new Uint8Array(SALT_BYTES);

/**
 * @param {string} password
 */
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derivePassword(password, salt, PASSWORD_ITERATIONS);
  return {
    hash,
    salt: encodeBytes(salt),
    iterations: PASSWORD_ITERATIONS,
  };
}

/**
 * @param {string} password
 * @param {{ password_hash?: string | null, password_salt?: string | null, password_iterations?: number | null }} record
 */
export async function verifyPassword(password, record) {
  const iterations = Number(record?.password_iterations);
  const salt = decodeBytes(record?.password_salt);
  const stored = typeof record?.password_hash === "string" ? record.password_hash : "";
  if (!stored || !salt || !Number.isInteger(iterations) || iterations < PASSWORD_ITERATIONS) {
    await derivePassword(password, DUMMY_SALT, PASSWORD_ITERATIONS);
    return false;
  }
  const actual = await derivePassword(password, salt, iterations);
  return hashesEqual(actual, stored);
}

/**
 * @param {string} password
 * @param {Uint8Array} salt
 * @param {number} iterations
 */
async function derivePassword(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    key,
    PASSWORD_BITS,
  );
  return encodeBytes(new Uint8Array(bits));
}

/**
 * @param {Uint8Array} bytes
 */
function encodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * @param {string | null | undefined} value
 */
function decodeBytes(value) {
  if (!value || typeof value !== "string") return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/");
    const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
    const binary = atob(padded + pad);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
