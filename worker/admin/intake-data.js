/**
 * Event requests and volunteer sign-ups. Writes are paired with a revision.
 * Struck rows stay in the database.
 */
import { createAvailability, getEvent, restoreEvent, strikeEvent, updateEvent } from "./data.js";
import { revisionStatement } from "./revisions.js";
import { rowsFromPresets } from "./availability.js";
import { calendarTimes, hoursLabel } from "../intake-fields.js";

const REQUEST_KEYS = [
  "id", "status", "submitter_name", "submitter_email", "submitter_phone", "organization",
  "title", "category", "event_date", "event_end_date", "event_time", "location", "address",
  "description", "registration_url", "notes", "ip_hash", "event_id", "decline_reason",
  "possible_spam", "struck", "struck_at", "struck_by", "created_at", "updated_at", "updated_by",
];

const SIGNUP_KEYS = [
  "id", "person_id", "status", "name", "email", "phone", "precinct", "interests", "hours",
  "comments", "ip_hash", "possible_spam", "struck", "struck_at", "struck_by", "created_at", "updated_at", "updated_by",
];

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT = 10;

/**
 * @param {Record<string, unknown> | null | undefined} row
 * @param {string[]} keys
 */
function pick(row, keys) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const key of keys) out[key] = row?.[key] ?? null;
  return out;
}

/**
 * @param {{ name: string, userId?: string | null }} actor
 */
function stamp(actor) {
  return { now: new Date().toISOString(), by: actor.name };
}

/**
 * @param {D1Database} db
 * @param {string} sql
 * @param {unknown[]} [binds]
 */
function all(db, sql, binds = []) {
  const statement = binds.length ? db.prepare(sql).bind(...binds) : db.prepare(sql);
  return statement.all().then((result) => result.results || []);
}

/**
 * @param {D1Database} db
 * @param {string} sql
 * @param {unknown[]} [binds]
 */
function first(db, sql, binds = []) {
  const statement = binds.length ? db.prepare(sql).bind(...binds) : db.prepare(sql);
  return statement.first();
}

/**
 * @param {D1Database} db
 * @param {string} formName
 * @param {string} ipHash
 */
export async function formRateLimited(db, formName, ipHash) {
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const row = await first(
    db,
    "SELECT COUNT(*) AS n FROM form_attempts WHERE form_name = ? AND ip_hash = ? AND created_at > ?",
    [formName, ipHash, since],
  );
  return Number(row?.n || 0) >= RATE_LIMIT;
}

/**
 * @param {D1Database} db
 * @param {string} formName
 * @param {string} ipHash
 */
export async function recordFormAttempt(db, formName, ipHash) {
  await db
    .prepare("INSERT INTO form_attempts (ip_hash, form_name, created_at) VALUES (?, ?, ?)")
    .bind(ipHash, formName, new Date().toISOString())
    .run();
}

/**
 * @param {D1Database} db
 */
export async function countPendingEventRequests(db) {
  const row = await first(
    db,
    "SELECT COUNT(*) AS n FROM event_requests WHERE status = 'pending' AND struck = 0",
  );
  return Number(row?.n || 0);
}

export function listEventRequests(db) {
  return all(db, "SELECT * FROM event_requests ORDER BY created_at DESC");
}

export function getEventRequest(db, id) {
  return first(db, "SELECT * FROM event_requests WHERE id = ?", [id]);
}

/**
 * @param {D1Database} db
 * @param {Record<string, string> & { possible_spam?: number }} input
 * @param {string} ipHash
 */
