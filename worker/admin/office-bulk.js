/**
 * Recurring office shifts, copy-last-month, and bulk remove.
 */
import {
  createOfficeShiftsBulk,
  listEventsBetween,
  listPeople,
  listSlotsBetween,
  strikeOfficeShiftsBulk,
} from "./data.js";
import {
  DEFAULT_SHIFT_TITLE,
  OFFICE_LOCATION,
  WEEKDAY_LABELS,
  markExistingOverlaps,
  monthBounds,
  monthOffsetBounds,
  overlappingRowPair,
  planCopiedShifts,
  planRecurringShifts,
  rangeLength,
} from "./office-schedule.js";
import { empty, esc, field, hidden, page, personOptions, submit } from "./html.js";
import { formBlock, formList, formText, isUuid, redirect } from "./http.js";
import { hasRole } from "./roles.js";
import { addMonths, chicagoParts, formatMonth, formatRange, isDay } from "./time.js";

/**
 * @param {{ roleIds?: string[], roleId?: string }} session
 */
export function canManageOfficeShifts(session) {
  return hasRole(session, "admin") || hasRole(session, "event_coordinator");
}

/**
 * @param {string} value
 */
function isTime(value) {
  return /^\d{2}:\d{2}$/.test(value) && Number(value.slice(0, 2)) <= 23 && Number(value.slice(3, 5)) <= 59;
}

/**
 * @param {FormData} form
 */
function readShared(form) {
  return {
    title: formText(form, "title", 160) || DEFAULT_SHIFT_TITLE,
    location: formText(form, "location", 200) || OFFICE_LOCATION,
    owner_id: formText(form, "owner_id", 40),
    description: formBlock(form, "description", 5000),
  };
}

/**
 * @param {FormData} form
 */
function readWeekdays(form) {
  /** @type {Record<number, Array<{ start: string, end: string, needed: number }>>} */
  const days = {};
  /** @type {Record<string, string>} */
  const errors = {};
  for (const value of formList(form, "weekday")) {
    const index = Number(value);
    if (!Number.isInteger(index) || index < 0 || index > 6) continue;
    const count = Math.max(1, Number(formText(form, `rowcount_${index}`, 3) || "1"));
    /** @type {Array<{ start: string, end: string, needed: number }>} */
    const rows = [];
    for (let row = 0; row < count; row += 1) {
      const start = formText(form, `start_${index}_${row}`, 5);
      const end = formText(form, `end_${index}_${row}`, 5);
      const needed = Number(formText(form, `needed_${index}_${row}`, 4) || "1");
      if (!isTime(start) || !isTime(end) || end <= start) {
        errors[`day_${index}`] = `${WEEKDAY_LABELS[index]} needs a start and a later end time on every shift.`;
        break;
      }
      if (!Number.isInteger(needed) || needed < 1 || needed > 100) {
        errors[`day_${index}`] = `${WEEKDAY_LABELS[index]} needs 1 to 100 people on every shift.`;
        break;
      }
      rows.push({ start, end, needed });
    }
    if (errors[`day_${index}`]) continue;
    const clash = overlappingRowPair(rows);
    if (clash) {
      errors[`day_${index}`] = `${WEEKDAY_LABELS[index]} shifts overlap. Back-to-back times such as 10:00–14:00 and 14:00–18:00 are allowed.`;
      continue;
    }
    days[index] = rows;
  }
  if (!Object.keys(days).length && !Object.keys(errors).length) errors.weekday = "Choose at least one day of the week.";
  return { days, errors };
}

/**
 * @param {D1Database} db
 * @param {string} start
 * @param {string} end
 */
async function existingShifts(db, start, end) {
  return (await listEventsBetween(db, `${start}T00:00`, `${end}T23:59`)).filter((event) => event.kind === "shift");
}

/**
 * @param {any[]} rows
 * @param {{ title?: string, location?: string, description?: string, owner_id?: string | null }} shared
 */
