import assert from "node:assert/strict";
import test from "node:test";
import {
  markExistingOverlaps,
  monthBounds,
  monthOffsetBounds,
  nthWeekday,
  overlappingRowPair,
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
      2: [{ start: "15:00", end: "19:00", needed: 1 }],
      6: [{ start: "10:00", end: "14:00", needed: 2 }],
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

test("a weekday can plan two back-to-back shifts", () => {
  const planned = planRecurringShifts({
    start: "2027-01-02",
    end: "2027-01-02",
    days: {
      6: [
        { start: "10:00", end: "14:00", needed: 1 },
        { start: "14:00", end: "18:00", needed: 2 },
      ],
    },
  });
  assert.equal(planned.length, 2);
  assert.equal(planned[1].starts_at, "2027-01-02T14:00");
  assert.equal(overlappingRowPair(planned.map((row) => ({ start: row.starts_at.slice(11), end: row.ends_at.slice(11) }))), null);
  assert.ok(overlappingRowPair([
    { start: "10:00", end: "14:00" },
    { start: "13:00", end: "16:00" },
  ]));
});

test("copy last month keeps every shift on a day and drops a missing fifth week", () => {
  assert.equal(nthWeekday("2027-02", 2, 5), "");
  const copied = planCopiedShifts(
    [
      { starts_at: "2027-01-02T10:00", ends_at: "2027-01-02T14:00", title: "Saturday AM", needed: 1 },
      { starts_at: "2027-01-02T14:00", ends_at: "2027-01-02T18:00", title: "Saturday PM", needed: 2 },
      { starts_at: "2027-01-30T10:00", ends_at: "2027-01-30T14:00", title: "Saturday AM", needed: 1 },
    ],
    "2027-02",
  );
  assert.equal(copied[0].starts_at, "2027-02-06T10:00");
  assert.equal(copied[1].starts_at, "2027-02-06T14:00");
  assert.equal(copied[1].needed, 2);
  assert.equal(copied[2].skipped, "That weekday occurrence is not in the target month.");
});

test("skip-existing is per time slot, and back-to-back is not an overlap", () => {
  const planned = planRecurringShifts({
    start: "2027-01-02",
    end: "2027-01-02",
    days: {
      6: [
        { start: "10:00", end: "14:00", needed: 1 },
        { start: "14:00", end: "18:00", needed: 1 },
      ],
    },
  });
  const marked = markExistingOverlaps(planned, [
    { kind: "shift", starts_at: "2027-01-02T10:00", ends_at: "2027-01-02T14:00", struck: 0 },
  ]);
  assert.equal(marked[0].skip, true);
  assert.equal(marked[1].skip, false);
  assert.equal(timesOverlap("2027-01-02T10:00", "2027-01-02T14:00", "2027-01-02T14:00", "2027-01-02T18:00"), false);
});