export async function createEventRequest(db, input, ipHash) {
  const actor = { name: "Website", userId: null };
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      status: "pending",
      submitter_name: input.submitter_name,
      submitter_email: input.submitter_email,
      submitter_phone: input.submitter_phone,
      organization: input.organization,
      title: input.title,
      category: input.category,
      event_date: input.event_date,
      event_end_date: input.event_end_date,
      event_time: input.event_time,
      location: input.location,
      address: input.address,
      description: input.description,
      registration_url: input.registration_url,
      notes: input.notes,
      ip_hash: ipHash,
      event_id: null,
      decline_reason: "",
      possible_spam: input.possible_spam ? 1 : 0,
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      updated_by: by,
    },
    REQUEST_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO event_requests (
        id, status, submitter_name, submitter_email, submitter_phone, organization,
        title, category, event_date, event_end_date, event_time, location, address,
        description, registration_url, notes, ip_hash, event_id, decline_reason, possible_spam,
        struck, struck_at, struck_by, created_at, updated_at, updated_by
      ) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', ?, 0, NULL, NULL, ?, ?, ?)`,
    ).bind(
      row.id, row.submitter_name, row.submitter_email, row.submitter_phone, row.organization,
      row.title, row.category, row.event_date, row.event_end_date, row.event_time, row.location,
      row.address, row.description, row.registration_url, row.notes, row.ip_hash, row.possible_spam,
      row.created_at, row.updated_at, row.updated_by,
    ),
    revisionStatement(db, { entityType: "event_requests", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ]);
  return row;
}

/**
 * @param {Record<string, unknown>} request
 */
function eventDescription(request) {
  const lines = [String(request.description || "")];
  lines.push("", `Category: ${request.category}`, `Submitted time: ${request.event_time}`, `Address: ${request.address}`);
  if (request.registration_url) lines.push(`Registration: ${request.registration_url}`);
  if (request.notes) lines.push(`Additional notes: ${request.notes}`);
  lines.push(
    `Submitted by: ${request.submitter_name} <${request.submitter_email}>${request.submitter_phone ? `, ${request.submitter_phone}` : ""}${request.organization ? `, ${request.organization}` : ""}`,
  );
  return lines.join("\n");
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 */
/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {Record<string, string>} input
 */
export async function updateEventRequest(db, actor, id, input) {
  const current = await getEventRequest(db, id);
  if (!current) return null;
  const before = pick(current, REQUEST_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      submitter_name: input.submitter_name,
      submitter_email: input.submitter_email,
      submitter_phone: input.submitter_phone,
      organization: input.organization,
      title: input.title,
      category: input.category,
      event_date: input.event_date,
      event_end_date: input.event_end_date,
      event_time: input.event_time,
      location: input.location,
      address: input.address,
      description: input.description,
      registration_url: input.registration_url,
      notes: input.notes,
      updated_at: now,
      updated_by: by,
    },
    REQUEST_KEYS,
  );
  await db.batch([
    db.prepare(
      `UPDATE event_requests SET
        submitter_name = ?, submitter_email = ?, submitter_phone = ?, organization = ?,
        title = ?, category = ?, event_date = ?, event_end_date = ?, event_time = ?,
        location = ?, address = ?, description = ?, registration_url = ?, notes = ?,
        updated_at = ?, updated_by = ?
       WHERE id = ?`,
    ).bind(
      after.submitter_name, after.submitter_email, after.submitter_phone, after.organization,
      after.title, after.category, after.event_date, after.event_end_date, after.event_time,
      after.location, after.address, after.description, after.registration_url, after.notes,
      after.updated_at, after.updated_by, id,
    ),
    revisionStatement(db, { entityType: "event_requests", entityId: id, action: "update", actor, before, after }),
  ]);
  if (current.event_id) {
    const event = await getEvent(db, String(current.event_id));
    if (event) {
      const times = calendarTimes({
        event_date: String(after.event_date),
        event_end_date: String(after.event_end_date || ""),
        event_time: String(after.event_time || ""),
      });
      await updateEvent(db, actor, String(event.id), {
        kind: after.category === "Monthly Meeting" ? "meeting" : "event",
        title: after.title,
        description: eventDescription(after),
        location: after.location,
        starts_at: times.startsAt,
        ends_at: times.endsAt,
        owner_id: event.owner_id,
      });
    }
  }
  return after;
}

