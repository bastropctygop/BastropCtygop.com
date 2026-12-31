/**
 * Compact calendar labels for people signed up on a staff calendar item.
 */

/**
 * @param {Array<{ event_id: string, person_id?: string | null, user_id?: string | null, name?: string | null }>} rows
 * @returns {Map<string, string[]>}
 */
export function groupSignupNames(rows) {
  /** @type {Map<string, { key: string, name: string }[]>} */
  const grouped = new Map();
  for (const row of rows || []) {
    const name = String(row.name || "").trim();
    if (!row.event_id || !name) continue;
    if (!grouped.has(row.event_id)) grouped.set(row.event_id, []);
    const list = grouped.get(row.event_id);
    const key = String(row.person_id || row.user_id || name).toLowerCase();
    if (list.some((item) => item.key === key)) continue;
    list.push({ key, name });
  }
  /** @type {Map<string, string[]>} */
  const names = new Map();
  for (const [eventId, list] of grouped) {
    names.set(
      eventId,
      list.map((item) => item.name).sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" })),
    );
  }
  return names;
}

/**
 * @param {string[]} names
 * @param {number} [limit]
 */
export function compactNames(names, limit = 4) {
  const list = (names || []).filter(Boolean);
  if (!list.length) return { text: "", title: "" };
  const title = list.join(", ");
  if (list.length <= limit) return { text: title, title };
  return {
    text: `${list.slice(0, limit).join(", ")}, +${list.length - limit} more`,
    title,
  };
}

/**
 * @param {{ kind?: string, struck?: number }} event
 * @param {Array<{ struck?: number, needed?: number, filled?: number }>} slots
 */
export function officeOpenHint(event, slots) {
  if (!event || event.kind !== "shift" || event.struck) return "";
  const open = (slots || [])
    .filter((slot) => !slot.struck)
    .reduce((sum, slot) => sum + Math.max(0, Number(slot.needed) - Number(slot.filled)), 0);
  if (open <= 0) return "";
  return `Needs ${open}`;
}
