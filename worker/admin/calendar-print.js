/**
 * Print helpers for the staff monthly calendar.
 */

/**
 * @param {string} local
 */
export function compactClock(local) {
  if (!local || local.length < 16) return "";
  const [hh, mm] = local.slice(11, 16).split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return "";
  const suffix = hh >= 12 ? "p" : "a";
  const hour = hh % 12 || 12;
  return mm ? `${hour}:${String(mm).padStart(2, "0")}${suffix}` : `${hour}${suffix}`;
}

/**
 * @param {string} startsAt
 * @param {string} [endsAt]
 */
export function printTimeRange(startsAt, endsAt) {
  const start = compactClock(startsAt);
  const end = compactClock(endsAt || "");
  if (start && end) return `${start}-${end}`;
  return start;
}

/**
 * @param {string} value
 */
export function isYearMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ""));
}