export async function approveEventRequest(db, actor, id) {
  const current = await getEventRequest(db, id);
  if (!current || current.struck || current.status !== "pending") return null;
  const before = pick(current, REQUEST_KEYS);
  const { now, by } = stamp(actor);
  const times = calendarTimes({
    event_date: String(current.event_date),
    event_end_date: String(current.event_end_date || ""),
    event_time: String(current.event_time || ""),
  });
  const eventId = crypto.randomUUID();
  const event = {
    id: eventId,
    kind: current.category === "Monthly Meeting" ? "meeting" : "event",
    title: current.title,
    description: eventDescription(current),
    location: current.location,
    starts_at: times.startsAt,
    ends_at: times.endsAt,
    owner_id: null,
    minutes: "",
    struck: 0,
    struck_at: null,
    struck_by: null,
    created_at: now,
    updated_at: now,
    created_by: by,
    updated_by: by,
  };
  const after = pick(
    { ...before, status: "approved", event_id: eventId, updated_at: now, updated_by: by },
    REQUEST_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO events (
        id, kind, title, description, location, starts_at, ends_at, owner_id, minutes,
        struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '', 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(
      event.id, event.kind, event.title, event.description, event.location, event.starts_at, event.ends_at,
      event.created_at, event.updated_at, event.created_by, event.updated_by,
    ),
    revisionStatement(db, { entityType: "events", entityId: eventId, action: "create", actor, before: null, after: event }),
    db.prepare(
      "UPDATE event_requests SET status = 'approved', event_id = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(eventId, now, by, id),
    revisionStatement(db, { entityType: "event_requests", entityId: id, action: "update", actor, before, after }),
  ]);
  return { request: after, event };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {string} reason
 */
export async function declineEventRequest(db, actor, id, reason) {
  const current = await getEventRequest(db, id);
  if (!current || current.struck || current.status !== "pending") return null;
  const before = pick(current, REQUEST_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    { ...before, status: "declined", decline_reason: reason, updated_at: now, updated_by: by },
    REQUEST_KEYS,
  );
  await db.batch([
    db.prepare(
      "UPDATE event_requests SET status = 'declined', decline_reason = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(reason, now, by, id),
    revisionStatement(db, { entityType: "event_requests", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {number} struck
 */
async function setRequestStruck(db, actor, id, struck) {
  const current = await getEventRequest(db, id);
  if (!current) return null;
  if (Number(current.struck) === struck) return pick(current, REQUEST_KEYS);
  const before = pick(current, REQUEST_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      struck,
      struck_at: struck ? now : null,
      struck_by: struck ? by : null,
      updated_at: now,
      updated_by: by,
    },
    REQUEST_KEYS,
  );
  await db.batch([
    db.prepare(
      "UPDATE event_requests SET struck = ?, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(after.struck, after.struck_at, after.struck_by, after.updated_at, after.updated_by, id),
    revisionStatement(db, {
      entityType: "event_requests",
      entityId: id,
      action: struck ? "strike" : "restore",
      actor,
      before,
      after,
    }),
  ]);
  if (current.event_id) {
    const event = await getEvent(db, String(current.event_id));
    if (event && Number(event.struck) !== struck) {
      if (struck) await strikeEvent(db, actor, String(event.id));
      else await restoreEvent(db, actor, String(event.id));
    }
  }
  return after;
}

export function strikeEventRequest(db, actor, id) {
  return setRequestStruck(db, actor, id, 1);
}

export function restoreEventRequest(db, actor, id) {
  return setRequestStruck(db, actor, id, 0);
}

export function listNewVolunteerSignups(db) {
  return all(
    db,
    "SELECT * FROM volunteer_signups WHERE status = 'new' AND struck = 0 ORDER BY created_at DESC",
  );
}

export function getVolunteerSignupForPerson(db, personId) {
  return first(db, "SELECT * FROM volunteer_signups WHERE person_id = ? ORDER BY created_at DESC", [personId]);
}

/**
 * @param {D1Database} db
 * @param {Record<string, string> & { interests: string[], availability?: string[], possible_spam?: number }} input
 * @param {string} ipHash
 */
export async function createVolunteerSignup(db, input, ipHash) {
  const actor = { name: "Website", userId: null };
  const { now, by } = stamp(actor);
  const personId = crypto.randomUUID();
  const signupId = crypto.randomUUID();
  const interests = input.interests.join(", ");
  const hours = hoursLabel(input.hours);
  const notes = [
    "Signed up on the website.",
    interests ? `Interests: ${interests}` : "",
    hours ? `Availability: ${hours}` : "",
    input.comments ? `Comments: ${input.comments}` : "",
    input.possible_spam ? "Possible spam: the hidden field was filled." : "",
  ].filter(Boolean).join("\n");
  const person = {
    id: personId,
    name: input.name,
    email: input.email,
    phone: input.phone,
    precinct: input.precinct,
    role: "volunteer",
    trained: 0,
    notes,
    struck: 0,
    struck_at: null,
    struck_by: null,
    created_at: now,
    updated_at: now,
    created_by: by,
    updated_by: by,
  };
  const signup = pick(
    {
      id: signupId,
      person_id: personId,
      status: "new",
      name: input.name,
      email: input.email,
      phone: input.phone,
      precinct: input.precinct,
      interests,
      hours,
      comments: input.comments,
      ip_hash: ipHash,
      possible_spam: input.possible_spam ? 1 : 0,
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      updated_by: by,
    },
    SIGNUP_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO people (
        id, name, email, phone, precinct, role, trained, notes,
        struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, 'volunteer', 0, ?, 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(person.id, person.name, person.email, person.phone, person.precinct, person.notes, now, now, by, by),
    revisionStatement(db, { entityType: "people", entityId: personId, action: "create", actor, before: null, after: person }),
    db.prepare(
      `INSERT INTO volunteer_signups (
        id, person_id, status, name, email, phone, precinct, interests, hours, comments, ip_hash, possible_spam,
        struck, struck_at, struck_by, created_at, updated_at, updated_by
      ) VALUES (?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?)`,
    ).bind(
      signup.id, personId, signup.name, signup.email, signup.phone, signup.precinct, signup.interests,
      signup.hours, signup.comments, signup.ip_hash, signup.possible_spam, now, now, by,
    ),
    revisionStatement(db, { entityType: "volunteer_signups", entityId: signupId, action: "create", actor, before: null, after: signup }),
  ]);
  for (const row of rowsFromPresets(input.availability || [])) {
    await createAvailability(db, actor, { person_id: personId, weekday: row.weekday, start_time: row.start_time, end_time: row.end_time });
  }
  return { person, signup };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} personId
 */
export async function markVolunteerContacted(db, actor, personId) {
  const current = await getVolunteerSignupForPerson(db, personId);
  if (!current || current.struck || current.status !== "new") return null;
  const before = pick(current, SIGNUP_KEYS);
  const { now, by } = stamp(actor);
  const after = pick({ ...before, status: "contacted", updated_at: now, updated_by: by }, SIGNUP_KEYS);
  await db.batch([
    db.prepare("UPDATE volunteer_signups SET status = 'contacted', updated_at = ?, updated_by = ? WHERE id = ?").bind(now, by, current.id),
    revisionStatement(db, { entityType: "volunteer_signups", entityId: String(current.id), action: "update", actor, before, after }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {number} struck
 */
async function setSignupStruck(db, actor, id, struck) {
  const current = await first(db, "SELECT * FROM volunteer_signups WHERE id = ?", [id]);
  if (!current) return null;
  if (Number(current.struck) === struck) return pick(current, SIGNUP_KEYS);
  const before = pick(current, SIGNUP_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      struck,
      struck_at: struck ? now : null,
      struck_by: struck ? by : null,
      updated_at: now,
      updated_by: by,
    },
    SIGNUP_KEYS,
  );
  await db.batch([
    db.prepare(
      "UPDATE volunteer_signups SET struck = ?, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(after.struck, after.struck_at, after.struck_by, after.updated_at, after.updated_by, id),
    revisionStatement(db, {
      entityType: "volunteer_signups",
      entityId: id,
      action: struck ? "strike" : "restore",
      actor,
      before,
      after,
    }),
  ]);
  return after;
}

export function strikeVolunteerSignup(db, actor, id) {
  return setSignupStruck(db, actor, id, 1);
}

export function restoreVolunteerSignup(db, actor, id) {
  return setSignupStruck(db, actor, id, 0);
}
