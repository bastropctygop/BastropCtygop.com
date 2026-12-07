import assert from "node:assert/strict";
import test from "node:test";
import { eventYears, partitionEvents } from "./public-event-list.js";

const events = [
  { title: "past static", date: "2026-01-26", time: "6:00 PM", listingOnly: true },
  { title: "older", date: "2026-06-10", time: "1:00 PM", listingOnly: false },
  { title: "recent past", date: "2026-12-06", time: "8:30 PM", listingOnly: false },
  { title: "upcoming later", date: "2026-12-20", time: "6:00 PM", listingOnly: false },
  { title: "upcoming sooner", date: "2026-12-11", time: "8:30 PM", listingOnly: false },
  { title: "listing still ahead", date: "2026-12-28", time: "1:00 PM", listingOnly: true },
  { title: "next year", date: "2027-03-01", time: "9:00 AM", listingOnly: false },
  { title: "older year", date: "2025-11-20", time: "6:30 PM", listingOnly: true },
];

test("a year view lists upcoming soonest first, then past newest first", () => {
  const view = partitionEvents(events, "2026-12-07", "2026");
  assert.deepEqual(view.upcoming.map((event) => event.title), ["upcoming sooner", "upcoming later"]);
  assert.deepEqual(view.past.map((event) => event.title), ["listing still ahead", "recent past", "older", "past static"]);
});

test("the all view uses the same split across years", () => {
  const view = partitionEvents(events, "2026-12-07");
  assert.deepEqual(view.upcoming.map((event) => event.title), ["upcoming sooner", "upcoming later", "next year"]);
  assert.equal(view.past[0].title, "listing still ahead");
  assert.equal(view.past.at(-1).title, "older year");
});

test("year links include every year that has an event, newest first", () => {
  assert.deepEqual(eventYears(events), ["2027", "2026", "2025"]);
});
