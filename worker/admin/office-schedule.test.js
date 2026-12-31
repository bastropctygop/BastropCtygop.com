import assert from "node:assert/strict";
import test from "node:test";
import {
  markExistingOverlaps,
  monthBounds,
  monthOffsetBounds,
  nthWeekday,
  planCopiedShifts,
  planRecurringShifts,
  timesOverlap,
  weekdayIndex,
} from "./office-schedule.js";

test("next month defaults cover the first and last calendar day", () => {
  assert.deepEqual(monthOffsetBounds("2026-12-31", 1), { start: "2027-01-01", end: "2027-01-31", ym: "2027-01" });
  assert.deepEqual(monthBounds("2027-03"), { start: "2027-03-01", end: "2027-03-31", ym: "2027-03" });
});

test("March range keeps wall-clock hours across the DST change", () => {
  const planned = planRecurringShifts({
    start: "2027-03-01",
    end: "2027-03-31",
    days: {
      2: { start: "15:00", end: "19:00", needed: 1 },
      6: { start: "10:00", end: "14:00", needed: 2 },
    },
  });
  assert.equal(planned.length, 9);
  assert.equal(planned[0].starts_at, "2027-03-02T15:00");
  assert.equal(planned[0].ends_at, "2027-03-02T19:00");
  const dstTuesday = planned.find((row) => row.day === "2027-03-09");
  const dstSaturday = planned.find((row) => row.day === "2027-03-13");
  assert.equal(dstTuesday?.starts_at, "2027-03-09T15:00");
  assert.equal(dstSaturday?.ends_at, "2027-03-13T14:00");
  assert.equal(weekdayIndex("2027-03-14"), 0);
});

test("copy last month keeps the weekday occurrence and drops a missing fifth week", () => {
  assert.equal(nthWeekday("2027-02", 2, 5), "");
  const copied = planCopiedShifts(
    [
      { starts_at: "2027-01-05T15:00", ends_at: "2027-01-05T19:00", title: "Office shift", needed: 1 },
      { starts_at: "2027-01-30T10:00", ends_at: "2027-01-30T14:00", title: "Saturday AM", needed: 1 },
    ],
    "2027-02",
  );
  assert.equal(copied[0].starts_at, "2027-02-02T15:00");
  assert.equal(copied[1].skipped, "That weekday occurrence is not in the target month.");
});

test("overlapping live office shifts are skipped and removed ones are ignored", () => {
  const planned = planRecurringShifts({
    start: "2027-01-05",
    end: "2027-01-05",
    days: { 2: { start: "15:00", end: "19:00", needed: 1 } },
  });
  const marked = markExistingOverlaps(planned, [
    { kind: "shift", starts_at: "2027-01-05T16:00", ends_at: "2027-01-05T18:00", struck: 0 },
    { kind: "shift", starts_at: "2027-01-05T15:00", ends_at: "2027-01-05T19:00", struck: 1 },
  ]);
  assert.equal(marked[0].skip, true);
  assert.equal(timesOverlap("2027-01-05T15:00", "2027-01-05T19:00", "2027-01-05T19:00", "2027-01-05T21:00"), false);
});
