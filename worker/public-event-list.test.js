import assert from "node:assert/strict";
import test from "node:test";
import { chicagoStamp, eventYears, partitionEvents } from "./public-event-list.js";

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
  const view = partitionEvents(events, "2026-12-07T12:00", "2026");
  assert.deepEqual(view.upcoming.map((event) => event.title), ["upcoming sooner", "upcoming later"]);
  assert.deepEqual(view.past.map((event) => event.title), ["listing still ahead", "recent past", "older", "past static"]);
});

test("the all view uses the same split across years", () => {
  const view = partitionEvents(events, "2026-12-07T12:00");
  assert.deepEqual(view.upcoming.map((event) => event.title), ["upcoming sooner", "upcoming later", "next year"]);
  assert.equal(view.past[0].title, "listing still ahead");
  assert.equal(view.past.at(-1).title, "older year");
});

test("year links include every year that has an event, newest first", () => {
  assert.deepEqual(eventYears(events), ["2027", "2026", "2025"]);
});

test("an event with no end leaves Upcoming when its start time has passed", () => {
  const event = {
    title: "testing 12-6-26 8:30 PM",
    date: "2026-12-06",
    time: "8:30 PM",
    startsAt: "2026-12-06T20:30",
    endsAt: "",
    listingOnly: false,
  };
  const before = partitionEvents([event], "2026-12-06T20:29");
  const after = partitionEvents([event], "2026-12-06T20:30");
  assert.deepEqual(before.upcoming.map((item) => item.title), [event.title]);
  assert.deepEqual(after.past.map((item) => item.title), [event.title]);
  assert.equal(after.upcoming.length, 0);
});

test("an end time keeps the event upcoming until that time", () => {
  const event = {
    title: "dinner",
    date: "2026-12-06",
    startsAt: "2026-12-06T18:00",
    endsAt: "2026-12-06T21:00",
    listingOnly: false,
  };
  const during = partitionEvents([event], "2026-12-06T20:45");
  const ended = partitionEvents([event], "2026-12-06T21:00");
  assert.equal(during.upcoming.length, 1);
  assert.equal(ended.past.length, 1);
});

test("the Chicago clock is the comparison time, not the build date", () => {
  assert.equal(chicagoStamp(new Date("2026-12-07T02:35:00Z")), "2026-12-06T20:35");
});
