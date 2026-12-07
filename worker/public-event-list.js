/**
 * Shared ordering for the public events pages.
 * Upcoming events are soonest first. Past events are most recent first.
 * Listing-only records stay in the past list.
 */

/**
 * @param {any[]} events
 * @param {string} today YYYY-MM-DD in America/Chicago
 * @param {string} [year]
 */
export function partitionEvents(events, today, year) {
  const scoped = year
    ? events.filter((event) => String(event.date || "").startsWith(`${year}-`))
    : events;
  const upcoming = scoped
    .filter((event) => !event.listingOnly && String(event.date) >= today)
    .sort(bySoonest);
  const past = scoped
    .filter((event) => event.listingOnly || String(event.date) < today)
    .sort(byNewest);
  return { upcoming, past };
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
 * @param {any} a
 * @param {any} b
 */
function bySoonest(a, b) {
  return String(a.date).localeCompare(String(b.date)) || String(a.time || "").localeCompare(String(b.time || ""));
}

/**
 * @param {any} a
 * @param {any} b
 */
function byNewest(a, b) {
  return String(b.date).localeCompare(String(a.date)) || String(b.time || "").localeCompare(String(a.time || ""));
}
