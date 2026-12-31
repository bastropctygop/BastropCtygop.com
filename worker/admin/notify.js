/**
 * Daily staff email. Nothing is sent unless Settings has email turned on.
 * A dry run never calls the mail relay.
 */
import { ensureSchema } from "./schema.js";
import { PARTY_INBOX } from "../contact-directory.js";
import { emailsEnabled, intakeEmailsEnabled, sendAdminEmail, sendIntakeEmail } from "./mail.js";
import { signRsvpToken, signShiftToken } from "./auth.js";
import { openOfficeShiftsLaterThisMonth, personMatchesOpenShift, underOpenShiftEmailCap } from "./availability.js";
import { countRecentOpenShiftEmails, listAllAvailability, notificationWasSent } from "./data.js";
import {
  addDays,
  chicagoParts,
  dayOfMonth,
  formatMonth,
  formatRange,
  isLastDay,
  previousMonth,
  quarterWindow,
} from "./time.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {unknown} value
 */
function validEmail(value) {
  const email = String(value || "").trim();
  return EMAIL_RE.test(email) && !/[\r\n]/.test(email) ? email : "";
}

/**
 * @param {D1Database} db
 * @param {string} sql
 * @param {unknown[]} [binds]
 */
async function all(db, sql, binds = []) {
  const statement = binds.length ? db.prepare(sql).bind(...binds) : db.prepare(sql);
  const result = await statement.all();
  return result.results || [];
}

/**
 * @param {D1Database} db
 * @param {{ ADMIN_SESSION_SECRET?: string, PUBLIC_ORIGIN?: string }} env
 * @param {{ today: string, origin: string }} context
 */
