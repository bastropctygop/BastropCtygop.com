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

export function eventsInYear(events: EventEntry[], year: number): EventEntry[] {
  return events
    .filter((event) => eventStart(event).getUTCFullYear() === year)
    .sort(byDateAsc);
}
