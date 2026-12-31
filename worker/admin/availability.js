/**
 * Weekly availability matching for office shifts.
 */

export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const AVAILABILITY_PRESETS = [
  { id: "weekday_mornings", label: "Weekday mornings", rows: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "08:00", end_time: "12:00" })) },
  { id: "weekday_afternoons", label: "Weekday afternoons", rows: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "12:00", end_time: "19:00" })) },
  { id: "weekday_evenings", label: "Weekday evenings", rows: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "17:00", end_time: "21:00" })) },
  { id: "saturday_morning", label: "Saturday morning", rows: [{ weekday: 6, start_time: "08:00", end_time: "14:00" }] },
  { id: "saturday_afternoon", label: "Saturday afternoon", rows: [{ weekday: 6, start_time: "12:00", end_time: "18:00" }] },
];

export const AVAILABILITY_FILTERS = [
  ["", "Any availability"],
  ["2:afternoon", "Available Tue afternoon"],
  ["2:morning", "Available Tue morning"],
  ["2:evening", "Available Tue evening"],
  ["6:morning", "Available Sat morning"],
  ["6:afternoon", "Available Sat afternoon"],
  ["1:afternoon", "Available Mon afternoon"],
  ["3:afternoon", "Available Wed afternoon"],
  ["4:afternoon", "Available Thu afternoon"],
  ["5:afternoon", "Available Fri afternoon"],
];

const WINDOWS = {
  morning: ["08:00", "12:00"],
  afternoon: ["12:00", "19:00"],
  evening: ["17:00", "21:00"],
};

/**
 * @param {string} day YYYY-MM-DD
 */
export function weekdayOf(day) {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/**
 * Availability fully covers the shift when one window on that weekday
 * starts at or before the shift and ends at or after it.
 * @param {Array<{ weekday: number, start_time: string, end_time: string, struck?: number }>} rows
 * @param {string} startsAt
 * @param {string} endsAt
 */
export function availabilityCoversShift(rows, startsAt, endsAt) {
  const weekday = weekdayOf(String(startsAt).slice(0, 10));
  const start = String(startsAt).slice(11, 16);
  const end = String(endsAt || "").slice(11, 16);
  if (!start || !end) return false;
  return (rows || []).some((row) => !row.struck && Number(row.weekday) === weekday && row.start_time <= start && row.end_time >= end);
}

/**
 * @param {Array<{ weekday: number, start_time: string, end_time: string, struck?: number }>} rows
 */
export function availabilitySummary(rows) {
  const live = (rows || []).filter((row) => !row.struck);
  if (!live.length) return "—";
  return live
    .slice()
    .sort((left, right) => Number(left.weekday) - Number(right.weekday) || String(left.start_time).localeCompare(String(right.start_time)))
    .map((row) => `${WEEKDAY_LABELS[Number(row.weekday)]} ${compactTime(row.start_time)}–${compactTime(row.end_time)}`)
    .join(", ");
}

/**
 * @param {string} value
 */
function compactTime(value) {
  const [hh, mm] = String(value || "").split(":").map(Number);
  if (!Number.isFinite(hh)) return value;
  const suffix = hh >= 12 ? "PM" : "AM";
  const hour = hh % 12 || 12;
  return mm ? `${hour}:${String(mm).padStart(2, "0")} ${suffix}` : `${hour} ${suffix}`;
}

/**
 * @param {Array<{ weekday: number, start_time: string, end_time: string, struck?: number }>} rows
 * @param {string} filter weekday:window
 */
export function matchesAvailabilityFilter(rows, filter) {
  if (!filter) return true;
  const [weekdayText, windowName] = String(filter).split(":");
  const window = WINDOWS[windowName];
  const weekday = Number(weekdayText);
  if (!window || !Number.isInteger(weekday)) return true;
  return (rows || []).some(
    (row) => !row.struck && Number(row.weekday) === weekday && row.start_time < window[1] && window[0] < row.end_time,
  );
}

/**
 * @param {string[]} presetIds
 */
export function rowsFromPresets(presetIds) {
  /** @type {Array<{ weekday: number, start_time: string, end_time: string }>} */
  const rows = [];
  for (const id of presetIds || []) {
    const preset = AVAILABILITY_PRESETS.find((item) => item.id === id);
    if (!preset) continue;
    for (const row of preset.rows) {
      if (!rows.some((item) => item.weekday === row.weekday && item.start_time === row.start_time && item.end_time === row.end_time)) {
        rows.push(row);
      }
    }
  }
  return rows;
}

/**
 * A person matches an open shift when availability covers it, they are not
 * already signed up, and they have no office-shift signup that calendar month.
 * @param {{
 *   availability: Array<{ weekday: number, start_time: string, end_time: string, struck?: number }>,
 *   signedUpEventIds: Set<string>,
 *   monthShiftMonths: Set<string>,
 *   noShiftEmails?: number,
 *   email?: string,
 *   struck?: number,
 * }} person
 * @param {{ id: string, starts_at: string, ends_at: string, filled: number, needed: number, struck?: number }} shift
 */
export function personMatchesOpenShift(person, shift) {
  if (!person || person.struck || person.noShiftEmails || !person.email) return false;
  if (!shift || shift.struck || Number(shift.filled) >= Number(shift.needed)) return false;
  if (person.signedUpEventIds?.has(shift.id)) return false;
  if (person.monthShiftMonths?.has(String(shift.starts_at).slice(0, 7))) return false;
  return availabilityCoversShift(person.availability, shift.starts_at, shift.ends_at);
}

/**
 * @param {number} recentEmailCount
 */
export function underOpenShiftEmailCap(recentEmailCount) {
  return Number(recentEmailCount) < 2;
}

/**
 * Office shifts later this month, from today on, that still have an open spot.
 * @param {Array<{ id: string, kind: string, starts_at: string, struck?: number }>} events
 * @param {Array<{ event_id: string, filled: number, needed: number, struck?: number }>} slots
 * @param {string} today
 */
export function openOfficeShiftsLaterThisMonth(events, slots, today) {
  const month = String(today).slice(0, 7);
  return (events || []).filter((event) => {
    if (event.struck || event.kind !== "shift") return false;
    const day = String(event.starts_at).slice(0, 10);
    if (day < today || !day.startsWith(month)) return false;
    return (slots || []).some((slot) => !slot.struck && slot.event_id === event.id && Number(slot.filled) < Number(slot.needed));
  });
}
