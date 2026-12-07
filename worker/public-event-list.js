/**
 * Shared ordering for the public events pages.
 * An event leaves Upcoming when its end time has passed, or its start time
 * when it has no end. The clock is America/Chicago, compared on each request.
 * Upcoming events are soonest first. Past events are most recent first.
 * Listing-only records stay in the past list.
 */
import { parseClockRange } from "./intake-fields.js";

/**
 * @param {any[]} events
 * @param {string} now YYYY-MM-DDTHH:MM in America/Chicago
 * @param {string} [year]
 */
export function partitionEvents(events, now, year) {
  const scoped = year
    ? events.filter((event) => String(event.date || "").startsWith(`${year}-`))
    : events;
  const upcoming = scoped
    .filter((event) => !event.listingOnly && !hasEnded(event, now))
    .sort(bySoonest);
  const past = scoped
    .filter((event) => event.listingOnly || hasEnded(event, now))
    .sort(byNewest);
  return { upcoming, past };
}

/**
 * @param {any} event
 * @param {string} now
 */
export function hasEnded(event, now) {
  return eventCutoff(event) <= String(now).slice(0, 16);
}

/**
 * @param {any[]} events
 */
export function eventYears(events) {
  const years = new Set();
  for (const event of events) {
    const year = String(event.date || "").slice(0, 4);
    if (/^\d{4}$/.test(year)) years.add(year);
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

/**
 * Current Chicago wall time, YYYY-MM-DDTHH:MM.
 * @param {Date} [now]
 */
export function chicagoStamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

/**
 * @param {any} event
 */
function eventCutoff(event) {
  const end = stamp(event.endsAt);
  if (end) return end;
  const start = stamp(event.startsAt) || parsed(event).startsAt;
  return start || "0000-00-00T00:00";
}

/**
 * @param {any} event
 */
function sortKey(event) {
  return stamp(event.startsAt) || parsed(event).startsAt || String(event.date || "");
}

/**
 * @param {any} event
 */
function parsed(event) {
  const date = String(event.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { startsAt: "", endsAt: "" };
  const clocks = parseClockRange(String(event.time || ""));
  if (!clocks.start) return { startsAt: `${date}T23:59`, endsAt: "" };
  const startsAt = `${date}T${clocks.start}`;
  const endsAt = clocks.end && clocks.end > clocks.start ? `${date}T${clocks.end}` : "";
  return { startsAt, endsAt };
}

/**
 * @param {unknown} value
 */
function stamp(value) {
  const text = String(value || "");
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) ? text.slice(0, 16) : "";
}

/**
 * @param {any} a
 * @param {any} b
 */
function bySoonest(a, b) {
  return sortKey(a).localeCompare(sortKey(b)) || String(a.title || "").localeCompare(String(b.title || ""));
}

/**
 * @param {any} a
 * @param {any} b
 */
function byNewest(a, b) {
  return sortKey(b).localeCompare(sortKey(a)) || String(b.title || "").localeCompare(String(a.title || ""));
}
