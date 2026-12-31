import assert from "node:assert/strict";
import test from "node:test";
import { compactClock, isYearMonth, printTimeRange } from "./calendar-print.js";

test("print times use compact am/pm letters", () => {
  assert.equal(compactClock("2027-01-16T10:00"), "10a");
  assert.equal(compactClock("2027-01-16T14:00"), "2p");
  assert.equal(compactClock("2027-01-16T10:30"), "10:30a");
  assert.equal(printTimeRange("2027-01-16T10:00", "2027-01-16T14:00"), "10a-2p");
  assert.equal(printTimeRange("2027-01-16T18:00", ""), "6p");
});

test("month query must be YYYY-MM", () => {
  assert.equal(isYearMonth("2027-01"), true);
  assert.equal(isYearMonth("2027-13"), false);
  assert.equal(isYearMonth("January"), false);
});
