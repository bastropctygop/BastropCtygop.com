/**
 * Date planning for recurring office shifts. Dates are Chicago wall-clock days.
 */
import { addDays, addMonths, isDay } from "./time.js";

export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const OFFICE_LOCATION = "443 Highway 71 West, Bastrop";
export const DEFAULT_SHIFT_TITLE = "Office shift";

/**
 * @param {string} day YYYY-MM-DD
 */
export function weekdayIndex(day) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/**
 * @param {string} ym YYYY-MM
 */
export function monthBounds(ym) {
  const start = `${ym}-01`;
  const end = addDays(addMonths(start, 1), -1);
  return { start, end, ym };
}

/**
 * @param {string} today YYYY-MM-DD
 * @param {number} offset
 */
export function monthOffsetBounds(today, offset) {
  return monthBounds(addMonths(`${today.slice(0, 7)}-01`, offset).slice(0, 7));
}

/**
 * @param {string} start
 * @param {string} end
 */
export function eachDay(start, end) {
  /** @type {string[]} */
  const days = [];
  if (!isDay(start) || !isDay(end) || end < start) return days;
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

/**
 * @param {string} start
 * @param {string} end
 */
export function rangeLength(start, end) {
  return eachDay(start, end).length;
}

/**
 * Back-to-back shifts are allowed: an end time equal to the next start is not an overlap.
 * @param {string} startA
 * @param {string} endA
 * @param {string} startB
 * @param {string} endB
 */
export function timesOverlap(startA, endA, startB, endB) {
  const finishA = endA || startA;
  const finishB = endB || startB;
  return startA < finishB && startB < finishA;
}

/**
 * @param {Array<{ start: string, end: string }>} rows
 */
export function overlappingRowPair(rows) {
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      if (timesOverlap(rows[i].start, rows[i].end, rows[j].start, rows[j].end)) {
        return [rows[i], rows[j]];
      }
    }
  }
  return null;
}

/**
 * @param {string} day
 */
export function weekdayOccurrence(day) {
  return Math.ceil(Number(day.slice(8, 10)) / 7);
}

/**
 * @param {string} ym
 * @param {number} weekday
 * @param {number} occurrence
 */
export function nthWeekday(ym, weekday, occurrence) {
  const first = `${ym}-01`;
  const firstWeekday = weekdayIndex(first);
  const delta = (weekday - firstWeekday + 7) % 7;
  const day = addDays(first, delta + (occurrence - 1) * 7);
  return day.slice(0, 7) === ym ? day : "";
}

/**
 * @param {{ start: string, end: string, days: Record<number, Array<{ start: string, end: string, needed: number }>> }} input
 */
export function planRecurringShifts(input) {
  /** @type {Array<{ day: string, starts_at: string, ends_at: string, needed: number }>} */
  const planned = [];
  for (const day of eachDay(input.start, input.end)) {
    const slots = input.days[weekdayIndex(day)] || [];
    for (const spec of slots) {
      planned.push({
        day,
        starts_at: `${day}T${spec.start}`,
        ends_at: `${day}T${spec.end}`,
        needed: spec.needed,
      });
    }
  }
  return planned;
}

/**
 * Copy each source shift onto the same weekday occurrence in the target month.
 * Several shifts on the same source day are copied separately.
 * @param {Array<{ starts_at: string, ends_at: string, title?: string, location?: string, description?: string, owner_id?: string | null, needed?: number }>} source
 * @param {string} targetYm
 */
export function planCopiedShifts(source, targetYm) {
  /** @type {Array<{ day: string, starts_at: string, ends_at: string, title: string, location: string, description: string, owner_id: string | null, needed: number, skipped?: string }>} */
  const planned = [];
  for (const shift of source) {
    const day = String(shift.starts_at).slice(0, 10);
    const targetDay = nthWeekday(targetYm, weekdayIndex(day), weekdayOccurrence(day));
    if (!targetDay) {
      planned.push({
        day,
        starts_at: shift.starts_at,
        ends_at: shift.ends_at,
        title: shift.title || DEFAULT_SHIFT_TITLE,
        location: shift.location || "",
        description: shift.description || "",
        owner_id: shift.owner_id || null,
        needed: Number(shift.needed) || 1,
        skipped: "That weekday occurrence is not in the target month.",
      });
      continue;
    }
    planned.push({
      day: targetDay,
      starts_at: `${targetDay}T${String(shift.starts_at).slice(11, 16)}`,
      ends_at: `${targetDay}T${String(shift.ends_at || "").slice(11, 16)}`,
      title: shift.title || DEFAULT_SHIFT_TITLE,
      location: shift.location || "",
      description: shift.description || "",
      owner_id: shift.owner_id || null,
      needed: Number(shift.needed) || 1,
    });
  }
  return planned;
}

/**
 * Skip only the planned slot that overlaps a live office shift.
 * @param {Array<{ starts_at: string, ends_at: string, skipped?: string }>} planned
 * @param {Array<{ starts_at: string, ends_at: string, struck?: number, kind?: string }>} existing
 */
export function markExistingOverlaps(planned, existing) {
  const live = existing.filter((event) => !event.struck && (!event.kind || event.kind === "shift"));
  return planned.map((item) => {
    if (item.skipped) return { ...item, skip: true };
    const clash = live.find((event) => timesOverlap(item.starts_at, item.ends_at, event.starts_at, event.ends_at));
    return clash
      ? { ...item, skip: true, skipped: "An office shift already covers this time." }
      : { ...item, skip: false, skipped: "" };
  });
}
