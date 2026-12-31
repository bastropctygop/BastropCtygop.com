import assert from "node:assert/strict";
import test from "node:test";
import {
  calendarTimes,
  parseClockRange,
  validateEventRequest,
  validateVolunteerSignup,
} from "./intake-fields.js";

const event = {
  submitter_name: "TEST - please ignore",
  submitter_email: "test@example.com",
  title: "TEST - please ignore",
  category: "Community",
  event_date: "2026-12-20",
  event_end_date: "",
  event_time: "6:00 PM – 8:00 PM",
  location: "Party office",
  address: "443 Highway 71 West, Bastrop, TX 78602",
  description: "A test description.",
  registration_url: "",
  turnstile: "token",
};

test("event validation accepts a complete request", () => {
  assert.deepEqual(validateEventRequest(event), {});
});

test("event validation rejects a bad email, date, and category", () => {
  const errors = validateEventRequest({
    ...event,
    submitter_email: "not-an-email",
    category: "Other",
    event_date: "2026-13-40",
    registration_url: "javascript:alert(1)",
  });
  assert.equal(errors.submitter_email, "Enter a valid email address.");
  assert.equal(errors.category, "Choose a category.");
  assert.equal(errors.event_date, "Enter the event date.");
  assert.ok(errors.registration_url);
});

test("clock text becomes a calendar start and end", () => {
  assert.deepEqual(parseClockRange("6:00 PM – 8:00 PM"), { start: "18:00", end: "20:00" });
  assert.deepEqual(calendarTimes(event), {
    startsAt: "2026-12-20T18:00",
    endsAt: "2026-12-20T20:00",
  });
});

test("volunteer validation keeps known interests and rejects an unknown one", () => {
  assert.deepEqual(
    validateVolunteerSignup({
      name: "TEST - please ignore",
      email: "test@example.com",
      phone: "512-409-1415",
      interests: ["Office Administration"],
      hours: "5_10",
      availability: ["weekday_afternoons"],
      turnstile: "token",
    }),
    {},
  );
  const errors = validateVolunteerSignup({
    name: "",
    email: "test@example.com",
    phone: "",
    interests: ["Not a real interest"],
    hours: "whenever",
    turnstile: "",
  });
  assert.ok(errors.name);
  assert.ok(errors.phone);
  assert.ok(errors.interests);
  assert.ok(errors.hours);
  assert.ok(errors.turnstile);
});
