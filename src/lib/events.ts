import type { CollectionEntry } from 'astro:content';

export type EventEntry = CollectionEntry<'events'>;

export function eventStart(event: EventEntry): Date {
  return new Date(event.data.date);
}

export function startOfToday(now = new Date()): Date {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return today;
}

/** Listing-only records stay off upcoming lists on the homepage and calendar. */
export function isUpcoming(event: EventEntry, today = startOfToday()): boolean {
  if (event.data.listing_only) return false;
  return eventStart(event) >= today;
}

export function byDateAsc(a: EventEntry, b: EventEntry): number {
  const diff = eventStart(a).getTime() - eventStart(b).getTime();
  if (diff !== 0) return diff;
  return a.data.time.localeCompare(b.data.time);
}

/** Newest date first. Same-day events keep the later time first. */
export function byDateDesc(a: EventEntry, b: EventEntry): number {
  return byDateAsc(b, a);
}

/** Year archives on /events, /events/2025, and /events/2026, newest first. */
export function eventsInYear(events: EventEntry[], year: number): EventEntry[] {
  return events
    .filter((event) => eventStart(event).getUTCFullYear() === year)
    .sort(byDateDesc);
}
