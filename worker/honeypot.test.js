import assert from "node:assert/strict";
import test from "node:test";
import { handleContact } from "./contact.js";
import { memoryD1 } from "./d1-memory.js";
import { handleIntake } from "./intake.js";
import { resetSchemaCache } from "./admin/schema.js";
import { handleSubscribe } from "./subscribe.js";

const ORIGIN = "https://www.bastropctygop.com";
const TURNSTILE_SECRET = "live-secret-for-tests";

/**
 * @param {string} path
 * @param {Record<string, string>} fields
 * @param {string} ip
 */
function formRequest(path, fields, ip) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      Accept: "application/json",
      "CF-Connecting-IP": ip,
    },
    body,
  });
}

function eventFields(extra = {}) {
  return {
    "Submitter Name": "Pat Example",
    "Submitter Email": "pat@example.com",
    "Event Title": "TEST honeypot event",
    "Event Category": "Community",
    "Event Date": "2027-01-15",
    "Event Time": "6:00 PM",
    "Event Location": "Community Hall",
    "Event Address": "100 Main St",
    "Event Description": "A test event request.",
    "cf-turnstile-response": "pass-token",
    ...extra,
  };
}

function volunteerFields(extra = {}) {
  return {
    name: "Pat Volunteer",
    email: "volunteer@example.com",
    phone: "5125550100",
    hours: "under_5",
    "cf-turnstile-response": "pass-token",
    ...extra,
  };
}

