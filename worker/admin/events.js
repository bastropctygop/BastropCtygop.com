import { signRsvpToken } from "./auth.js";
import {
  createEvent,
  createInvite,
  createSignup,
  createSlot,
  ensureHoursForSignup,
  getEvent,
  getInvite,
  getPerson,
  getSignup,
  getSlot,
  listInvites,
  listPeople,
  listSignupsForEvent,
  listSlotsForEvent,
  logNotification,
  cancelMyEventSignup,
  listEventAttendance,
  removeEventSignup,
  restoreEvent,
  restoreInvite,
  restoreSlot,
  saveMinutes,
  signUpForEvent,
  setInviteResponse,
  setSignupStruck,
  strikeEvent,
  strikeInvite,
  strikeSlot,
  updateEvent,
  updateSlot,
} from "./data.js";
import { emailsEnabled, sendAdminEmail } from "./mail.js";
import {
  EVENT_KINDS,
  RSVP_RESPONSES,
  empty,
  esc,
  field,
  hidden,
  kindLabel,
  notFound,
  page,
  personOptions,
  removeControl,
  removedNote,
  responseLabel,
  submit,
} from "./html.js";
import { formBlock, formList, formText, isUuid, readForm, redirect } from "./http.js";
import { hasRole } from "./roles.js";
import { formatRange, formatStamp, isLocalDateTime } from "./time.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {{ name: string, userId: string }} session
 */
function actorOf(session) {
  return { name: session.name, userId: session.userId };
}

/**
 * @param {FormData} form
 */
function readEvent(form) {
  return {
    kind: formText(form, "kind", 20),
    title: formText(form, "title", 160),
    description: formBlock(form, "description", 5000),
    location: formText(form, "location", 200),
    starts_at: formText(form, "starts_at", 16),
    ends_at: formText(form, "ends_at", 16),
    owner_id: formText(form, "owner_id", 40),
    slot_role: formText(form, "slot_role", 80),
    slot_needed: formText(form, "slot_needed", 4),
    slot_hours: formText(form, "slot_hours", 8),
  };
}

/**
 * @param {ReturnType<typeof readEvent>} input
 * @param {boolean} creating
 */
function validateEvent(input, creating) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!EVENT_KINDS.some(([value]) => value === input.kind)) errors.kind = "Choose a type.";
  if (!input.title) errors.title = "Enter a title.";
  if (!isLocalDateTime(input.starts_at)) errors.starts_at = "Enter a start date and time.";
  if (input.ends_at && !isLocalDateTime(input.ends_at)) errors.ends_at = "Enter a valid end time.";
  if (!errors.starts_at && !errors.ends_at && input.ends_at && input.ends_at <= input.starts_at) {
    errors.ends_at = "The end time has to be after the start.";
  }
  if (input.kind === "shift" && !input.ends_at) errors.ends_at = "Enter an end time so the shift can count toward hours.";
  if (input.owner_id && !isUuid(input.owner_id)) errors.owner_id = "Choose an owner from the list.";
  if (creating) {
    const slotRole = input.slot_role || (input.kind === "shift" ? "Office coverage" : "");
    if (slotRole) {
      const needed = input.slot_needed ? Number(input.slot_needed) : 1;
      if (!Number.isInteger(needed) || needed < 1 || needed > 100) {
        errors.slot_needed = "Enter how many people are needed, from 1 to 100.";
      }
      if (input.slot_hours) {
        const hours = Number(input.slot_hours);
        if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
          errors.slot_hours = "Enter hours from 0.25 to 24, or leave this blank.";
        }
      }
    }
  }
  return errors;
}

/**
 * @param {Record<string, unknown>} values
 * @param {Record<string, string>} errors
 * @param {{ id: string, name: string, struck?: number }[]} people
 * @param {string} action
 * @param {boolean} creating
 */