function previewTable(rows, shared) {
  if (!rows.length) return empty("No shifts match that range.");
  return `<table class="stack"><thead><tr><th>When</th><th>Title</th><th>People</th><th>Status</th></tr></thead><tbody>${rows.map((row) => `<tr>
    <td data-label="When">${esc(formatRange(row.starts_at, row.ends_at))}</td>
    <td data-label="Title">${esc(row.title || shared.title || DEFAULT_SHIFT_TITLE)}</td>
    <td data-label="People">${esc(row.needed || 1)}</td>
    <td data-label="Status">${row.skip ? `<span class="gap">${esc(row.skipped || "Skipped")}</span>` : "Will create"}</td>
  </tr>`).join("")}</tbody></table>`;
}

/**
 * @param {Record<string, string>} values
 */
function hiddenFields(values) {
  const weekdays = [0, 1, 2, 3, 4, 5, 6]
    .filter((index) => values[`weekday_${index}`] === "1")
    .map((index) => hidden("weekday", String(index)))
    .join("");
  const rest = Object.entries(values)
    .filter(([name]) => !name.startsWith("weekday_"))
    .map(([name, value]) => hidden(name, value))
    .join("");
  return `${weekdays}${rest}`;
}

/**
 * @param {FormData} form
 */
function formSnapshot(form) {
  /** @type {Record<string, string>} */
  const values = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string" && key !== "_action" && key !== "weekday") values[key] = value;
  }
  for (const value of formList(form, "weekday")) values[`weekday_${value}`] = "1";
  return values;
}

/**
 * @param {{ db: D1Database, session: any, path: string }} ctx
 * @param {FormData} form
 * @param {string} action
 */