export async function planNotifications(db, env, context) {
  const { today, origin } = context;
  const window = quarterWindow(today);
  const inOne = addDays(today, 1);
  const inTwo = addDays(today, 2);
  const events = await all(
    db,
    `SELECT e.*, p.name AS owner_name, p.email AS owner_email, p.struck AS owner_struck
     FROM events e
     LEFT JOIN people p ON p.id = e.owner_id
     WHERE e.struck = 0 AND e.starts_at >= ? AND e.starts_at < ?`,
    [window.startLocal, window.endLocal],
  );
  const slots = await all(
    db,
    `SELECT sl.*,
        (SELECT COUNT(*) FROM signups su WHERE su.slot_id = sl.id AND su.struck = 0) AS filled
     FROM slots sl
     JOIN events e ON e.id = sl.event_id
     WHERE sl.struck = 0 AND e.struck = 0 AND e.starts_at >= ? AND e.starts_at < ?`,
    [window.startLocal, window.endLocal],
  );
  const signups = await all(
    db,
    `SELECT su.*, p.name AS person_name, p.email AS person_email, p.struck AS person_struck, p.role AS person_role,
            sl.role AS slot_role, sl.event_id, sl.struck AS slot_struck
     FROM signups su
     JOIN people p ON p.id = su.person_id
     JOIN slots sl ON sl.id = su.slot_id
     WHERE su.struck = 0`,
  );
  const invites = await all(
    db,
    `SELECT i.*, p.name AS person_name, p.email AS person_email, p.struck AS person_struck
     FROM invites i
     JOIN people p ON p.id = i.person_id
     JOIN events e ON e.id = i.event_id
     WHERE i.struck = 0 AND e.struck = 0 AND e.starts_at >= ? AND e.starts_at < ?`,
    [window.listStart, window.endLocal],
  );
  const eventById = new Map(events.map((event) => [event.id, event]));
  /** @type {Map<string, any[]>} */
  const assignmentGroups = new Map();
  for (const signup of signups) {
    if (signup.person_struck || signup.slot_struck) continue;
    const event = eventById.get(signup.event_id);
    if (!event) continue;
    const day = String(event.starts_at).slice(0, 10);
    const daysOut = day === inOne ? 1 : day === inTwo ? 2 : 0;
    if (!daysOut) continue;
    const email = validEmail(signup.person_email);
    if (!email) continue;
    const key = `${signup.person_id}:${day}:${daysOut}`;
    if (!assignmentGroups.has(key)) assignmentGroups.set(key, []);
    assignmentGroups.get(key).push({ signup, event, email });
  }

  /** @type {any[]} */
  const planned = [];
  for (const [key, items] of assignmentGroups) {
    const first = items[0];
    const when = items
      .map((item) => `- ${item.event.title} (${item.signup.slot_role}), ${formatRange(item.event.starts_at, item.event.ends_at)}${item.event.location ? `, ${item.event.location}` : ""}`)
      .join("\n");
    const daysOut = key.endsWith(":1") ? "tomorrow" : "in two days";
    planned.push({
      kind: "assignment_reminder",
      dedupeKey: `assignment:${key}`,
      personId: first.signup.person_id,
      email: first.email,
      subject: `[bastropctygop.com] Reminder: you are scheduled ${daysOut}`,
      body: [
        `Hello ${first.signup.person_name},`,
        "",
        `This is a reminder that you are scheduled ${daysOut}:`,
        "",
        when,
        "",
        "Thank you for helping the Bastrop County Republican Party.",
      ].join("\n"),
    });
  }

  /** @type {Map<string, any[]>} */
  const meetingGroups = new Map();
  for (const invite of invites) {
    if (invite.response === "no" || invite.person_struck) continue;
    const event = eventById.get(invite.event_id);
    if (!event || event.kind !== "meeting") continue;
    const day = String(event.starts_at).slice(0, 10);
    const daysOut = day === inOne ? 1 : day === inTwo ? 2 : 0;
    if (!daysOut) continue;
    const email = validEmail(invite.person_email);
    if (!email) continue;
    const token = await signRsvpToken(env.ADMIN_SESSION_SECRET || "", String(invite.id));
    const link = `${origin}/rsvp?token=${encodeURIComponent(token)}`;
    const key = `${invite.person_id}:${day}:${daysOut}`;
    if (!meetingGroups.has(key)) meetingGroups.set(key, []);
    meetingGroups.get(key).push({ invite, event, email, link });
  }
  for (const [key, items] of meetingGroups) {
    const first = items[0];
    const lines = items.map((item) => {
      const where = item.event.location ? `\nWhere: ${item.event.location}` : "";
      return `- ${item.event.title}, ${formatRange(item.event.starts_at, item.event.ends_at)}${where}\n  RSVP or change your response: ${item.link}`;
    });
    planned.push({
      kind: "meeting_reminder",
      dedupeKey: `meeting:${key}`,
      personId: first.invite.person_id,
      email: first.email,
      subject: "[bastropctygop.com] Meeting reminder",
      body: [
        `Hello ${first.invite.person_name},`,
        "",
        "A Bastrop County Republican Party meeting is coming up:",
        "",
        lines.join("\n\n"),
        "",
        "Thank you.",
      ].join("\n"),
    });
  }

  /** @type {Map<string, any>} */
  const ownerGaps = new Map();
  for (const slot of slots) {
    const event = eventById.get(slot.event_id);
    if (!event) continue;
    if (String(event.starts_at) < `${today}T00:00`) continue;
    if (Number(slot.filled) >= Number(slot.needed)) continue;
    if (!event.owner_id || event.owner_struck) continue;
    const email = validEmail(event.owner_email);
    if (!email) continue;
    if (!ownerGaps.has(event.owner_id)) {
      ownerGaps.set(event.owner_id, { email, name: event.owner_name, lines: [] });
    }
    ownerGaps.get(event.owner_id).lines.push(
      `- ${event.title} (${formatRange(event.starts_at, event.ends_at)}): ${slot.role}, ${slot.filled} of ${slot.needed} filled. ${origin}/admin/events/${event.id}`,
    );
  }
  for (const [ownerId, group] of ownerGaps) {
    planned.push({
      kind: "coverage_gap",
      dedupeKey: `coverage:${ownerId}:${today}`,
      personId: ownerId,
      email: group.email,
      subject: "[bastropctygop.com] Volunteer spots still open",
      body: [
        `Hello ${group.name},`,
        "",
        "These volunteer spots you own are still open:",
        "",
        group.lines.join("\n"),
        "",
        "The coverage page lists every open spot:",
        `${origin}/admin/coverage`,
      ].join("\n"),
    });
  }

  if (dayOfMonth(today) <= 7) {
    const month = today.slice(0, 7);
    const openLater = openOfficeShiftsLaterThisMonth(events, slots, today);
    if (openLater.length) {
      const chairs = await all(
        db,
        "SELECT id, name, email FROM people WHERE struck = 0 AND role = 'precinct_chair'",
      );
      const shiftSignups = new Set(
        signups
          .filter((signup) => {
            if (signup.slot_struck) return false;
            const event = eventById.get(signup.event_id);
            return event && event.kind === "shift" && String(event.starts_at).startsWith(month);
          })
          .map((signup) => signup.person_id),
      );
      const openLines = openLater.map((event) => `- ${formatRange(event.starts_at, event.ends_at)} · ${origin}/admin/events/${event.id}`).join("\n");
      for (const chair of chairs) {
        if (shiftSignups.has(chair.id)) continue;
        const email = validEmail(chair.email);
        if (!email) continue;
        planned.push({
          kind: "office_nudge",
          dedupeKey: `office_nudge:${chair.id}:${month}`,
          personId: chair.id,
          email,
          subject: `[bastropctygop.com] Office shift signup for ${formatMonth(month)}`,
          body: [
            `Hello ${chair.name},`,
            "",
            `The office volunteer calendar for ${formatMonth(month)} does not have a shift with your name yet.`,
            "Precinct chairs are asked to cover one office shift this month.",
            "",
            "These office shifts still have an open spot:",
            openLines,
            "",
            `Sign up here: ${origin}/admin/office`,
            "",
            "Thank you.",
          ].join("\n"),
        });
      }
    }
  }

  const openStart = `${addDays(today, 1)}T00:00`;
  const openEnd = `${addDays(today, 8)}T00:00`;
  const upcomingOpen = events.filter((event) => event.kind === "shift" && event.starts_at >= openStart && event.starts_at < openEnd);
  if (upcomingOpen.length) {
    const people = await all(db, "SELECT id, name, email, struck, no_shift_emails FROM people WHERE struck = 0");
    const availability = await listAllAvailability(db);
    const availabilityByPerson = new Map();
    for (const row of availability) {
      if (!availabilityByPerson.has(row.person_id)) availabilityByPerson.set(row.person_id, []);
      availabilityByPerson.get(row.person_id).push(row);
    }
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    for (const person of people) {
      const email = validEmail(person.email);
      if (!email || Number(person.no_shift_emails)) continue;
      const signedUpEventIds = new Set(signups.filter((signup) => signup.person_id === person.id && !signup.slot_struck).map((signup) => signup.event_id));
      const monthShiftMonths = new Set(
        signups
          .filter((signup) => signup.person_id === person.id && !signup.slot_struck)
          .map((signup) => eventById.get(signup.event_id))
          .filter((event) => event && event.kind === "shift")
          .map((event) => String(event.starts_at).slice(0, 7)),
      );
      const matches = [];
      for (const event of upcomingOpen) {
        const slot = slots.find((item) => item.event_id === event.id && Number(item.filled) < Number(item.needed));
        if (!slot) continue;
        const already = await notificationWasSent(db, `open_shift_slot:${person.id}:${event.id}`);
        if (already) continue;
        if (!personMatchesOpenShift({
          email,
          struck: person.struck,
          noShiftEmails: person.no_shift_emails,
          availability: availabilityByPerson.get(person.id) || [],
          signedUpEventIds,
          monthShiftMonths,
        }, { ...event, filled: slot.filled, needed: slot.needed })) continue;
        matches.push({ event, slot });
      }
      if (!matches.length) continue;
      const recent = await countRecentOpenShiftEmails(db, person.id, since);
      if (!underOpenShiftEmailCap(recent?.n)) continue;
      const lines = [];
      for (const match of matches) {
        const token = await signShiftToken(env.ADMIN_SESSION_SECRET || "", {
          kind: "shift",
          pid: person.id,
          eid: match.event.id,
          sid: match.slot.id,
        });
        lines.push(`- ${formatRange(match.event.starts_at, match.event.ends_at)} · Take this shift: ${origin}/shift?token=${token}&take=1`);
      }
      const opt = await signShiftToken(env.ADMIN_SESSION_SECRET || "", { kind: "optout", pid: person.id });
      planned.push({
        kind: "open_shift",
        dedupeKey: `open_shift:${person.id}:${today}`,
        extraKeys: matches.map((match) => `open_shift_slot:${person.id}:${match.event.id}`),
        personId: person.id,
        email,
        subject: "[bastropctygop.com] Open office shifts that match your availability",
        body: [
          `Hello ${person.name},`,
          "",
          "These office shifts still need someone, and they fit the availability on your People record:",
          "",
          lines.join("\n"),
          "",
          "To change your availability, sign in and open My availability, or ask the office.",
          `To stop these emails: ${origin}/shift-optout?token=${opt}`,
          "",
          "Thank you.",
        ].join("\n"),
      });
    }
  }

  let thankMonth = null;
  if (isLastDay(today)) thankMonth = today.slice(0, 7);
  else if (dayOfMonth(today) <= 2) thankMonth = previousMonth(today.slice(0, 7));
  if (thankMonth) {
    const start = `${thankMonth}-01`;
    const [thankYear, thankMonthNumber] = thankMonth.split("-").map(Number);
    const endMonth = new Date(Date.UTC(thankYear, thankMonthNumber, 1)).toISOString().slice(0, 10);
    const hours = await all(
      db,
      `SELECT h.person_id, h.hours, h.worked_on, h.note, p.name, p.email, p.struck AS person_struck
       FROM hours h
       JOIN people p ON p.id = h.person_id
       WHERE h.struck = 0 AND h.worked_on >= ? AND h.worked_on < ?`,
      [start, endMonth],
    );
    /** @type {Map<string, any>} */
    const byPerson = new Map();
    for (const row of hours) {
      if (row.person_struck) continue;
      const email = validEmail(row.email);
      if (!email) continue;
      if (!byPerson.has(row.person_id)) {
        byPerson.set(row.person_id, { email, name: row.name, total: 0, lines: [] });
      }
      const group = byPerson.get(row.person_id);
      group.total += Number(row.hours) || 0;
      group.lines.push(`- ${row.worked_on}: ${row.note || "Volunteer hours"}, ${row.hours} hours`);
    }
    for (const [personId, group] of byPerson) {
      const total = Math.round(group.total * 100) / 100;
      if (total <= 0) continue;
      planned.push({
        kind: "thank_you",
        dedupeKey: `thank_you:${personId}:${thankMonth}`,
        personId,
        email: group.email,
        subject: `[bastropctygop.com] Thank you for volunteering in ${formatMonth(thankMonth)}`,
        body: [
          `Hello ${group.name},`,
          "",
          `Thank you for giving ${total} hours to the Bastrop County Republican Party in ${formatMonth(thankMonth)}.`,
          "",
          group.lines.join("\n"),
          "",
          "We are grateful for your help.",
        ].join("\n"),
      });
    }
  }

  return planned;
}