function eventFields(values, errors, people, action, creating) {
  return `<form method="post" action="${esc(action)}">
    ${hidden("_action", "save")}
    ${field({
      label: "Type",
      name: "kind",
      value: values.kind || "event",
      options: EVENT_KINDS.map(([value, label]) => ({ value, label })),
      error: errors.kind,
    })}
    ${field({ label: "Title", name: "title", value: values.title, required: true, maxlength: 160, error: errors.title })}
    ${field({ label: "Starts", name: "starts_at", type: "datetime-local", value: values.starts_at, required: true, error: errors.starts_at, help: "Times are Central." })}
    ${field({ label: "Ends", name: "ends_at", type: "datetime-local", value: values.ends_at, error: errors.ends_at })}
    ${field({ label: "Location", name: "location", value: values.location, maxlength: 200 })}
    ${field({
      label: "Owner",
      name: "owner_id",
      value: values.owner_id || "",
      options: personOptions(people, String(values.owner_id || ""), "No owner"),
      error: errors.owner_id,
      help: "The owner gets the daily coverage-gap email once email is turned on.",
    })}
    ${field({ label: "Description", name: "description", value: values.description, textarea: true, maxlength: 5000 })}
    ${creating ? `${field({
      label: "Volunteer spot",
      name: "slot_role",
      value: values.slot_role || (values.kind === "shift" ? "Office coverage" : ""),
      maxlength: 80,
      help: "Office shifts start with an Office coverage spot. Leave this blank to add spots later.",
    })}
    ${field({ label: "People needed", name: "slot_needed", type: "number", value: values.slot_needed || "1", min: 1, max: 100, error: errors.slot_needed })}
    ${field({ label: "Hours for this spot", name: "slot_hours", type: "number", value: values.slot_hours || "", min: 0.25, max: 24, step: "0.25", error: errors.slot_hours, help: "Optional. If blank, hours use the start and end times." })}` : ""}
    <div class="actions">${submit(creating ? "Create" : "Save")}</div>
  </form>`;
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request }} ctx
 */
export async function eventCreate(ctx) {
  const people = await listPeople(ctx.db);
  const preset = ctx.url.searchParams.get("kind") || "event";
  if (ctx.request.method === "GET") {
    const body = `<h1>Add to the calendar</h1><div class="card">${eventFields({ kind: EVENT_KINDS.some(([value]) => value === preset) ? preset : "event", slot_needed: "1" }, {}, people, "/admin/events", true)}</div>`;
    return page({ title: "Add to the calendar", session: ctx.session, path: ctx.path, body });
  }
  const input = readEvent(await readForm(ctx.request));
  if (input.kind === "shift" && !input.slot_role) input.slot_role = "Office coverage";
  const errors = validateEvent(input, true);
  if (input.owner_id && !errors.owner_id) {
    const owner = await getPerson(ctx.db, input.owner_id);
    if (!owner) errors.owner_id = "Choose an owner from the list.";
  }
  if (Object.keys(errors).length) {
    return page({
      title: "Add to the calendar",
      session: ctx.session,
      path: ctx.path,
      status: 400,
      body: `<h1>Add to the calendar</h1><div class="card">${eventFields(input, errors, people, "/admin/events", true)}</div>`,
    });
  }
  const created = await createEvent(ctx.db, actorOf(ctx.session), {
    ...input,
    owner_id: input.owner_id || null,
    slot_role: input.slot_role,
    slot_needed: input.slot_needed ? Number(input.slot_needed) : 1,
    slot_hours: input.slot_hours === "" ? null : Number(input.slot_hours),
  });
  return redirect(`/admin/events/${created.event.id}?notice=saved`);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request, env: any }} ctx
 * @param {string} id
 */
