/**
 * Database reads and writes. Updates are paired with an append-only revision.
 * Struck rows stay in the database.
 */
import { revisionStatement } from "./revisions.js";
import { primaryRole, sortRoles } from "./roles.js";
import { chicagoParts, durationHours, roundHours } from "./time.js";

const PERSON_KEYS = [
  "id", "name", "email", "phone", "precinct", "role", "trained", "notes", "no_shift_emails",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];
const AVAILABILITY_KEYS = [
  "id", "person_id", "weekday", "start_time", "end_time",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];
const EVENT_KEYS = [
  "id", "kind", "title", "description", "location", "starts_at", "ends_at", "owner_id", "minutes",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];
const SLOT_KEYS = [
  "id", "event_id", "role", "needed", "default_hours", "notes",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];
const SIGNUP_KEYS = [
  "id", "slot_id", "person_id", "status",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];
const INVITE_KEYS = [
  "id", "event_id", "person_id", "response", "responded_at",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];
const HOUR_KEYS = [
  "id", "person_id", "source_signup_id", "event_id", "hours", "worked_on", "note", "auto",
  "struck", "struck_at", "struck_by", "created_at", "updated_at", "created_by", "updated_by",
];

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
 * @param {D1Database} db
 * @param {string} sql
 * @param {unknown[]} binds
 */
async function all(db, sql, binds = []) {
  const statement = binds.length ? db.prepare(sql).bind(...binds) : db.prepare(sql);
  const result = await statement.all();
  return result.results || [];
}

/**
 * @param {D1Database} db
 * @param {string} sql
 * @param {unknown[]} binds
 */
function first(db, sql, binds = []) {
  const statement = binds.length ? db.prepare(sql).bind(...binds) : db.prepare(sql);
  return statement.first();
}

/**
 * @param {{ name: string, userId?: string | null }} actor
 */
function stamp(actor) {
  const now = new Date().toISOString();
  return { now, by: actor.name };
}

export function listPeople(db) {
  return all(
    db,
    `SELECT p.*, s.id AS signup_id, s.status AS signup_status, s.struck AS signup_struck, s.possible_spam AS signup_possible_spam,
        EXISTS(
          SELECT 1 FROM users u
          JOIN user_roles ur ON ur.user_id = u.id
          WHERE u.person_id = p.id AND ur.role_id = 'event_coordinator' AND u.active = 1
        ) AS coordinator_account,
        (
          SELECT group_concat(ur.role_id, ',')
          FROM user_roles ur
          JOIN users u ON u.id = ur.user_id
          WHERE u.person_id = p.id AND u.active = 1
        ) AS account_roles
     FROM people p
     LEFT JOIN volunteer_signups s ON s.person_id = p.id
     ORDER BY p.struck ASC,
       CASE WHEN s.status = 'new' AND IFNULL(s.struck, 0) = 0 THEN 0 ELSE 1 END,
       p.name COLLATE NOCASE ASC`,
  );
}

export function getPerson(db, id) {
  return first(db, "SELECT * FROM people WHERE id = ?", [id]);
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Record<string, unknown>} fields
 */