function mockNetwork({ turnstileOk }) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? String(init.body) : "" });
    if (url.includes("challenges.cloudflare.com/turnstile")) {
      return Response.json(
        turnstileOk
          ? { success: true, action: "contact", hostname: "www.bastropctygop.com" }
          : { success: false },
      );
    }
    if (url.includes("script.google.com") || url.includes("mailchimp.com")) {
      return Response.json({ ok: true });
    }
    return original(input, init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

test("event honeypot filled still saves and is flagged", async () => {
  resetSchemaCache();
  const db = memoryD1();
  const network = mockNetwork({ turnstileOk: true });
  try {
    const response = await handleIntake(
      formRequest("/api/event-request", eventFields({ hp_field_x: "autofilled" }), "203.0.113.10"),
      { DB: db, TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      "/api/event-request",
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    const row = await db.prepare("SELECT title, possible_spam FROM event_requests").first();
    assert.equal(row.title, "TEST honeypot event");
    assert.equal(row.possible_spam, 1);
  } finally {
    network.restore();
  }
});

test("event Turnstile failure is rejected and not saved", async () => {
  resetSchemaCache();
  const db = memoryD1();
  const network = mockNetwork({ turnstileOk: false });
  try {
    const response = await handleIntake(
      formRequest("/api/event-request", eventFields({ hp_field_x: "bot" }), "203.0.113.11"),
      { DB: db, TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      "/api/event-request",
    );
    assert.equal(response.status, 403);
    const row = await db.prepare("SELECT COUNT(*) AS n FROM event_requests").first();
    assert.equal(row.n, 0);
  } finally {
    network.restore();
  }
});

test("normal event submission saves without a spam flag", async () => {
  resetSchemaCache();
  const db = memoryD1();
  const network = mockNetwork({ turnstileOk: true });
  try {
    const response = await handleIntake(
      formRequest("/api/event-request", eventFields(), "203.0.113.12"),
      { DB: db, TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      "/api/event-request",
    );
    assert.equal(response.status, 200);
    const row = await db.prepare("SELECT possible_spam FROM event_requests").first();
    assert.equal(row.possible_spam, 0);
  } finally {
    network.restore();
  }
});

test("event insert failure returns 500 and does not report success", async () => {
  resetSchemaCache();
  const db = memoryD1();
  const network = mockNetwork({ turnstileOk: true });
  try {
    await handleIntake(
      formRequest("/api/event-request", eventFields({ "Event Title": "warmup" }), "203.0.113.13"),
      { DB: db, TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      "/api/event-request",
    );
    db.exec("DROP TABLE event_requests");
    const response = await handleIntake(
      formRequest("/api/event-request", eventFields({ "Event Title": "should fail" }), "203.0.113.14"),
      { DB: db, TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      "/api/event-request",
    );
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.ok, false);
  } finally {
    network.restore();
  }
});

test("volunteer honeypot filled still saves and is flagged", async () => {
  resetSchemaCache();
  const db = memoryD1();
  const network = mockNetwork({ turnstileOk: true });
  try {
    const response = await handleIntake(
      formRequest("/api/volunteer-signup", volunteerFields({ hp_field_x: "autofilled" }), "203.0.113.20"),
      { DB: db, TURNSTILE_SECRET_KEY: TURNSTILE_SECRET },
      "/api/volunteer-signup",
    );
    assert.equal(response.status, 200);
    const signup = await db.prepare("SELECT possible_spam, person_id FROM volunteer_signups").first();
    assert.equal(signup.possible_spam, 1);
    const person = await db.prepare("SELECT notes FROM people WHERE id = ?").bind(signup.person_id).first();
    assert.match(String(person.notes), /Possible spam/);
  } finally {
    network.restore();
  }
});

test("contact honeypot filled still sends and is flagged", async () => {
  const network = mockNetwork({ turnstileOk: true });
  try {
    const response = await handleContact(
      formRequest("/api/contact", {
        to: "party",
        name: "Pat Example",
        email: "pat@example.com",
        subject: "Hello",
        message: "Testing the contact form.",
        hp_field_x: "autofilled",
        "cf-turnstile-response": "pass-token",
      }, "203.0.113.30"),
      {
        TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
        APPS_SCRIPT_URL: "https://script.google.com/macros/s/test/exec",
        APPS_SCRIPT_TOKEN: "token",
      },
    );
    assert.equal(response.status, 200);
    const relay = network.calls.find((call) => call.url.includes("script.google.com"));
    assert.ok(relay);
    const payload = JSON.parse(relay.body);
    assert.match(payload.subject, /Possible spam/);
    assert.match(payload.message, /Possible spam/);
  } finally {
    network.restore();
  }
});

test("contact Turnstile failure is rejected", async () => {
  const network = mockNetwork({ turnstileOk: false });
  try {
    const response = await handleContact(
      formRequest("/api/contact", {
        to: "party",
        name: "Pat Example",
        email: "pat@example.com",
        subject: "Hello",
        message: "Testing the contact form.",
        hp_field_x: "autofilled",
        "cf-turnstile-response": "fail-token",
      }, "203.0.113.31"),
      {
        TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
        APPS_SCRIPT_URL: "https://script.google.com/macros/s/test/exec",
        APPS_SCRIPT_TOKEN: "token",
      },
    );
    assert.equal(response.status, 403);
    assert.equal(network.calls.some((call) => call.url.includes("script.google.com")), false);
  } finally {
    network.restore();
  }
});

test("newsletter honeypot filled still subscribes and tags Possible spam", async () => {
  const response = await handleSubscribe(
    formRequest("/api/subscribe", {
      firstName: "Pat",
      lastName: "Example",
      email: "pat-news@example.com",
      street: "100 Main St",
      city: "Bastrop",
      state: "TX",
      zip: "78602",
      outOfCounty: "on",
      hp_field_x: "autofilled",
    }, "203.0.113.40"),
    { SIGNUP_DRY_RUN: "true" },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.ok(body.wouldSend.tags.includes("Possible spam"));
});

test("normal newsletter signup does not add the Possible spam tag", async () => {
  const response = await handleSubscribe(
    formRequest("/api/subscribe", {
      firstName: "Pat",
      lastName: "Example",
      email: "pat-news-ok@example.com",
      street: "100 Main St",
      city: "Bastrop",
      state: "TX",
      zip: "78602",
      outOfCounty: "on",
    }, "203.0.113.41"),
    { SIGNUP_DRY_RUN: "true" },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.wouldSend.tags.includes("Possible spam"), false);
});