/**
 * Morning note for volunteer sign-ups still marked New.
 * New event requests are emailed to staff immediately and are not repeated here.
 * @param {D1Database} db
 * @param {string} today
 * @param {string} origin
 */
export async function planIntakeDigest(db, today, origin) {
  const signups = await all(
    db,
    "SELECT id, name, interests, person_id FROM volunteer_signups WHERE status = 'new' AND struck = 0 ORDER BY created_at ASC",
  );
  if (!signups.length) return null;
  const signupLines = signups.map(
    (row) => `- Volunteer: ${row.name}${row.interests ? ` (${row.interests})` : ""}. ${origin}/admin/people/${row.person_id}`,
  );
  return {
    kind: "intake_digest",
    gate: "intake",
    dedupeKey: `intake-digest:${today}`,
    email: PARTY_INBOX,
    personId: null,
    subject: "[bastropctygop.com] Volunteer sign-ups still waiting",
    body: [
      "These volunteer sign-ups are still marked New.",
      "",
      ...signupLines,
      "",
      "New volunteers are on People.",
    ].join("\n"),
  };
}

/**
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string, ADMIN_SESSION_SECRET?: string, PUBLIC_ORIGIN?: string, DB: D1Database }} env
 * @param {D1Database} db
 * @param {{ today: string, hour?: number, dryRun?: boolean, respectClock?: boolean, origin: string }} options
 */