export async function eventOne(ctx, id) {
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const event = await getEvent(ctx.db, id);
  if (!event) return notFound(ctx.session, ctx.path);
  const actor = actorOf(ctx.session);
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 40);
    const back = safeEventReturn(formText(form, "return", 80), id);
    if (action === "self-signup") {
      if (!event.struck) await signUpForEvent(ctx.db, id, ctx.session.userId);
      return redirect(`${back}${back.includes("?") ? "&" : "?"}notice=${event.struck ? "forbidden" : "signed_up"}`);
    }
    if (action === "self-cancel") {
      await cancelMyEventSignup(ctx.db, id, ctx.session.userId, ctx.session.name);
      return redirect(`${back}${back.includes("?") ? "&" : "?"}notice=signup_cancelled`);
    }
    if (action === "remove-attendance") {
      if (!hasRole(ctx.session, "admin") && !hasRole(ctx.session, "event_coordinator")) {
        return redirect(`/admin/events/${id}?notice=forbidden`);
      }
      const signupId = formText(form, "signup_id", 40);
      if (isUuid(signupId)) await removeEventSignup(ctx.db, signupId, ctx.session.name);
      return redirect(`/admin/events/${id}?notice=signup_removed`);
    }
    const canEdit = hasRole(ctx.session, "admin") || hasRole(ctx.session, "event_coordinator");
    if (!canEdit) return redirect(`/admin/events/${id}?notice=forbidden`);
    if (!hasRole(ctx.session, "admin") && action !== "save") return redirect(`/admin/events/${id}?notice=forbidden`);
    if (action === "strike") {
      await strikeEvent(ctx.db, actor, id);
      return redirect(`/admin/events/${id}?notice=struck`);
    }
    if (action === "restore") {
      await restoreEvent(ctx.db, actor, id);
      return redirect(`/admin/events/${id}?notice=restored`);
    }
    if (action === "save-minutes") {
      await saveMinutes(ctx.db, actor, id, formBlock(form, "minutes", 20000));
      return redirect(`/admin/events/${id}?notice=minutes`);
    }
    if (action === "add-slot") return addSlot(ctx, event, form, actor);
    if (action === "signup") return addSignup(ctx, event, form, actor);
    if (action === "add-invites") return addInvites(ctx, event, form, actor);
    if (action === "email-invites") return emailInvites(ctx, event);
    const input = readEvent(form);
    const errors = validateEvent(input, false);
    if (input.owner_id && !errors.owner_id && !(await getPerson(ctx.db, input.owner_id))) {
      errors.owner_id = "Choose an owner from the list.";
    }
    if (Object.keys(errors).length) return renderEvent(ctx, { ...event, ...input }, errors, 400);
    await updateEvent(ctx.db, actor, id, { ...input, owner_id: input.owner_id || null });
    return redirect(`/admin/events/${id}?notice=saved`);
  }
  return renderEvent(ctx, event, {}, 200);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL }} ctx
 * @param {string} id
 */