async function previewRecurring(ctx, form, action) {
  const start = formText(form, "start_date", 10);
  const end = formText(form, "end_date", 10);
  const shared = readShared(form);
  const weekdays = readWeekdays(form);
  /** @type {Record<string, string>} */
  const errors = { ...weekdays.errors };
  if (!isDay(start) || !isDay(end) || end < start) errors.range = "Enter a start date and an end date.";
  else if (rangeLength(start, end) > 62) errors.range = "Choose a range of 62 days or fewer.";
  if (shared.owner_id && !isUuid(shared.owner_id)) errors.owner_id = "Choose an owner from the list.";
  if (Object.keys(errors).length) {
    return officeFormsPage(ctx, { errors, values: formSnapshot(form) });
  }
  const planned = markExistingOverlaps(
    planRecurringShifts({ start, end, days: weekdays.days }).map((row) => ({ ...row, ...shared, needed: row.needed })),
    await existingShifts(ctx.db, start, end),
  );
  const createCount = planned.filter((row) => !row.skip).length;
  const skipCount = planned.filter((row) => row.skip).length;
  const body = `
    <h1>Preview recurring shifts</h1>
    <p class="meta">${esc(createCount)} will be created. ${esc(skipCount)} will be skipped.</p>
    <div class="card">${previewTable(planned, shared)}</div>
    <form method="post" action="/admin/office" class="card">
      ${hiddenFields(formSnapshot(form))}
      ${hidden("_action", action)}
      <div class="actions">${submit("Create shifts")}<a class="button secondary" href="/admin/office">Cancel</a></div>
    </form>`;
  return page({ title: "Preview recurring shifts", session: ctx.session, path: ctx.path, body });
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {FormData} form
 */
async function createRecurring(ctx, form) {
  const start = formText(form, "start_date", 10);
  const end = formText(form, "end_date", 10);
  const shared = readShared(form);
  const weekdays = readWeekdays(form);
  if (!isDay(start) || !isDay(end) || end < start || Object.keys(weekdays.errors).length) {
    return officeFormsPage(ctx, { errors: weekdays.errors, values: formSnapshot(form) });
  }
  const planned = markExistingOverlaps(
    planRecurringShifts({ start, end, days: weekdays.days }).map((row) => ({ ...row, ...shared })),
    await existingShifts(ctx.db, start, end),
  );
  const create = planned.filter((row) => !row.skip);
  await createOfficeShiftsBulk(
    ctx.db,
    { name: ctx.session.name, userId: ctx.session.userId },
    create.map((row) => ({
      title: shared.title,
      description: shared.description,
      location: shared.location,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      owner_id: shared.owner_id || null,
      needed: row.needed,
    })),
  );
  const skipped = planned.length - create.length;
  return redirect(`/admin/office?created=${create.length}&skipped=${skipped}`);
}

/**
 * @param {D1Database} db
 * @param {string} sourceYm
 */
async function sourceMonthShifts(db, sourceYm) {
  const bounds = monthBounds(sourceYm);
  const events = (await existingShifts(db, bounds.start, bounds.end)).filter((event) => !event.struck);
  const slots = await listSlotsBetween(db, `${bounds.start}T00:00`, `${bounds.end}T23:59`);
  return events.map((event) => {
    const spot = slots.find((slot) => slot.event_id === event.id && !slot.struck) || slots.find((slot) => slot.event_id === event.id);
    return { ...event, needed: Number(spot?.needed) || 1 };
  });
}

/**
 * @param {{ db: D1Database, session: any, path: string }} ctx
 * @param {FormData} form
 * @param {string} action
 */
async function previewCopy(ctx, form, action) {
  const targetYm = formText(form, "target_month", 7);
  if (!/^\d{4}-\d{2}$/.test(targetYm) || !isDay(`${targetYm}-01`)) {
    return officeFormsPage(ctx, { errors: { target_month: "Choose the month to copy into." }, values: formSnapshot(form) });
  }
  const sourceYm = addMonths(`${targetYm}-01`, -1).slice(0, 7);
  const bounds = monthBounds(targetYm);
  const planned = markExistingOverlaps(
    planCopiedShifts(await sourceMonthShifts(ctx.db, sourceYm), targetYm),
    await existingShifts(ctx.db, bounds.start, bounds.end),
  );
  const createCount = planned.filter((row) => !row.skip).length;
  const skipCount = planned.filter((row) => row.skip).length;
  const body = `
    <h1>Preview copy from ${esc(formatMonth(sourceYm))}</h1>
    <p class="meta">Copying into ${esc(formatMonth(targetYm))}. ${esc(createCount)} will be created. ${esc(skipCount)} will be skipped. Sign-ups are not copied.</p>
    <div class="card">${previewTable(planned, {})}</div>
    <form method="post" action="/admin/office" class="card">
      ${hidden("target_month", targetYm)}
      ${hidden("_action", action)}
      <div class="actions">${submit("Copy shifts")}<a class="button secondary" href="/admin/office">Cancel</a></div>
    </form>`;
  return page({ title: "Preview copied shifts", session: ctx.session, path: ctx.path, body });
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {FormData} form
 */
async function createCopy(ctx, form) {
  const targetYm = formText(form, "target_month", 7);
  if (!/^\d{4}-\d{2}$/.test(targetYm) || !isDay(`${targetYm}-01`)) return redirect("/admin/office?notice=forbidden");
  const sourceYm = addMonths(`${targetYm}-01`, -1).slice(0, 7);
  const bounds = monthBounds(targetYm);
  const planned = markExistingOverlaps(
    planCopiedShifts(await sourceMonthShifts(ctx.db, sourceYm), targetYm),
    await existingShifts(ctx.db, bounds.start, bounds.end),
  );
  const create = planned.filter((row) => !row.skip && row.ends_at.length === 16);
  await createOfficeShiftsBulk(
    ctx.db,
    { name: ctx.session.name, userId: ctx.session.userId },
    create.map((row) => ({
      title: row.title,
      description: row.description,
      location: row.location,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      owner_id: row.owner_id,
      needed: row.needed,
    })),
  );
  return redirect(`/admin/office?created=${create.length}&skipped=${planned.length - create.length}`);
}

/**
 * @param {{ db: D1Database, session: any, path: string }} ctx
 * @param {FormData} form
 * @param {boolean} confirm
 */
async function previewRemove(ctx, form, confirm) {
  const start = formText(form, "start_date", 10);
  const end = formText(form, "end_date", 10);
  if (!isDay(start) || !isDay(end) || end < start) {
    return officeFormsPage(ctx, { errors: { range: "Enter a start date and an end date." }, values: formSnapshot(form) });
  }
  const rows = (await existingShifts(ctx.db, start, end)).filter((event) => !event.struck);
  if (confirm) {
    const removed = await strikeOfficeShiftsBulk(
      ctx.db,
      { name: ctx.session.name, userId: ctx.session.userId },
      rows.map((row) => row.id),
    );
    return redirect(`/admin/office?removed=${removed}`);
  }
  const body = `
    <h1>Preview remove shifts</h1>
    <p class="meta">${esc(rows.length)} office shifts in this range will be removed. They stay in History and can be restored.</p>
    <div class="card">${rows.length ? `<ul>${rows.map((row) => `<li>${esc(row.title)} · ${esc(formatRange(row.starts_at, row.ends_at))}</li>`).join("")}</ul>` : empty("No office shifts in that range.")}</div>
    <form method="post" action="/admin/office" class="card" data-confirm="Remove these office shifts? They stay visible, crossed out, and can be restored.">
      ${hidden("start_date", start)}
      ${hidden("end_date", end)}
      ${hidden("_action", "remove-range")}
      <div class="actions">${submit("Remove shifts", "quiet")}<a class="button secondary" href="/admin/office">Cancel</a></div>
    </form>`;
  return page({ title: "Preview remove shifts", session: ctx.session, path: ctx.path, body });
}

/**
 * @param {{ db: D1Database, session: any, path: string, request: Request }} ctx
 * @param {FormData} form
 */
export async function handleOfficeBulk(ctx, form) {
  const action = formText(form, "_action", 40);
  if (!action || action === "signup") return null;
  if (!canManageOfficeShifts(ctx.session)) return redirect("/admin/office?notice=forbidden");
  if (action === "preview-recurring") return previewRecurring(ctx, form, "create-recurring");
  if (action === "create-recurring") return createRecurring(ctx, form);
  if (action === "preview-copy") return previewCopy(ctx, form, "create-copy");
  if (action === "create-copy") return createCopy(ctx, form);
  if (action === "preview-remove" || action === "remove-range") {
    if (!hasRole(ctx.session, "admin")) return redirect("/admin/office?notice=forbidden");
    return previewRemove(ctx, form, action === "remove-range");
  }
  return null;
}

/**
 * @param {{ db: D1Database, session: any, path: string }} ctx
 * @param {{ errors?: Record<string, string>, values?: Record<string, string> }} [state]
 */
export async function officeFormsPage(ctx, state = {}) {
  const forms = await officeScheduleForms(ctx, state);
  return page({
    title: "Office calendar",
    session: ctx.session,
    path: ctx.path,
    status: 400,
    body: `<h1>Office calendar</h1>${forms}<p><a href="/admin/office">Back to the office calendar</a></p>`,
  });
}

/**
 * @param {{ db: D1Database, session: any }} ctx
 * @param {{ errors?: Record<string, string>, values?: Record<string, string> }} [state]
 */
export async function officeScheduleForms(ctx, state = {}) {
  if (!canManageOfficeShifts(ctx.session)) return "";
  const parts = chicagoParts();
  const next = monthOffsetBounds(parts.day, 1);
  const current = monthOffsetBounds(parts.day, 0);
  const values = state.values || {};
  const errors = state.errors || {};
  const people = await listPeople(ctx.db);
  const start = values.start_date || next.start;
  const end = values.end_date || next.end;
  const dayRows = WEEKDAY_LABELS.map((label, index) => {
    const checked = Object.keys(values).length ? formListFromValues(values, index) : index === 2 || index === 6;
    const defaults = index === 6 ? { start: "10:00", end: "14:00" } : { start: "15:00", end: "19:00" };
    const count = Math.max(1, Number(values[`rowcount_${index}`] || "1"));
    const slots = Array.from({ length: count }, (_, row) => shiftSlotHtml(index, row, values, defaults)).join("");
    return `<div class="shift-day" data-weekday="${index}">
      <label class="check"><input type="checkbox" name="weekday" value="${index}"${checked ? " checked" : ""}> ${label}</label>
      <input type="hidden" name="rowcount_${index}" value="${count}">
      <div class="shift-slots">${slots}</div>
      <div class="actions">
        <button type="button" class="secondary add-slot">+ Add another shift</button>
      </div>
      ${errors[`day_${index}`] ? `<p class="error">${esc(errors[`day_${index}`])}</p>` : ""}
    </div>`;
  }).join("");
  const removeForm = hasRole(ctx.session, "admin")
    ? `<form method="post" action="/admin/office" class="card">
        ${hidden("_action", "preview-remove")}
        <h2>Remove shifts in range</h2>
        <p class="meta">Admin only. This uses the normal Remove action, so the shifts stay restorable.</p>
        ${field({ label: "Start date", name: "start_date", type: "date", value: current.start, required: true })}
        ${field({ label: "End date", name: "end_date", type: "date", value: current.end, required: true })}
        <div class="actions">
          <button type="button" class="secondary" data-month-pick="0">This month</button>
          <button type="button" class="secondary" data-month-pick="1">Next month</button>
          ${submit("Preview remove", "quiet")}
        </div>
      </form>`
    : "";
  return `
    <form method="post" action="/admin/office" class="card">
      ${hidden("_action", "preview-recurring")}
      <h2>Add recurring shifts</h2>
      <p class="meta">Times are Central. Preview lists every shift before anything is created.</p>
      ${errors.range ? `<p class="error">${esc(errors.range)}</p>` : ""}
      ${field({ label: "Start date", name: "start_date", type: "date", value: start, required: true })}
      ${field({ label: "End date", name: "end_date", type: "date", value: end, required: true })}
      <div class="actions">
        <button type="button" class="secondary" data-month-pick="0">This month</button>
        <button type="button" class="secondary" data-month-pick="1">Next month</button>
      </div>
      ${errors.weekday ? `<p class="error">${esc(errors.weekday)}</p>` : ""}
      <p class="meta">Each checked day can have more than one shift. Back-to-back times are allowed. Overlapping times are not.</p>
      <p class="actions"><button type="button" class="secondary" data-copy-saturday>Copy Saturday’s shifts to checked days</button></p>
      ${dayRows}
      ${field({ label: "Title", name: "title", value: values.title || DEFAULT_SHIFT_TITLE, maxlength: 160 })}
      ${field({ label: "Location", name: "location", value: values.location || OFFICE_LOCATION, maxlength: 200 })}
      ${field({ label: "Owner", name: "owner_id", value: values.owner_id || "", options: personOptions(people, values.owner_id || "", "No owner") })}
      ${field({ label: "Description", name: "description", value: values.description || "", textarea: true, maxlength: 5000 })}
      ${submit("Preview shifts")}
    </form>
    <form method="post" action="/admin/office" class="card">
      ${hidden("_action", "preview-copy")}
      <h2>Copy last month</h2>
      <p class="meta">Copies times, title, location, owner, and people needed. Sign-ups are not copied.</p>
      ${field({ label: "Copy into month", name: "target_month", type: "month", value: values.target_month || next.ym, required: true })}
      <div class="actions">
        <button type="button" class="secondary" data-month-pick="0">This month</button>
        <button type="button" class="secondary" data-month-pick="1">Next month</button>
        ${submit("Preview copy")}
      </div>
    </form>
    ${removeForm}`;
}

/**
 * Recurring form can post weekday more than once. Snapshot keeps only the last value,
 * so checked days are recovered from the original form when re-rendering after errors.
 * @param {Record<string, string>} values
 * @param {number} index
 */
function formListFromValues(values, index) {
  return String(values[`weekday_${index}`] || "") === "1";
}

/**
 * @param {number} day
 * @param {number} row
 * @param {Record<string, string>} values
 * @param {{ start: string, end: string }} defaults
 */
function shiftSlotHtml(day, row, values, defaults) {
  return `<div class="shift-slot">
    ${field({ label: "Start", name: `start_${day}_${row}`, type: "time", value: values[`start_${day}_${row}`] || defaults.start })}
    ${field({ label: "End", name: `end_${day}_${row}`, type: "time", value: values[`end_${day}_${row}`] || defaults.end })}
    ${field({ label: "People needed", name: `needed_${day}_${row}`, type: "number", value: values[`needed_${day}_${row}`] || "1", min: 1, max: 100 })}
    <button type="button" class="quiet remove-slot" aria-label="Remove shift">×</button>
  </div>`;
}
