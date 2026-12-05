/**
 * Calendar dates are Chicago wall-clock strings: YYYY-MM-DDTHH:MM.
 * Audit timestamps are UTC ISO strings.
 */

/**
 * @param {Date} [date]
 */
export function chicagoParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  /** @type {Record<string, string>} */
  const map = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let hour = map.hour || "00";
  if (hour === "24") hour = "00";
  hour = hour.padStart(2, "0");
  const minute = (map.minute || "00").padStart(2, "0");
  const day = `${map.year}-${map.month}-${map.day}`;
  return { day, hour: Number(hour), minute: Number(minute), local: `${day}T${hour}:${minute}` };
}

/**
 * @param {string} day
 * @param {number} count
 */
export function addDays(day, count) {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + count));
  return next.toISOString().slice(0, 10);
}

/**
 * @param {string} day
 * @param {number} count
 */
export function addMonths(day, count) {
  const [year, month] = day.slice(0, 10).split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1 + count, 1));
  return next.toISOString().slice(0, 10);
}

/**
 * @param {string} day YYYY-MM-DD
 */
export function dayOfMonth(day) {
  return Number(day.slice(8, 10));
}

/**
 * @param {string} day
 */
export function isLastDay(day) {
  return addDays(day, 1).slice(0, 7) !== day.slice(0, 7);
}

/**
 * @param {string} ym YYYY-MM
 */
export function previousMonth(ym) {
  const [year, month] = ym.split("-").map(Number);
  if (month === 1) return `${year - 1}-12`;
  return `${year}-${String(month - 1).padStart(2, "0")}`;
}

/**
 * Current month plus the next two, as Chicago calendar dates.
 * @param {string} today YYYY-MM-DD
 */
export function quarterWindow(today) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const endDay = addMonths(monthStart, 3);
  return {
    today,
    monthStart,
    endDay,
    startLocal: `${monthStart}T00:00`,
    endLocal: `${endDay}T00:00`,
    listStart: `${today}T00:00`,
    months: [0, 1, 2].map((offset) => addMonths(monthStart, offset).slice(0, 7)),
  };
}

/**
 * @param {string} ym
 */
export function monthGrid(ym) {
  const [year, month] = ym.split("-").map(Number);
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  /** @type {(string | null)[]} */
  const cells = [];
  for (let i = 0; i < firstDow; i += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) {
    cells.push(`${ym}-${String(day).padStart(2, "0")}`);
  }
  return cells;
}

/**
 * @param {string} local
 */
export function formatTime(local) {
  if (!local || local.length < 16) return "";
  const [hh, mm] = local.slice(11, 16).split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return "";
  const suffix = hh >= 12 ? "PM" : "AM";
  const hour = hh % 12 || 12;
  return `${hour}:${String(mm).padStart(2, "0")} ${suffix}`;
}

/**
 * @param {string} day
 */
export function formatDay(day) {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  if (!year || !month || !date) return day;
  const noon = new Date(Date.UTC(year, month - 1, date, 12));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(noon);
}

/**
 * @param {string} ym
 */
export function formatMonth(ym) {
  const [year, month] = ym.split("-").map(Number);
  if (!year || !month) return ym;
  const noon = new Date(Date.UTC(year, month - 1, 1, 12));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(noon);
}

/**
 * @param {string} local
 */
export function formatWhen(local) {
  if (!local) return "";
  const day = formatDay(local.slice(0, 10));
  const time = formatTime(local);
  return time ? `${day}, ${time} Central` : day;
}

/**
 * @param {string} start
 * @param {string} [end]
 */
export function formatRange(start, end) {
  if (!start) return "";
  if (!end) return formatWhen(start);
  if (start.slice(0, 10) === end.slice(0, 10)) {
    return `${formatDay(start.slice(0, 10))}, ${formatTime(start)}–${formatTime(end)} Central`;
  }
  return `${formatWhen(start)} to ${formatWhen(end)}`;
}

/**
 * @param {string} iso
 */
export function formatStamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso || "");
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} Central`;
}

/**
 * Hours between two Chicago wall-clock strings. Both are read as the same zone.
 * @param {string} start
 * @param {string} end
 */
export function durationHours(start, end) {
  if (!start || !end || end <= start) return null;
  const startMs = Date.parse(start.length === 16 ? `${start}:00Z` : `${start}Z`);
  const endMs = Date.parse(end.length === 16 ? `${end}:00Z` : `${end}Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
  return roundHours((endMs - startMs) / 36e5);
}

/**
 * @param {number} value
 */
export function roundHours(value) {
  return Math.round(value * 100) / 100;
}

/**
 * @param {string} value
 */
export function isDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, date] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, date));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === date;
}

/**
 * @param {string} value
 */
export function isLocalDateTime(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  if (!isDay(value.slice(0, 10))) return false;
  const hour = Number(value.slice(11, 13));
  const minute = Number(value.slice(14, 16));
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

/**
 * @param {string} value
 */
export function isMonth(value) {
  return /^\d{4}-\d{2}$/.test(value) && isDay(`${value}-01`);
}
