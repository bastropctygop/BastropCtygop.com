import assert from "node:assert/strict";
import test from "node:test";
import {
  availabilityCoversShift,
  availabilitySummary,
  matchesAvailabilityFilter,
  openOfficeShiftsLaterThisMonth,
  personMatchesOpenShift,
  rowsFromPresets,
  underOpenShiftEmailCap,
} from "./availability.js";

const tuesdayAfternoon = [{ weekday: 2, start_time: "12:00", end_time: "19:00" }];

test("availability must fully cover the shift window", () => {
  assert.equal(availabilityCoversShift(tuesdayAfternoon, "2027-01-05T15:00", "2027-01-05T19:00"), true);
  assert.equal(availabilityCoversShift(tuesdayAfternoon, "2027-01-05T15:00", "2027-01-05T20:00"), false);
  assert.equal(availabilityCoversShift([{ weekday: 2, start_time: "16:00", end_time: "19:00" }], "2027-01-05T15:00", "2027-01-05T19:00"), false);
});

test("matching skips a month that already has an office shift and a full slot", () => {
  const person = {
    email: "pat@example.com",
    availability: tuesdayAfternoon,
    signedUpEventIds: new Set(),
    monthShiftMonths: new Set(),
  };
  const shift = { id: "e1", starts_at: "2027-01-05T15:00", ends_at: "2027-01-05T19:00", filled: 0, needed: 1 };
  assert.equal(personMatchesOpenShift(person, shift), true);
  assert.equal(personMatchesOpenShift({ ...person, monthShiftMonths: new Set(["2027-01"]) }, shift), false);
  assert.equal(personMatchesOpenShift(person, { ...shift, filled: 1 }), false);
  assert.equal(personMatchesOpenShift({ ...person, noShiftEmails: 1 }, shift), false);
});

test("open-shift emails stop after two in seven days", () => {
  assert.equal(underOpenShiftEmailCap(0), true);
  assert.equal(underOpenShiftEmailCap(1), true);
  assert.equal(underOpenShiftEmailCap(2), false);
});

test("presets and filters summarize Tuesday afternoon", () => {
  const rows = rowsFromPresets(["weekday_afternoons"]);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].end_time, "19:00");
  assert.equal(matchesAvailabilityFilter(rows, "2:afternoon"), true);
  assert.equal(matchesAvailabilityFilter(rows, "6:morning"), false);
  assert.match(availabilitySummary(tuesdayAfternoon), /Tue/);
});

test("a full month gives no office-duty nudge shifts", () => {
  const events = [{ id: "e1", kind: "shift", starts_at: "2027-01-06T15:00" }];
  const full = [{ event_id: "e1", filled: 1, needed: 1 }];
  const open = [{ event_id: "e1", filled: 0, needed: 1 }];
  assert.equal(openOfficeShiftsLaterThisMonth(events, full, "2027-01-03").length, 0);
  assert.equal(openOfficeShiftsLaterThisMonth(events, open, "2027-01-03").length, 1);
  assert.equal(openOfficeShiftsLaterThisMonth(events, open, "2027-01-07").length, 0);
});