export async function createPerson(db, actor, fields) {
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      name: fields.name,
      email: fields.email || "",
      phone: fields.phone || "",
      precinct: fields.precinct || "",
      role: fields.role || "volunteer",
      trained: fields.trained ? 1 : 0,
      notes: fields.notes || "",
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    PERSON_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO people (
        id, name, email, phone, precinct, role, trained, notes,
        struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(
      row.id, row.name, row.email, row.phone, row.precinct, row.role, row.trained, row.notes,
      row.created_at, row.updated_at, row.created_by, row.updated_by,
    ),
    revisionStatement(db, { entityType: "people", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ]);
  return row;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {Record<string, unknown>} fields
 */
export async function updatePerson(db, actor, id, fields) {
  const current = await getPerson(db, id);
  if (!current) return null;
  const before = pick(current, PERSON_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      name: fields.name,
      email: fields.email || "",
      phone: fields.phone || "",
      precinct: fields.precinct || "",
      role: fields.role,
      trained: fields.trained ? 1 : 0,
      notes: fields.notes || "",
      updated_at: now,
      updated_by: by,
    },
    PERSON_KEYS,
  );
  await db.batch([
    db.prepare(
      `UPDATE people
       SET name = ?, email = ?, phone = ?, precinct = ?, role = ?, trained = ?, notes = ?, updated_at = ?, updated_by = ?
       WHERE id = ?`,
    ).bind(after.name, after.email, after.phone, after.precinct, after.role, after.trained, after.notes, after.updated_at, after.updated_by, id),
    revisionStatement(db, { entityType: "people", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

export function listEventAttendance(db, eventId) {
  return all(
    db,
    `SELECT s.id, s.event_id, s.user_id, s.created_at, u.display_name
     FROM event_signups s
     JOIN users u ON u.id = s.user_id
     WHERE s.event_id = ? AND s.struck = 0
     ORDER BY s.created_at ASC, u.display_name COLLATE NOCASE ASC`,
    [eventId],
  );
}

export function listMyEventSignups(db, userId) {
  return all(
    db,
    "SELECT event_id FROM event_signups WHERE user_id = ? AND struck = 0",
    [userId],
  );
}

/**
 * @param {D1Database} db
 * @param {string} eventId
 * @param {string} userId
 */
export async function signUpForEvent(db, eventId, userId) {
  const active = await first(
    db,
    "SELECT id FROM event_signups WHERE event_id = ? AND user_id = ? AND struck = 0",
    [eventId, userId],
  );
  if (active) return { ok: true, already: true };
  const struck = await first(
    db,
    "SELECT id FROM event_signups WHERE event_id = ? AND user_id = ? AND struck = 1 ORDER BY created_at DESC",
    [eventId, userId],
  );
  const now = new Date().toISOString();
  if (struck) {
    await db.prepare(
      "UPDATE event_signups SET struck = 0, struck_at = NULL, struck_by = NULL, created_at = ? WHERE id = ?",
    ).bind(now, struck.id).run();
    return { ok: true, already: false };
  }
  await db.prepare(
    "INSERT INTO event_signups (id, event_id, user_id, created_at, struck) VALUES (?, ?, ?, ?, 0)",
  ).bind(crypto.randomUUID(), eventId, userId, now).run();
  return { ok: true, already: false };
}

/**
 * @param {D1Database} db
 * @param {string} eventId
 * @param {string} userId
 * @param {string} by
 */
export async function cancelMyEventSignup(db, eventId, userId, by) {
  const now = new Date().toISOString();
  const result = await db.prepare(
    `UPDATE event_signups
     SET struck = 1, struck_at = ?, struck_by = ?
     WHERE event_id = ? AND user_id = ? AND struck = 0`,
  ).bind(now, by, eventId, userId).run();
  return Number(result.meta?.changes || 0) > 0;
}

/**
 * @param {D1Database} db
 * @param {string} signupId
 * @param {string} by
 */
export async function removeEventSignup(db, signupId, by) {
  const now = new Date().toISOString();
  const result = await db.prepare(
    "UPDATE event_signups SET struck = 1, struck_at = ?, struck_by = ? WHERE id = ? AND struck = 0",
  ).bind(now, by, signupId).run();
  return Number(result.meta?.changes || 0) > 0;
}

/**
 * Active signup names for every calendar item in a window.
 * Slot assignments and self sign-ups are loaded together so the calendar
 * does not query once per event. Removed signups and removed people are omitted.
 * @param {D1Database} db
 * @param {string} startLocal
 * @param {string} endLocal
 */
export function listSignupNamesBetween(db, startLocal, endLocal) {
  return all(
    db,
    `SELECT sl.event_id AS event_id, p.id AS person_id, NULL AS user_id, p.name AS name
     FROM signups su
     JOIN slots sl ON sl.id = su.slot_id
     JOIN events e ON e.id = sl.event_id
     JOIN people p ON p.id = su.person_id
     WHERE e.starts_at >= ? AND e.starts_at < ?
       AND su.struck = 0 AND sl.struck = 0 AND p.struck = 0
     UNION ALL
     SELECT s.event_id AS event_id, u.person_id AS person_id, u.id AS user_id,
            COALESCE(NULLIF(p.name, ''), u.display_name) AS name
     FROM event_signups s
     JOIN events e ON e.id = s.event_id
     JOIN users u ON u.id = s.user_id
     LEFT JOIN people p ON p.id = u.person_id
     WHERE e.starts_at >= ? AND e.starts_at < ?
       AND s.struck = 0
       AND u.active = 1
       AND (p.id IS NULL OR p.struck = 0)
     ORDER BY name COLLATE NOCASE ASC`,
    [startLocal, endLocal, startLocal, endLocal],
  );
}

export function listEventsBetween(db, startLocal, endLocal) {
  return all(
    db,
    `SELECT e.*, p.name AS owner_name
     FROM events e
     LEFT JOIN people p ON p.id = e.owner_id
     WHERE e.starts_at >= ? AND e.starts_at < ?
     ORDER BY e.starts_at ASC, e.title COLLATE NOCASE ASC`,
    [startLocal, endLocal],
  );
}

export function getEvent(db, id) {
  return first(
    db,
    `SELECT e.*, p.name AS owner_name
     FROM events e
     LEFT JOIN people p ON p.id = e.owner_id
     WHERE e.id = ?`,
    [id],
  );
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Record<string, unknown>} fields
 */
export async function createEvent(db, actor, fields) {
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      kind: fields.kind,
      title: fields.title,
      description: fields.description || "",
      location: fields.location || "",
      starts_at: fields.starts_at,
      ends_at: fields.ends_at || "",
      owner_id: fields.owner_id || null,
      minutes: "",
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    EVENT_KEYS,
  );
  /** @type {D1PreparedStatement[]} */
  const statements = [
    db.prepare(
      `INSERT INTO events (
        id, kind, title, description, location, starts_at, ends_at, owner_id, minutes,
        struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(
      row.id, row.kind, row.title, row.description, row.location, row.starts_at, row.ends_at, row.owner_id,
      row.created_at, row.updated_at, row.created_by, row.updated_by,
    ),
    revisionStatement(db, { entityType: "events", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ];
  let slot = null;
  if (fields.slot_role) {
    slot = slotStatements(db, actor, {
      event_id: row.id,
      role: fields.slot_role,
      needed: fields.slot_needed,
      default_hours: fields.slot_hours,
    });
    statements.push(...slot.statements);
  }
  await db.batch(statements);
  return { event: row, slot: slot?.row || null };
}

/**
 * Create several office shifts and their Office coverage spots in one transaction.
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Array<{ title: string, description?: string, location?: string, starts_at: string, ends_at: string, owner_id?: string | null, needed?: number }>} shifts
 */
export async function createOfficeShiftsBulk(db, actor, shifts) {
  /** @type {D1PreparedStatement[]} */
  const statements = [];
  const created = [];
  for (const fields of shifts) {
    const { now, by } = stamp(actor);
    const row = pick(
      {
        id: crypto.randomUUID(),
        kind: "shift",
        title: fields.title,
        description: fields.description || "",
        location: fields.location || "",
        starts_at: fields.starts_at,
        ends_at: fields.ends_at || "",
        owner_id: fields.owner_id || null,
        minutes: "",
        struck: 0,
        struck_at: null,
        struck_by: null,
        created_at: now,
        updated_at: now,
        created_by: by,
        updated_by: by,
      },
      EVENT_KEYS,
    );
    statements.push(
      db.prepare(
        `INSERT INTO events (
          id, kind, title, description, location, starts_at, ends_at, owner_id, minutes,
          struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 0, NULL, NULL, ?, ?, ?, ?)`,
      ).bind(
        row.id, row.kind, row.title, row.description, row.location, row.starts_at, row.ends_at, row.owner_id,
        row.created_at, row.updated_at, row.created_by, row.updated_by,
      ),
      revisionStatement(db, {
        entityType: "events",
        entityId: String(row.id),
        action: "create",
        actor,
        before: null,
        after: { ...row, note: "Created in bulk" },
      }),
    );
    const slot = slotStatements(db, actor, {
      event_id: row.id,
      role: "Office coverage",
      needed: fields.needed || 1,
      default_hours: null,
    });
    statements.push(...slot.statements);
    created.push(row);
  }
  if (statements.length) await db.batch(statements);
  return created;
}

/**
 * Soft-remove several office shifts in one transaction.
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string[]} ids
 */
export async function strikeOfficeShiftsBulk(db, actor, ids) {
  /** @type {D1PreparedStatement[]} */
  const statements = [];
  const { now, by } = stamp(actor);
  for (const id of ids) {
    const current = await getEvent(db, id);
    if (!current || current.kind !== "shift" || Number(current.struck) === 1) continue;
    const before = pick(current, EVENT_KEYS);
    const after = pick(
      { ...before, struck: 1, struck_at: now, struck_by: by, updated_at: now, updated_by: by },
      EVENT_KEYS,
    );
    statements.push(
      db.prepare(
        "UPDATE events SET struck = 1, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      ).bind(after.struck_at, after.struck_by, after.updated_at, after.updated_by, id),
      revisionStatement(db, {
        entityType: "events",
        entityId: id,
        action: "strike",
        actor,
        before,
        after: { ...after, note: "Removed in bulk" },
      }),
    );
  }
  if (statements.length) await db.batch(statements);
  return statements.length / 2;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {Record<string, unknown>} fields
 */
export async function updateEvent(db, actor, id, fields) {
  const current = await getEvent(db, id);
  if (!current) return null;
  const before = pick(current, EVENT_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      kind: fields.kind,
      title: fields.title,
      description: fields.description || "",
      location: fields.location || "",
      starts_at: fields.starts_at,
      ends_at: fields.ends_at || "",
      owner_id: fields.owner_id || null,
      updated_at: now,
      updated_by: by,
    },
    EVENT_KEYS,
  );
  await db.batch([
    db.prepare(
      `UPDATE events
       SET kind = ?, title = ?, description = ?, location = ?, starts_at = ?, ends_at = ?, owner_id = ?, updated_at = ?, updated_by = ?
       WHERE id = ?`,
    ).bind(after.kind, after.title, after.description, after.location, after.starts_at, after.ends_at, after.owner_id, after.updated_at, after.updated_by, id),
    revisionStatement(db, { entityType: "events", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {string} minutes
 */
export async function saveMinutes(db, actor, id, minutes) {
  const current = await getEvent(db, id);
  if (!current) return null;
  const before = pick(current, EVENT_KEYS);
  const { now, by } = stamp(actor);
  const after = pick({ ...before, minutes, updated_at: now, updated_by: by }, EVENT_KEYS);
  await db.batch([
    db.prepare("UPDATE events SET minutes = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(minutes, now, by, id),
    revisionStatement(db, { entityType: "events", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

export function listSlotsForEvent(db, eventId) {
  return all(
    db,
    `SELECT sl.*,
        (SELECT COUNT(*) FROM signups su WHERE su.slot_id = sl.id AND su.struck = 0) AS filled
     FROM slots sl
     WHERE sl.event_id = ?
     ORDER BY sl.struck ASC, sl.role COLLATE NOCASE ASC`,
    [eventId],
  );
}

export function listSlotsBetween(db, startLocal, endLocal) {
  return all(
    db,
    `SELECT sl.*,
        (SELECT COUNT(*) FROM signups su WHERE su.slot_id = sl.id AND su.struck = 0) AS filled
     FROM slots sl
     JOIN events e ON e.id = sl.event_id
     WHERE e.starts_at >= ? AND e.starts_at < ?`,
    [startLocal, endLocal],
  );
}

export function getSlot(db, id) {
  return first(db, "SELECT * FROM slots WHERE id = ?", [id]);
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Record<string, unknown>} fields
 */
export async function createSlot(db, actor, fields) {
  const { now, by } = stamp(actor);
  const hours = fields.default_hours == null || fields.default_hours === "" ? null : Number(fields.default_hours);
  const row = pick(
    {
      id: crypto.randomUUID(),
      event_id: fields.event_id,
      role: fields.role,
      needed: Number(fields.needed) || 1,
      default_hours: Number.isFinite(hours) ? hours : null,
      notes: fields.notes || "",
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    SLOT_KEYS,
  );
  await db.batch(slotInsert(db, actor, row));
  return row;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Record<string, unknown>} row
 */
function slotInsert(db, actor, row) {
  return [
    db.prepare(
      `INSERT INTO slots (
        id, event_id, role, needed, default_hours, notes,
        struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(
      row.id, row.event_id, row.role, row.needed, row.default_hours, row.notes,
      row.created_at, row.updated_at, row.created_by, row.updated_by,
    ),
    revisionStatement(db, { entityType: "slots", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ];
}

/**
 * Used by createEvent so the first slot is in the same batch.
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Record<string, unknown>} fields
 */
export function slotStatements(db, actor, fields) {
  const { now, by } = stamp(actor);
  const hours = fields.default_hours == null || fields.default_hours === "" ? null : Number(fields.default_hours);
  const row = pick(
    {
      id: crypto.randomUUID(),
      event_id: fields.event_id,
      role: fields.role,
      needed: Number(fields.needed) || 1,
      default_hours: Number.isFinite(hours) ? hours : null,
      notes: "",
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    SLOT_KEYS,
  );
  return { row, statements: slotInsert(db, actor, row) };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {Record<string, unknown>} fields
 */
export async function updateSlot(db, actor, id, fields) {
  const current = await getSlot(db, id);
  if (!current) return null;
  const before = pick(current, SLOT_KEYS);
  const { now, by } = stamp(actor);
  const hours = fields.default_hours == null || fields.default_hours === "" ? null : Number(fields.default_hours);
  const after = pick(
    {
      ...before,
      role: fields.role,
      needed: Number(fields.needed) || 1,
      default_hours: Number.isFinite(hours) ? hours : null,
      notes: fields.notes ?? before.notes,
      updated_at: now,
      updated_by: by,
    },
    SLOT_KEYS,
  );
  await db.batch([
    db.prepare(
      `UPDATE slots SET role = ?, needed = ?, default_hours = ?, notes = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
    ).bind(after.role, after.needed, after.default_hours, after.notes, after.updated_at, after.updated_by, id),
    revisionStatement(db, { entityType: "slots", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

export function listSignupsForEvent(db, eventId) {
  return all(
    db,
    `SELECT su.*, p.name AS person_name, p.email AS person_email, p.struck AS person_struck, sl.role AS slot_role
     FROM signups su
     JOIN people p ON p.id = su.person_id
     JOIN slots sl ON sl.id = su.slot_id
     WHERE sl.event_id = ?
     ORDER BY sl.role COLLATE NOCASE ASC, p.name COLLATE NOCASE ASC`,
    [eventId],
  );
}

export function getSignup(db, id) {
  return first(db, "SELECT * FROM signups WHERE id = ?", [id]);
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {{ slot_id: string, person_id: string }} fields
 */
export async function createSignup(db, actor, fields) {
  const existing = await first(
    db,
    "SELECT id FROM signups WHERE slot_id = ? AND person_id = ? AND struck = 0",
    [fields.slot_id, fields.person_id],
  );
  if (existing) return { ok: false, reason: "already" };
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      slot_id: fields.slot_id,
      person_id: fields.person_id,
      status: "signed_up",
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    SIGNUP_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO signups (
        id, slot_id, person_id, status, struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, 'signed_up', 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(row.id, row.slot_id, row.person_id, row.created_at, row.updated_at, row.created_by, row.updated_by),
    revisionStatement(db, { entityType: "signups", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ]);
  return { ok: true, row };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {string} status
 */
async function setSignupStatus(db, actor, id, status) {
  const current = await getSignup(db, id);
  if (!current || current.status === status) return current ? pick(current, SIGNUP_KEYS) : null;
  const before = pick(current, SIGNUP_KEYS);
  const { now, by } = stamp(actor);
  const after = pick({ ...before, status, updated_at: now, updated_by: by }, SIGNUP_KEYS);
  await db.batch([
    db.prepare("UPDATE signups SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(status, now, by, id),
    revisionStatement(db, { entityType: "signups", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

export function listInvites(db, eventId) {
  return all(
    db,
    `SELECT i.*, p.name AS person_name, p.email AS person_email, p.struck AS person_struck
     FROM invites i
     JOIN people p ON p.id = i.person_id
     WHERE i.event_id = ?
     ORDER BY i.struck ASC, p.name COLLATE NOCASE ASC`,
    [eventId],
  );
}

export function getInvite(db, id) {
  return first(
    db,
    `SELECT i.*, p.name AS person_name, p.email AS person_email, e.title AS event_title, e.kind AS event_kind,
            e.starts_at, e.ends_at, e.location, e.description, e.struck AS event_struck
     FROM invites i
     JOIN people p ON p.id = i.person_id
     JOIN events e ON e.id = i.event_id
     WHERE i.id = ?`,
    [id],
  );
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} eventId
 * @param {string} personId
 */
export async function createInvite(db, actor, eventId, personId) {
  const existing = await first(
    db,
    "SELECT id FROM invites WHERE event_id = ? AND person_id = ? AND struck = 0",
    [eventId, personId],
  );
  if (existing) return { ok: false, reason: "already", id: existing.id };
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      event_id: eventId,
      person_id: personId,
      response: "none",
      responded_at: null,
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    INVITE_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO invites (
        id, event_id, person_id, response, responded_at, struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, 'none', NULL, 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(row.id, row.event_id, row.person_id, row.created_at, row.updated_at, row.created_by, row.updated_by),
    revisionStatement(db, { entityType: "invites", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ]);
  return { ok: true, row };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {string} response
 */
export async function setInviteResponse(db, actor, id, response) {
  const current = await first(db, "SELECT * FROM invites WHERE id = ?", [id]);
  if (!current || current.struck) return null;
  if (!["yes", "no", "maybe", "none"].includes(response)) return null;
  const before = pick(current, INVITE_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      response,
      responded_at: response === "none" ? null : now,
      updated_at: now,
      updated_by: by,
    },
    INVITE_KEYS,
  );
  await db.batch([
    db.prepare(
      "UPDATE invites SET response = ?, responded_at = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(after.response, after.responded_at, after.updated_at, after.updated_by, id),
    revisionStatement(db, { entityType: "invites", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {string} entity
 * @param {string} id
 * @param {string[]} keys
 * @param {string} table
 */
async function setStruck(db, actor, table, keys, entity, id, struck) {
  const current = await first(db, `SELECT * FROM ${table} WHERE id = ?`, [id]);
  if (!current) return null;
  if (Number(current.struck) === struck) return pick(current, keys);
  const before = pick(current, keys);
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
    keys,
  );
  await db.batch([
    db.prepare(
      `UPDATE ${table} SET struck = ?, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
    ).bind(after.struck, after.struck_at, after.struck_by, after.updated_at, after.updated_by, id),
    revisionStatement(db, {
      entityType: entity,
      entityId: id,
      action: struck ? "strike" : "restore",
      actor,
      before,
      after,
    }),
  ]);
  return after;
}

export function strikePerson(db, actor, id) {
  return setStruck(db, actor, "people", PERSON_KEYS, "people", id, 1);
}
export function restorePerson(db, actor, id) {
  return setStruck(db, actor, "people", PERSON_KEYS, "people", id, 0);
}
export async function strikeEvent(db, actor, id) {
  const result = await setStruck(db, actor, "events", EVENT_KEYS, "events", id, 1);
  if (result) await syncLinkedRequests(db, actor, id, 1);
  return result;
}
export async function restoreEvent(db, actor, id) {
  const result = await setStruck(db, actor, "events", EVENT_KEYS, "events", id, 0);
  if (result) await syncLinkedRequests(db, actor, id, 0);
  return result;
}

/**
 * Keep the event request that published this calendar event in the same state.
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} eventId
 * @param {number} struck
 */
async function syncLinkedRequests(db, actor, eventId, struck) {
  const listed = await db.prepare("SELECT id FROM event_requests WHERE event_id = ? AND struck != ?").bind(eventId, struck).all();
  const ids = (listed.results || []).map((row) => String(row.id));
  if (!ids.length) return;
  const { now, by } = stamp(actor);
  /** @type {D1PreparedStatement[]} */
  const statements = [];
  for (const id of ids) {
    const current = await db.prepare("SELECT * FROM event_requests WHERE id = ?").bind(id).first();
    if (!current || Number(current.struck) === struck) continue;
    const after = {
      ...current,
      struck,
      struck_at: struck ? now : null,
      struck_by: struck ? by : null,
      updated_at: now,
      updated_by: by,
    };
    statements.push(
      db.prepare(
        "UPDATE event_requests SET struck = ?, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      ).bind(after.struck, after.struck_at, after.struck_by, after.updated_at, after.updated_by, id),
      revisionStatement(db, {
        entityType: "event_requests",
        entityId: id,
        action: struck ? "strike" : "restore",
        actor,
        before: current,
        after,
      }),
    );
  }
  if (statements.length) await db.batch(statements);
}
export function strikeSlot(db, actor, id) {
  return setStruck(db, actor, "slots", SLOT_KEYS, "slots", id, 1);
}
export function restoreSlot(db, actor, id) {
  return setStruck(db, actor, "slots", SLOT_KEYS, "slots", id, 0);
}
export function strikeInvite(db, actor, id) {
  return setStruck(db, actor, "invites", INVITE_KEYS, "invites", id, 1);
}
export function restoreInvite(db, actor, id) {
  return setStruck(db, actor, "invites", INVITE_KEYS, "invites", id, 0);
}
export function strikeHours(db, actor, id) {
  return setStruck(db, actor, "hours", HOUR_KEYS, "hours", id, 1);
}
export function restoreHours(db, actor, id) {
  return setStruck(db, actor, "hours", HOUR_KEYS, "hours", id, 0);
}

/**
 * Striking a signup also strikes hours that were filled in from it.
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {boolean} struck
 */
export async function setSignupStruck(db, actor, id, struck) {
  const current = await getSignup(db, id);
  if (!current) return null;
  const flag = struck ? 1 : 0;
  if (Number(current.struck) === flag) return pick(current, SIGNUP_KEYS);
  const before = pick(current, SIGNUP_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    { ...before, struck: flag, struck_at: flag ? now : null, struck_by: flag ? by : null, updated_at: now, updated_by: by },
    SIGNUP_KEYS,
  );
  /** @type {D1PreparedStatement[]} */
  const statements = [
    db.prepare(
      "UPDATE signups SET struck = ?, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(after.struck, after.struck_at, after.struck_by, after.updated_at, after.updated_by, id),
    revisionStatement(db, {
      entityType: "signups",
      entityId: id,
      action: flag ? "strike" : "restore",
      actor,
      before,
      after,
    }),
  ];
  const hours = await all(
    db,
    "SELECT * FROM hours WHERE source_signup_id = ? AND auto = 1 AND struck = ?",
    [id, flag ? 0 : 1],
  );
  for (const hour of hours) {
    const hourBefore = pick(hour, HOUR_KEYS);
    const hourAfter = pick(
      {
        ...hourBefore,
        struck: flag,
        struck_at: flag ? now : null,
        struck_by: flag ? by : null,
        updated_at: now,
        updated_by: by,
      },
      HOUR_KEYS,
    );
    statements.push(
      db.prepare(
        "UPDATE hours SET struck = ?, struck_at = ?, struck_by = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      ).bind(hourAfter.struck, hourAfter.struck_at, hourAfter.struck_by, hourAfter.updated_at, hourAfter.updated_by, hour.id),
      revisionStatement(db, {
        entityType: "hours",
        entityId: String(hour.id),
        action: flag ? "strike" : "restore",
        actor,
        before: hourBefore,
        after: hourAfter,
      }),
    );
  }
  await db.batch(statements);
  return after;
}

export function assignmentsForPerson(db, personId, startLocal, endLocal) {
  return Promise.all([
    all(
      db,
      `SELECT su.*, sl.role AS slot_role, sl.struck AS slot_struck, e.id AS event_id, e.title, e.kind,
              e.starts_at, e.ends_at, e.location, e.struck AS event_struck
       FROM signups su
       JOIN slots sl ON sl.id = su.slot_id
       JOIN events e ON e.id = sl.event_id
       WHERE su.person_id = ? AND e.starts_at >= ? AND e.starts_at < ?
       ORDER BY e.starts_at ASC`,
      [personId, startLocal, endLocal],
    ),
    all(
      db,
      `SELECT i.*, e.title, e.starts_at, e.ends_at, e.location, e.struck AS event_struck
       FROM invites i
       JOIN events e ON e.id = i.event_id
       WHERE i.person_id = ? AND e.kind = 'meeting' AND e.starts_at >= ? AND e.starts_at < ?
       ORDER BY e.starts_at ASC`,
      [personId, startLocal, endLocal],
    ),
  ]).then(([signups, invites]) => ({ signups, invites }));
}

export function listHoursMonth(db, month) {
  const start = `${month}-01`;
  const [year, monthNumber] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  return all(
    db,
    `SELECT h.*, p.name AS person_name
     FROM hours h
     JOIN people p ON p.id = h.person_id
     WHERE h.worked_on >= ? AND h.worked_on < ?
     ORDER BY p.name COLLATE NOCASE ASC, h.worked_on ASC, h.created_at ASC`,
    [start, end],
  );
}

export function getHours(db, id) {
  return first(
    db,
    `SELECT h.*, p.name AS person_name FROM hours h JOIN people p ON p.id = h.person_id WHERE h.id = ?`,
    [id],
  );
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {Record<string, unknown>} fields
 */
export async function createHours(db, actor, fields) {
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      person_id: fields.person_id,
      source_signup_id: fields.source_signup_id || null,
      event_id: fields.event_id || null,
      hours: roundHours(Number(fields.hours)),
      worked_on: fields.worked_on,
      note: fields.note || "",
      auto: fields.auto ? 1 : 0,
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    HOUR_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO hours (
        id, person_id, source_signup_id, event_id, hours, worked_on, note, auto,
        struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(
      row.id, row.person_id, row.source_signup_id, row.event_id, row.hours, row.worked_on, row.note, row.auto,
      row.created_at, row.updated_at, row.created_by, row.updated_by,
    ),
    revisionStatement(db, { entityType: "hours", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ]);
  return row;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {Record<string, unknown>} fields
 */
export async function updateHours(db, actor, id, fields) {
  const current = await first(db, "SELECT * FROM hours WHERE id = ?", [id]);
  if (!current) return null;
  const before = pick(current, HOUR_KEYS);
  const { now, by } = stamp(actor);
  const after = pick(
    {
      ...before,
      person_id: fields.person_id,
      hours: roundHours(Number(fields.hours)),
      worked_on: fields.worked_on,
      note: fields.note || "",
      updated_at: now,
      updated_by: by,
    },
    HOUR_KEYS,
  );
  await db.batch([
    db.prepare(
      "UPDATE hours SET person_id = ?, hours = ?, worked_on = ?, note = ?, updated_at = ?, updated_by = ? WHERE id = ?",
    ).bind(after.person_id, after.hours, after.worked_on, after.note, after.updated_at, after.updated_by, id),
    revisionStatement(db, { entityType: "hours", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

/**
 * @param {Record<string, unknown>} row
 */
function hoursAmount(row) {
  const preset = row.default_hours == null || row.default_hours === "" ? null : Number(row.default_hours);
  if (preset != null && Number.isFinite(preset) && preset > 0) return roundHours(preset);
  return durationHours(String(row.starts_at || ""), String(row.ends_at || ""));
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} signupId
 * @param {{ force?: boolean }} [options]
 */
export async function ensureHoursForSignup(db, actor, signupId, options = {}) {
  const row = await first(
    db,
    `SELECT su.id, su.person_id, su.status, su.struck, sl.default_hours, sl.struck AS slot_struck, sl.role AS slot_role,
            e.id AS event_id, e.title, e.starts_at, e.ends_at, e.struck AS event_struck
     FROM signups su
     JOIN slots sl ON sl.id = su.slot_id
     JOIN events e ON e.id = sl.event_id
     WHERE su.id = ?`,
    [signupId],
  );
  if (!row || row.struck || row.slot_struck || row.event_struck) return { created: false };
  const nowLocal = chicagoParts().local;
  const ended = row.ends_at ? String(row.ends_at) <= nowLocal : String(row.starts_at) <= nowLocal;
  if (!options.force && row.status !== "completed" && !ended) return { created: false };
  const existing = await first(db, "SELECT id FROM hours WHERE source_signup_id = ? AND struck = 0", [signupId]);
  if (existing) {
    if (row.status !== "completed") await setSignupStatus(db, actor, signupId, "completed");
    return { created: false, existed: true };
  }
  const amount = hoursAmount(row);
  if (!amount) {
    if (options.force && row.status !== "completed") await setSignupStatus(db, actor, signupId, "completed");
    return { created: false, reason: "no_duration" };
  }
  await createHours(db, actor, {
    person_id: row.person_id,
    source_signup_id: signupId,
    event_id: row.event_id,
    hours: amount,
    worked_on: String(row.starts_at).slice(0, 10),
    note: `${row.title} — ${row.slot_role}`,
    auto: 1,
  });
  if (row.status !== "completed") await setSignupStatus(db, actor, signupId, "completed");
  return { created: true, hours: amount };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 */
export async function syncCompletedHours(db, actor) {
  const rows = await all(
    db,
    `SELECT su.id
     FROM signups su
     JOIN slots sl ON sl.id = su.slot_id
     JOIN events e ON e.id = sl.event_id
     WHERE su.struck = 0 AND sl.struck = 0 AND e.struck = 0`,
  );
  let created = 0;
  for (const row of rows) {
    const result = await ensureHoursForSignup(db, actor, String(row.id), { force: false });
    if (result.created) created += 1;
  }
  return created;
}

export function listRevisions(db, entityType, entityId) {
  return all(
    db,
    "SELECT * FROM revisions WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC",
    [entityType, entityId],
  );
}

export function recentRevisions(db) {
  return all(db, "SELECT * FROM revisions ORDER BY created_at DESC, id DESC LIMIT 12");
}

export function listNotifications(db) {
  return all(db, "SELECT * FROM notification_log ORDER BY created_at DESC LIMIT 100");
}

export function listRoles(db) {
  return all(db, "SELECT id, name, description FROM roles ORDER BY name");
}

export async function listUsers(db) {
  const rows = await all(
    db,
    `SELECT u.id, u.display_name, u.username, u.email, u.role_id, u.login_kind, u.active, u.person_id,
        (
          SELECT group_concat(ur.role_id, ',')
          FROM user_roles ur
          WHERE ur.user_id = u.id
        ) AS role_ids
     FROM users u
     ORDER BY u.login_kind DESC, u.display_name COLLATE NOCASE`,
  );
  return rows.map((row) => {
    const fromJoin = String(row.role_ids || "").split(",").map((item) => item.trim()).filter(Boolean);
    const roleIds = sortRoles(fromJoin.length ? fromJoin : row.role_id ? [String(row.role_id)] : []);
    return { ...row, role_ids: roleIds, role_id: primaryRole(roleIds) || row.role_id };
  });
}

/**
 * @param {D1Database} db
 * @param {string} username
 */
export function findUserByUsername(db, username) {
  return first(
    db,
    `SELECT id, display_name, username, role_id, person_id, active, login_kind,
            password_hash, password_salt, password_iterations
     FROM users
     WHERE username = ? COLLATE NOCASE`,
    [username],
  );
}

/**
 * Public fields only. Password material is never included.
 * @param {Record<string, unknown>} row
 * @param {string} passwordStatus
 */
function userSnapshot(row, passwordStatus) {
  return {
    id: row.id,
    display_name: row.display_name,
    username: row.username || null,
    email: row.email || "",
    role_id: row.role_id,
    roles: sortRoles(row.roleIds || (row.role_id ? [String(row.role_id)] : [])).join(", "),
    login_kind: row.login_kind,
    active: row.active,
    password_status: passwordStatus,
  };
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {{ display_name: string, username: string, email?: string, roleId?: string, roleIds?: string[], active: boolean, person_id?: string | null }} fields
 * @param {{ hash: string, salt: string, iterations: number }} passwordRecord
 */
export async function createIndividualUser(db, actor, fields, passwordRecord) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const active = fields.active ? 1 : 0;
  const roleIds = sortRoles(fields.roleIds?.length ? fields.roleIds : [fields.roleId || "admin"]);
  const after = userSnapshot(
    {
      id,
      display_name: fields.display_name,
      username: fields.username,
      email: fields.email || "",
      role_id: primaryRole(roleIds),
      roleIds,
      login_kind: "individual",
      active,
    },
    "set",
  );
  await db.batch([
    db.prepare(
      `INSERT INTO users (
        id, person_id, display_name, role_id, login_kind, password_hash, active, created_at, updated_at,
        username, password_salt, password_iterations, email
      ) VALUES (?, ?, ?, ?, 'individual', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      fields.person_id || null,
      fields.display_name,
      after.role_id,
      passwordRecord.hash,
      active,
      now,
      now,
      fields.username,
      passwordRecord.salt,
      passwordRecord.iterations,
      after.email,
    ),
    ...roleIds.map((roleId) => db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").bind(id, roleId)),
    revisionStatement(db, {
      entityType: "users",
      entityId: id,
      action: "create",
      actor,
      before: null,
      after,
    }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {{ hash: string, salt: string, iterations: number }} passwordRecord
 */
export async function resetUserPassword(db, actor, id, passwordRecord) {
  const current = await first(
    db,
    "SELECT id, display_name, username, email, role_id, login_kind, active FROM users WHERE id = ?",
    [id],
  );
  if (!current || current.login_kind === "shared") return null;
  const now = new Date().toISOString();
  const roleIds = await roleIdsForUser(db, id, current.role_id);
  const before = userSnapshot({ ...current, roleIds }, "set");
  const after = userSnapshot({ ...current, roleIds }, "changed");
  await db.batch([
    db.prepare(
      `UPDATE users
       SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(passwordRecord.hash, passwordRecord.salt, passwordRecord.iterations, now, id),
    revisionStatement(db, {
      entityType: "users",
      entityId: id,
      action: "update",
      actor,
      before,
      after,
    }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {boolean} active
 */
export async function setUserActive(db, actor, id, active) {
  const current = await first(
    db,
    "SELECT id, display_name, username, email, role_id, login_kind, active FROM users WHERE id = ?",
    [id],
  );
  if (!current || current.login_kind === "shared") return null;
  const flag = active ? 1 : 0;
  const roleIds = await roleIdsForUser(db, id, current.role_id);
  if (Number(current.active) === flag) return userSnapshot({ ...current, roleIds }, "set");
  if (!flag && roleIds.includes("admin") && (await countOtherActiveAdmins(db, id)) < 1) {
    return { error: "last_admin" };
  }
  const now = new Date().toISOString();
  const before = userSnapshot({ ...current, roleIds }, "set");
  const after = userSnapshot({ ...current, roleIds, active: flag }, "set");
  await db.batch([
    db.prepare("UPDATE users SET active = ?, updated_at = ? WHERE id = ?").bind(flag, now, id),
    revisionStatement(db, {
      entityType: "users",
      entityId: id,
      action: "update",
      actor,
      before,
      after,
    }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {{ email: string, roleIds: string[] }} fields
 */
export async function setUserProfile(db, actor, id, fields) {
  const current = await first(
    db,
    "SELECT id, display_name, username, email, role_id, login_kind, active FROM users WHERE id = ?",
    [id],
  );
  if (!current || current.login_kind === "shared") return { error: "missing" };
  const currentRoles = await roleIdsForUser(db, id, current.role_id);
  const roleIds = sortRoles(fields.roleIds);
  if (
    currentRoles.includes("admin") &&
    !roleIds.includes("admin") &&
    actor.userId === id &&
    (await countOtherActiveAdmins(db, id)) < 1
  ) {
    return { error: "last_admin" };
  }
  const before = userSnapshot({ ...current, roleIds: currentRoles }, "set");
  const after = userSnapshot({ ...current, email: fields.email, role_id: primaryRole(roleIds), roleIds }, "set");
  if (before.email === after.email && before.roles === after.roles) return { row: after };
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE users SET email = ?, role_id = ?, updated_at = ? WHERE id = ?").bind(fields.email, after.role_id, now, id),
    db.prepare("DELETE FROM user_roles WHERE user_id = ?").bind(id),
    ...roleIds.map((roleId) => db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").bind(id, roleId)),
    revisionStatement(db, {
      entityType: "users",
      entityId: id,
      action: "update",
      actor,
      before,
      after,
    }),
  ]);
  return { row: after };
}

/**
 * @param {D1Database} db
 * @param {string} id
 * @param {unknown} fallback
 */
async function roleIdsForUser(db, id, fallback) {
  const rows = await all(db, "SELECT role_id FROM user_roles WHERE user_id = ?", [id]);
  const ids = rows.map((row) => String(row.role_id || ""));
  return sortRoles(ids.length ? ids : fallback ? [String(fallback)] : []);
}

/**
 * @param {D1Database} db
 * @param {string} exceptUserId
 */
async function countOtherActiveAdmins(db, exceptUserId) {
  const row = await first(
    db,
    `SELECT COUNT(*) AS n
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     WHERE ur.role_id = 'admin' AND u.active = 1 AND u.id != ?`,
    [exceptUserId],
  );
  return Number(row?.n || 0);
}

/**
 * Active event coordinator accounts.
 * @param {D1Database} db
 */
export function listEventCoordinators(db) {
  return all(
    db,
    `SELECT DISTINCT u.id, u.display_name, u.email, u.person_id
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     WHERE u.active = 1 AND ur.role_id = 'event_coordinator'
     ORDER BY u.display_name COLLATE NOCASE`,
  );
}

/**
 * Active admin and event coordinator accounts that have an email address.
 * @param {D1Database} db
 */
export function listStaffMailRecipients(db) {
  return all(
    db,
    `SELECT MIN(u.id) AS id, MIN(u.display_name) AS display_name, lower(trim(u.email)) AS email
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     WHERE u.active = 1 AND ur.role_id IN ('admin', 'event_coordinator') AND trim(u.email) != ''
     GROUP BY lower(trim(u.email))
     ORDER BY display_name COLLATE NOCASE`,
  );
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} value
 */
export async function setEmailsEnabled(db, actor, value) {
  return setSetting(db, actor, "emails_enabled", value);
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} value
 */
export async function setIntakeEmailsEnabled(db, actor, value) {
  return setSetting(db, actor, "intake_emails_enabled", value);
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} key
 * @param {string} value
 */
async function setSetting(db, actor, key, value) {
  const before = await first(db, "SELECT key, value, updated_at, updated_by FROM settings WHERE key = ?", [key]);
  if (before && before.value === value) return before;
  const now = new Date().toISOString();
  const after = { key, value, updated_at: now, updated_by: actor.name };
  await db.batch([
    db.prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(key, value, now, actor.name),
    revisionStatement(db, {
      entityType: "settings",
      entityId: key,
      action: before ? "update" : "create",
      actor,
      before,
      after,
    }),
  ]);
  return after;
}

/**
 * @param {D1Database} db
 * @param {Record<string, unknown>} entry
 */
export async function logNotification(db, entry) {
  await db.prepare(
    `INSERT INTO notification_log (
      id, kind, dedupe_key, recipient_email, person_id, subject, body, status, detail, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(),
    entry.kind,
    entry.dedupeKey,
    entry.email,
    entry.personId || null,
    entry.subject,
    entry.body,
    entry.status,
    entry.detail || "",
    new Date().toISOString(),
  ).run();
}

export function notificationWasSent(db, dedupeKey) {
  return first(db, "SELECT id FROM notification_log WHERE dedupe_key = ? AND status = 'sent'", [dedupeKey]);
}

export function listAvailability(db, personId) {
  return all(
    db,
    "SELECT * FROM person_availability WHERE person_id = ? ORDER BY struck ASC, weekday ASC, start_time ASC",
    [personId],
  );
}

export function getAvailability(db, id) {
  return first(db, "SELECT * FROM person_availability WHERE id = ?", [id]);
}

export function listAllAvailability(db) {
  return all(db, "SELECT * FROM person_availability WHERE struck = 0 ORDER BY person_id, weekday, start_time");
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {{ person_id: string, weekday: number, start_time: string, end_time: string }} fields
 */
export async function createAvailability(db, actor, fields) {
  const { now, by } = stamp(actor);
  const row = pick(
    {
      id: crypto.randomUUID(),
      person_id: fields.person_id,
      weekday: Number(fields.weekday),
      start_time: fields.start_time,
      end_time: fields.end_time,
      struck: 0,
      struck_at: null,
      struck_by: null,
      created_at: now,
      updated_at: now,
      created_by: by,
      updated_by: by,
    },
    AVAILABILITY_KEYS,
  );
  await db.batch([
    db.prepare(
      `INSERT INTO person_availability (
        id, person_id, weekday, start_time, end_time, struck, struck_at, struck_by, created_at, updated_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?)`,
    ).bind(row.id, row.person_id, row.weekday, row.start_time, row.end_time, row.created_at, row.updated_at, row.created_by, row.updated_by),
    revisionStatement(db, { entityType: "person_availability", entityId: String(row.id), action: "create", actor, before: null, after: row }),
  ]);
  return row;
}

export function strikeAvailability(db, actor, id) {
  return setStruck(db, actor, "person_availability", AVAILABILITY_KEYS, "person_availability", id, 1);
}

/**
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {string} id
 * @param {number} flag
 */
export async function setNoShiftEmails(db, actor, id, flag) {
  const current = await getPerson(db, id);
  if (!current) return null;
  const before = pick(current, PERSON_KEYS);
  const { now, by } = stamp(actor);
  const after = pick({ ...before, no_shift_emails: flag ? 1 : 0, updated_at: now, updated_by: by }, PERSON_KEYS);
  await db.batch([
    db.prepare("UPDATE people SET no_shift_emails = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(after.no_shift_emails, after.updated_at, after.updated_by, id),
    revisionStatement(db, { entityType: "people", entityId: id, action: "update", actor, before, after }),
  ]);
  return after;
}

export function listOpenOfficeShifts(db, month) {
  const start = `${month}-01T00:00`;
  const [year, monthNumber] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  return all(
    db,
    `SELECT e.*, sl.id AS slot_id, sl.needed,
        (SELECT COUNT(*) FROM signups su WHERE su.slot_id = sl.id AND su.struck = 0) AS filled
     FROM events e
     JOIN slots sl ON sl.event_id = e.id AND sl.struck = 0
     WHERE e.kind = 'shift' AND e.struck = 0 AND e.starts_at >= ? AND e.starts_at < ?
       AND (SELECT COUNT(*) FROM signups su WHERE su.slot_id = sl.id AND su.struck = 0) < sl.needed
     ORDER BY e.starts_at ASC`,
    [start, `${end}T00:00`],
  );
}

/**
 * Sign a person up only while the spot still has room.
 * @param {D1Database} db
 * @param {{ name: string, userId?: string | null }} actor
 * @param {{ slot_id: string, person_id: string }} fields
 */
export async function claimOpenShift(db, actor, fields) {
  const existing = await first(
    db,
    "SELECT id FROM signups WHERE slot_id = ? AND person_id = ? AND struck = 0",
    [fields.slot_id, fields.person_id],
  );
  if (existing) return { ok: false, reason: "already" };
  const slot = await first(
    db,
    `SELECT sl.id, sl.needed,
        (SELECT COUNT(*) FROM signups su WHERE su.slot_id = sl.id AND su.struck = 0) AS filled
     FROM slots sl WHERE sl.id = ? AND sl.struck = 0`,
    [fields.slot_id],
  );
  if (!slot || Number(slot.filled) >= Number(slot.needed)) return { ok: false, reason: "full" };
  const created = await createSignup(db, actor, fields);
  if (!created.ok) return created;
  const after = await first(
    db,
    "SELECT COUNT(*) AS filled FROM signups WHERE slot_id = ? AND struck = 0",
    [fields.slot_id],
  );
  if (Number(after?.filled) > Number(slot.needed)) {
    await db.prepare("UPDATE signups SET struck = 1, struck_at = ?, struck_by = ? WHERE id = ?").bind(new Date().toISOString(), actor.name, created.row.id).run();
    return { ok: false, reason: "full" };
  }
  return created;
}

export function countRecentOpenShiftEmails(db, personId, sinceIso) {
  return first(
    db,
    "SELECT COUNT(*) AS n FROM notification_log WHERE person_id = ? AND kind = 'open_shift' AND status = 'sent' AND created_at >= ?",
    [personId, sinceIso],
  );
}