export async function slotOne(ctx, id) {
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const slot = await getSlot(ctx.db, id);
  if (!slot) return notFound(ctx.session, ctx.path);
  const form = await readForm(ctx.request);
  const action = formText(form, "_action", 40);
  const actor = actorOf(ctx.session);
  if (action === "strike") {
    await strikeSlot(ctx.db, actor, id);
    return redirect(`/admin/events/${slot.event_id}?notice=struck`);
  }
  if (action === "restore") {
    await restoreSlot(ctx.db, actor, id);
    return redirect(`/admin/events/${slot.event_id}?notice=restored`);
  }
  const role = formText(form, "role", 80);
  const needed = Number(formText(form, "needed", 4));
  const hoursText = formText(form, "default_hours", 8);
  const hours = hoursText === "" ? null : Number(hoursText);
  if (!role || !Number.isInteger(needed) || needed < 1 || needed > 100 || (hoursText && (!Number.isFinite(hours) || hours <= 0 || hours > 24))) {
    return redirect(`/admin/events/${slot.event_id}?notice=forbidden`);
  }
  await updateSlot(ctx.db, actor, id, { role, needed, default_hours: hours, notes: formBlock(form, "notes", 500) });
  return redirect(`/admin/events/${slot.event_id}?notice=saved`);
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {string} id
 */
export async function signupOne(ctx, id) {
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const signup = await getSignup(ctx.db, id);
  if (!signup) return notFound(ctx.session, ctx.path);
  const slot = await getSlot(ctx.db, signup.slot_id);
  if (!slot) return notFound(ctx.session, ctx.path);
  const form = await readForm(ctx.request);
  const action = formText(form, "_action", 40);
  const actor = actorOf(ctx.session);
  const back = `/admin/events/${slot.event_id}`;
  if (action === "strike") {
    await setSignupStruck(ctx.db, actor, id, true);
    return redirect(`${back}?notice=struck`);
  }
  if (action === "restore") {
    await setSignupStruck(ctx.db, actor, id, false);
    return redirect(`${back}?notice=restored`);
  }
  if (action === "complete") {
    const result = await ensureHoursForSignup(ctx.db, actor, id, { force: true });
    const notice = result.created || result.existed ? "completed" : "completed_no_hours";
    return redirect(`${back}?notice=${notice}`);
  }
  return redirect(back);
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {string} id
 */
export async function inviteOne(ctx, id) {
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const invite = await getInvite(ctx.db, id);
  if (!invite) return notFound(ctx.session, ctx.path);
  const form = await readForm(ctx.request);
  const action = formText(form, "_action", 40);
  const actor = actorOf(ctx.session);
  const back = `/admin/events/${invite.event_id}`;
  if (action === "strike") {
    await strikeInvite(ctx.db, actor, id);
    return redirect(`${back}?notice=struck`);
  }
  if (action === "restore") {
    await restoreInvite(ctx.db, actor, id);
    return redirect(`${back}?notice=restored`);
  }
  const response = formText(form, "response", 10);
  if (!RSVP_RESPONSES.some(([value]) => value === response)) return redirect(back);
  await setInviteResponse(ctx.db, actor, id, response);
  return redirect(`${back}?notice=saved`);
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {any} event
 * @param {FormData} form
 * @param {{ name: string, userId: string }} actor
 */
async function addSlot(ctx, event, form, actor) {
  const role = formText(form, "role", 80);
  const needed = Number(formText(form, "needed", 4) || "1");
  const hoursText = formText(form, "default_hours", 8);
  const hours = hoursText === "" ? null : Number(hoursText);
  if (!role || !Number.isInteger(needed) || needed < 1 || needed > 100 || (hoursText && (!Number.isFinite(hours) || hours <= 0 || hours > 24))) {
    return renderEvent(ctx, event, {}, 400, { slotError: "Enter a role and a number of people from 1 to 100." });
  }
  await createSlot(ctx.db, actor, { event_id: event.id, role, needed, default_hours: hours, notes: "" });
  return redirect(`/admin/events/${event.id}?notice=saved`);
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {any} event
 * @param {FormData} form
 * @param {{ name: string, userId: string }} actor
 */
async function addSignup(ctx, event, form, actor) {
  const slotId = formText(form, "slot_id", 40);
  const personId = formText(form, "person_id", 40);
  const slot = isUuid(slotId) ? await getSlot(ctx.db, slotId) : null;
  const person = isUuid(personId) ? await getPerson(ctx.db, personId) : null;
  if (!slot || slot.event_id !== event.id || !person) {
    return renderEvent(ctx, event, {}, 400, { signupError: "Choose a spot and a person." });
  }
  const result = await createSignup(ctx.db, actor, { slot_id: slotId, person_id: personId });
  if (!result.ok) return redirect(`/admin/events/${event.id}?notice=already`);
  return redirect(`/admin/events/${event.id}?notice=signed_up`);
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {any} event
 * @param {FormData} form
 * @param {{ name: string, userId: string }} actor
 */
async function addInvites(ctx, event, form, actor) {
  const ids = formList(form, "person_id").filter((id) => isUuid(id));
  if (!ids.length) return renderEvent(ctx, event, {}, 400, { inviteError: "Choose at least one person." });
  for (const personId of ids) {
    const person = await getPerson(ctx.db, personId);
    if (person) await createInvite(ctx.db, actor, event.id, personId);
  }
  return redirect(`/admin/events/${event.id}?notice=invited`);
}

/**
 * @param {{ db: D1Database, env: any, url: URL, session: any }} ctx
 * @param {any} event
 */
async function emailInvites(ctx, event) {
  if (!(await emailsEnabled(ctx.db))) return redirect(`/admin/events/${event.id}?notice=emails_off`);
  const invites = await listInvites(ctx.db, event.id);
  let sent = 0;
  let failed = 0;
  let eligible = 0;
  for (const invite of invites) {
    if (invite.struck) continue;
    const email = String(invite.person_email || "").trim();
    if (!EMAIL_RE.test(email)) continue;
    eligible += 1;
    const token = await signRsvpToken(ctx.env.ADMIN_SESSION_SECRET || "", invite.id);
    const link = `${ctx.url.origin}/rsvp?token=${encodeURIComponent(token)}`;
    const subject = `[bastropctygop.com] Please RSVP: ${event.title}`;
    const body = [
      `Hello ${invite.person_name},`,
      "",
      `You are invited to ${event.title} on ${formatRange(event.starts_at, event.ends_at)}.`,
      event.location ? `Where: ${event.location}` : null,
      "",
      `Please respond: ${link}`,
      "",
      "Bastrop County Republican Party",
    ].filter((line) => line !== null).join("\n");
    const result = await sendAdminEmail(ctx.env, ctx.db, { to: email, subject, message: body });
    const now = new Date().toISOString();
    await logNotification(ctx.db, {
      kind: "rsvp_invite",
      dedupeKey: `rsvp_manual:${invite.id}:${now}`,
      email,
      personId: invite.person_id,
      subject,
      body,
      status: result.sent ? "sent" : "failed",
      detail: result.sent ? "" : result.reason || "",
    });
    if (result.sent) sent += 1;
    else failed += 1;
  }
  if (!eligible) return redirect(`/admin/events/${event.id}?notice=rsvp_none`);
  return redirect(`/admin/events/${event.id}?notice=${failed ? "mail_failed" : "rsvp_sent"}`);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, env: any }} ctx
 * @param {any} event
 * @param {Record<string, string>} errors
 * @param {number} status
 * @param {{ slotError?: string, signupError?: string, inviteError?: string }} [extra]
 */
/**
 * @param {string} value
 * @param {string} eventId
 */
function safeEventReturn(value, eventId) {
  if (value === "/admin/calendar" || value.startsWith("/admin/calendar?")) return value.split("#")[0];
  return `/admin/events/${eventId}`;
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {{ id: string, struck?: number }} event
 */
async function attendanceBlock(ctx, event) {
  const rows = await listEventAttendance(ctx.db, event.id);
  const canRemove = hasRole(ctx.session, "admin") || hasRole(ctx.session, "event_coordinator");
  const list = rows.length
    ? `<ul>${rows.map((row) => `<li>${esc(row.display_name)} <span class="meta">${esc(formatStamp(row.created_at))}</span>
        ${canRemove ? `<form method="post" action="/admin/events/${esc(event.id)}">${hidden("_action", "remove-attendance")}${hidden("signup_id", row.id)}${submit("Remove", "quiet")}</form>` : ""}
      </li>`).join("")}</ul>`
    : empty("Nobody has signed up yet.");
  const buttons = event.struck
    ? ""
    : `<div class="actions">
        <form method="post" action="/admin/events/${esc(event.id)}">${hidden("_action", "self-signup")}${submit("Sign me up")}</form>
        <form method="post" action="/admin/events/${esc(event.id)}">${hidden("_action", "self-cancel")}${submit("Cancel my sign-up", "secondary")}</form>
      </div>`;
  return `<section class="card"><h2>Signed up</h2>${list}${buttons}</section>`;
}

async function renderEvent(ctx, event, errors, status, extra = {}) {
  const canEdit = hasRole(ctx.session, "admin") || hasRole(ctx.session, "event_coordinator");
  if (!hasRole(ctx.session, "admin") && canEdit) {
    const [people, attendance] = await Promise.all([listPeople(ctx.db), attendanceBlock(ctx, event)]);
    const body = `
      <p class="meta"><a href="/admin/calendar">Calendar</a> · ${esc(kindLabel(event.kind))} · ${esc(formatRange(event.starts_at, event.ends_at))}</p>
      <h1 class="${event.struck ? "struck" : ""}">${esc(event.title)}</h1>
      <div class="card">${eventFields(event, errors, people, `/admin/events/${event.id}`, false)}</div>
      ${attendance}
      <p><a href="/admin/history/events/${esc(event.id)}">History</a></p>`;
    return page({
      title: event.title,
      session: ctx.session,
      path: ctx.path,
      notice: ctx.url.searchParams.get("notice"),
      status,
      body,
    });
  }
  if (!canEdit) {
    const attendance = await attendanceBlock(ctx, event);
    const body = `
      <p class="meta">${esc(kindLabel(event.kind))} · ${esc(formatRange(event.starts_at, event.ends_at))}</p>
      <h1 class="${event.struck ? "struck" : ""}">${esc(event.title)}</h1>
      ${event.location ? `<p>${esc(event.location)}</p>` : ""}
      ${event.description ? `<p>${esc(event.description)}</p>` : ""}
      ${attendance}`;
    return page({
      title: event.title,
      session: ctx.session,
      path: ctx.path,
      notice: ctx.url.searchParams.get("notice"),
      status,
      body,
    });
  }
  const [people, slots, signups, invites] = await Promise.all([
    listPeople(ctx.db),
    listSlotsForEvent(ctx.db, event.id),
    listSignupsForEvent(ctx.db, event.id),
    event.kind === "meeting" ? listInvites(ctx.db, event.id) : Promise.resolve([]),
  ]);
  const signupsBySlot = new Map();
  for (const signup of signups) {
    if (!signupsBySlot.has(signup.slot_id)) signupsBySlot.set(signup.slot_id, []);
    signupsBySlot.get(signup.slot_id).push(signup);
  }
  const open = slots.filter((slot) => !slot.struck && Number(slot.filled) < Number(slot.needed));
  const coverage = open.length
    ? `<p class="gap">Coverage gap: ${open.map((slot) => `${esc(slot.role)} ${esc(slot.filled)} of ${esc(slot.needed)}`).join("; ")}</p>`
    : `<p class="ok">All volunteer spots are filled.</p>`;
  const publicRemove = event.kind === "event" || event.kind === "meeting"
    ? "Remove this event? It stays on the calendar, crossed out, and can be restored. It will come off the public site, and the linked event request is removed too."
    : undefined;
  const strike = event.struck
    ? `<form method="post" action="/admin/events/${esc(event.id)}">${hidden("_action", "restore")}${submit("Restore", "secondary")}</form>`
    : removeControl(`/admin/events/${event.id}`, publicRemove);
  const slotBlocks = slots.map((slot) => {
    const names = (signupsBySlot.get(slot.id) || []).map((signup) => `<li class="${signup.struck ? "struck" : ""}">
      ${esc(signup.person_name)} · ${esc(signup.status === "completed" ? "Complete" : "Signed up")}
      <form method="post" action="/admin/signups/${esc(signup.id)}" class="actions">
        ${hidden("_action", "complete")}${submit("Mark complete", "secondary")}
      </form>
      ${signup.struck
        ? `<form method="post" action="/admin/signups/${esc(signup.id)}">${hidden("_action", "restore")}${submit("Restore signup", "quiet")}</form>`
        : removeControl(`/admin/signups/${signup.id}`)}
    </li>`).join("");
    return `<div class="card ${slot.struck ? "struck" : ""}">
      <h2>${esc(slot.role)}</h2>
      <p class="${Number(slot.filled) < Number(slot.needed) && !slot.struck ? "gap" : "ok"}">${esc(slot.filled)} of ${esc(slot.needed)} filled</p>
      <form method="post" action="/admin/slots/${esc(slot.id)}" class="actions">
        ${hidden("_action", "save")}
        <input name="role" value="${esc(slot.role)}" maxlength="80" aria-label="Spot role">
        <input name="needed" type="number" min="1" max="100" value="${esc(slot.needed)}" aria-label="People needed">
        <input name="default_hours" type="number" min="0.25" max="24" step="0.25" value="${esc(slot.default_hours ?? "")}" aria-label="Default hours" placeholder="Hours">
        ${submit("Update spot", "secondary")}
      </form>
      ${slot.struck
        ? `<form method="post" action="/admin/slots/${esc(slot.id)}">${hidden("_action", "restore")}${submit("Restore spot", "quiet")}</form>`
        : removeControl(`/admin/slots/${slot.id}`)}
      ${names ? `<ul>${names}</ul>` : empty("Nobody is signed up.")}
      <form method="post" action="/admin/events/${esc(event.id)}">
        ${hidden("_action", "signup")}
        ${hidden("slot_id", slot.id)}
        ${field({ label: "Sign someone up", name: "person_id", value: "", options: personOptions(people, "", "Choose a person") })}
        ${submit("Sign up")}
      </form>
    </div>`;
  }).join("");

  let meeting = "";
  if (event.kind === "meeting") {
    const secret = ctx.env.ADMIN_SESSION_SECRET || "";
    const inviteRows = await Promise.all(invites.map(async (invite) => {
      let link = "";
      if (secret && !invite.struck) {
        const token = await signRsvpToken(secret, invite.id);
        link = `${ctx.url.origin}/rsvp?token=${encodeURIComponent(token)}`;
      }
      return `<li class="${invite.struck ? "struck" : ""}">
        ${esc(invite.person_name)} · ${esc(responseLabel(invite.response))}
        ${invite.person_email ? `<span class="meta">${esc(invite.person_email)}</span>` : ""}
        ${link ? `<br><a href="${esc(link)}">RSVP link</a>` : ""}
        <form method="post" action="/admin/invites/${esc(invite.id)}" class="actions">
          ${hidden("_action", "response")}
          ${field({ label: "Response", name: "response", value: invite.response, options: RSVP_RESPONSES.map(([value, label]) => ({ value, label })) })}
          ${submit("Save response", "secondary")}
        </form>
        ${invite.struck
          ? `<form method="post" action="/admin/invites/${esc(invite.id)}">${hidden("_action", "restore")}${submit("Restore invitation", "quiet")}</form>`
          : removeControl(`/admin/invites/${invite.id}`)}
      </li>`;
    }));
    const choices = people.filter((person) => !person.struck).map((person) => `<label class="check"><input type="checkbox" name="person_id" value="${esc(person.id)}"> ${esc(person.name)}</label>`).join("");
    meeting = `<section class="card"><h2>Minutes</h2>
      <form method="post" action="/admin/events/${esc(event.id)}">
        ${hidden("_action", "save-minutes")}
        ${field({ label: "Minutes", name: "minutes", value: event.minutes, textarea: true, maxlength: 20000 })}
        ${submit("Save minutes")}
      </form>
    </section>
    <section class="card"><h2>Invitations</h2>
      ${extra.inviteError ? `<p class="error">${esc(extra.inviteError)}</p>` : ""}
      ${inviteRows.length ? `<ul>${inviteRows.join("")}</ul>` : empty("Nobody has been invited.")}
      <form method="post" action="/admin/events/${esc(event.id)}">
        ${hidden("_action", "add-invites")}
        ${choices || empty("Add people before sending invitations.")}
        <div class="actions">${submit("Invite selected")}</div>
      </form>
      <form method="post" action="/admin/events/${esc(event.id)}">
        ${hidden("_action", "email-invites")}
        ${submit("Email RSVP links", "secondary")}
      </form>
      <p class="help">Email sends only when the switch on Settings is on. The link itself works either way.</p>
    </section>`;
  }

  const attendance = await attendanceBlock(ctx, event);
  const body = `
    <p class="meta">${esc(kindLabel(event.kind))} · ${esc(formatRange(event.starts_at, event.ends_at))}</p>
    <h1 class="${event.struck ? "struck" : ""}">${esc(event.title)}</h1>
    ${attendance}
    <p class="actions"><a href="/admin/history/events/${esc(event.id)}">History</a> <a href="/admin/coverage">Coverage</a> ${strike}</p>
    ${event.struck ? removedNote(event.struck_by, event.struck_at ? formatStamp(event.struck_at) : "") : ""}
    <div class="card">${coverage}${eventFields(event, errors, people, `/admin/events/${event.id}`, false)}</div>
    <h2>Volunteer spots</h2>
    ${extra.slotError ? `<p class="error">${esc(extra.slotError)}</p>` : ""}
    ${extra.signupError ? `<p class="error">${esc(extra.signupError)}</p>` : ""}
    ${slotBlocks || empty("No spots yet.")}
    <form method="post" action="/admin/events/${esc(event.id)}" class="card">
      ${hidden("_action", "add-slot")}
      <h2>Add a spot</h2>
      ${field({ label: "Role", name: "role", value: "", maxlength: 80 })}
      ${field({ label: "People needed", name: "needed", type: "number", value: "1", min: 1, max: 100 })}
      ${field({ label: "Hours", name: "default_hours", type: "number", value: "", min: 0.25, max: 24, step: "0.25", help: "Optional. Otherwise hours use the event length." })}
      ${submit("Add spot")}
    </form>
    ${meeting}`;
  return page({
    title: event.title,
    session: ctx.session,
    path: ctx.path,
    notice: ctx.url.searchParams.get("notice"),
    status,
    body,
  });
}