export async function runNotifications(env, db, options) {
  if (options.respectClock && options.hour !== 8) {
    console.log(JSON.stringify({ message: "admin notifications skipped", reason: "outside_send_hour" }));
    return { sent: 0, failed: 0, reason: "outside_send_hour", emailsEnabled: await emailsEnabled(db), planned: [] };
  }
  const enabled = await emailsEnabled(db);
  const intakeOn = await intakeEmailsEnabled(db);
  const plannedAll = await planNotifications(db, env, { today: options.today, origin: options.origin });
  const digest = await planIntakeDigest(db, options.today, options.origin);
  if (digest) plannedAll.push(digest);
  /** @type {any[]} */
  const planned = [];
  for (const message of plannedAll) {
    const already = await db
      .prepare("SELECT id FROM notification_log WHERE dedupe_key = ? AND status = 'sent'")
      .bind(message.dedupeKey)
      .first();
    if (!already) planned.push(message);
  }
  if (options.dryRun) {
    console.log(JSON.stringify({ message: "admin notifications skipped", reason: "dry_run", planned: planned.length }));
    return { sent: 0, failed: 0, reason: "dry_run", emailsEnabled: enabled, intakeEmailsEnabled: intakeOn, planned };
  }

  let sent = 0;
  let failed = 0;
  for (const message of planned) {
    const allowed = message.gate === "intake" ? intakeOn : enabled;
    if (!allowed) continue;
    const send = message.gate === "intake" ? sendIntakeEmail : sendAdminEmail;
    const result = await send(env, db, {
      to: message.email,
      subject: message.subject,
      message: message.body,
    });
    const now = new Date().toISOString();
    const dedupeKey = result.sent ? message.dedupeKey : `${message.dedupeKey}:failed:${now}`;
    await db.prepare(
      `INSERT INTO notification_log (
        id, kind, dedupe_key, recipient_email, person_id, subject, body, status, detail, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      message.kind,
      dedupeKey,
      message.email,
      message.personId,
      message.subject,
      message.body,
      result.sent ? "sent" : "failed",
      result.sent ? "" : result.reason || "",
      now,
    ).run();
    if (result.sent) {
      sent += 1;
      for (const extra of message.extraKeys || []) {
        await db.prepare(
          `INSERT INTO notification_log (
            id, kind, dedupe_key, recipient_email, person_id, subject, body, status, detail, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sent', '', ?)`,
        ).bind(crypto.randomUUID(), message.kind, extra, message.email, message.personId, message.subject, "", now).run();
      }
    } else failed += 1;
  }
  console.log(JSON.stringify({ message: "admin notifications finished", sent, failed }));
  return { sent, failed, reason: "sent", emailsEnabled: enabled, intakeEmailsEnabled: intakeOn, planned };
}

/**
 * @param {{ scheduledTime?: number, cron?: string }} controller
 * @param {{ DB?: D1Database, PUBLIC_ORIGIN?: string, ADMIN_SESSION_SECRET?: string }} env
 */
export async function handleScheduled(controller, env) {
  if (!env.DB) {
    console.error(JSON.stringify({ message: "admin notifications skipped", reason: "no_database" }));
    return { sent: 0, reason: "no_database", planned: [] };
  }
  await ensureSchema(env.DB);
  const when = new Date(controller?.scheduledTime || Date.now());
  const parts = chicagoParts(when);
  return runNotifications(env, env.DB, {
    today: parts.day,
    hour: parts.hour,
    dryRun: false,
    respectClock: true,
    origin: env.PUBLIC_ORIGIN || "https://bastropctygop.com",
  });
}
