import {
  createHours,
  getHours,
  getPerson,
  listHoursMonth,
  listPeople,
  restoreHours,
  strikeHours,
  syncCompletedHours,
  updateHours,
} from "./data.js";
import { empty, esc, field, hidden, notFound, page, personOptions, removeControl, removedNote, submit } from "./html.js";
import { formBlock, formText, isUuid, readForm, redirect } from "./http.js";
import { chicagoParts, formatMonth, formatStamp, isDay, isMonth, roundHours } from "./time.js";

/**
 * @param {FormData} form
 */
function readHours(form) {
  return {
    person_id: formText(form, "person_id", 40),
    worked_on: formText(form, "worked_on", 10),
    hours: formText(form, "hours", 8),
    note: formBlock(form, "note", 200),
  };
}

/**
 * @param {ReturnType<typeof readHours>} input
 */
function validateHours(input) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!isUuid(input.person_id)) errors.person_id = "Choose a person.";
  if (!isDay(input.worked_on)) errors.worked_on = "Enter the date the hours were worked.";
  const amount = Number(input.hours);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 24) errors.hours = "Enter hours from 0.25 to 24.";
  return errors;
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request }} ctx
 */
export async function hoursPage(ctx) {
  const today = chicagoParts().day;
  const requested = ctx.url.searchParams.get("month") || today.slice(0, 7);
  const month = isMonth(requested) ? requested : today.slice(0, 7);
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 20);
    const postedMonth = formText(form, "month", 7);
    const activeMonth = isMonth(postedMonth) ? postedMonth : month;
    const actor = { name: ctx.session.name, userId: ctx.session.userId };
    if (action === "sync") {
      await syncCompletedHours(ctx.db, actor);
      return redirect(`/admin/hours?month=${activeMonth}&notice=synced`);
    }
    const input = readHours(form);
    const errors = validateHours(input);
    if (!errors.person_id && !(await getPerson(ctx.db, input.person_id))) errors.person_id = "Choose a person.";
    if (Object.keys(errors).length) return renderHours(ctx, month, input, errors, 400);
    await createHours(ctx.db, actor, {
      person_id: input.person_id,
      hours: roundHours(Number(input.hours)),
      worked_on: input.worked_on,
      note: input.note,
      auto: 0,
    });
    return redirect(`/admin/hours?month=${input.worked_on.slice(0, 7)}&notice=hours`);
  }
  return renderHours(ctx, month, { worked_on: today }, {}, 200);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL }} ctx
 * @param {string} month
 * @param {Record<string, unknown>} values
 * @param {Record<string, string>} errors
 * @param {number} status
 */
async function renderHours(ctx, month, values, errors, status) {
  const [rows, people] = await Promise.all([listHoursMonth(ctx.db, month), listPeople(ctx.db)]);
  /** @type {Map<string, { name: string, hours: number }>} */
  const totals = new Map();
  for (const row of rows) {
    if (row.struck) continue;
    const current = totals.get(row.person_id) || { name: row.person_name, hours: 0 };
    current.hours += Number(row.hours) || 0;
    totals.set(row.person_id, current);
  }
  const totalRows = [...totals.values()].sort((a, b) => a.name.localeCompare(b.name));
  const totalHtml = totalRows.length
    ? `<table class="stack"><thead><tr><th>Person</th><th>Hours</th></tr></thead><tbody>${totalRows.map((row) => `<tr><td data-label="Person">${esc(row.name)}</td><td data-label="Hours">${esc(roundHours(row.hours))}</td></tr>`).join("")}</tbody></table>`
    : empty("No hours recorded for this month.");
  const detail = rows.length
    ? `<table class="stack"><thead><tr><th>Person</th><th>Date</th><th>Hours</th><th>Note</th><th></th></tr></thead><tbody>${rows.map((row) => `<tr class="${row.struck ? "struck" : ""}">
        <td data-label="Person">${esc(row.person_name)}</td>
        <td data-label="Date">${esc(row.worked_on)}</td>
        <td data-label="Hours">${esc(row.hours)}</td>
        <td data-label="Note">${esc(row.note || "—")}${row.auto ? ` <span class="badge">From a shift</span>` : ""}</td>
        <td data-label=""><a href="/admin/hours/${esc(row.id)}">Edit</a></td>
      </tr>`).join("")}</tbody></table>`
    : "";
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const body = `
    <h1>Hours</h1>
    <p class="meta">${esc(formatMonth(month))}. Completed shifts and spots can be filled in here, and any row can be edited. Removed rows stay visible, crossed out, and are left out of the totals.</p>
    <p class="actions">
      <a class="button secondary" href="/admin/hours?month=${prev}">Previous</a>
      <a class="button secondary" href="/admin/hours?month=${next}">Next</a>
      <form method="post" action="/admin/hours">${hidden("month", month)}${hidden("_action", "sync")}${submit("Fill in from completed shifts")}</form>
    </p>
    <div class="card"><h2>Monthly totals</h2>${totalHtml}</div>
    <div class="card"><h2>Entries</h2>${detail}</div>
    <form method="post" action="/admin/hours" class="card">
      <h2>Add hours by hand</h2>
      ${hidden("_action", "create")}
      ${field({ label: "Person", name: "person_id", value: values.person_id || "", options: personOptions(people, String(values.person_id || ""), "Choose a person"), error: errors.person_id })}
      ${field({ label: "Date", name: "worked_on", type: "date", value: values.worked_on || "", error: errors.worked_on })}
      ${field({ label: "Hours", name: "hours", type: "number", value: values.hours || "", min: 0.25, max: 24, step: "0.25", error: errors.hours })}
      ${field({ label: "Note", name: "note", value: values.note || "", maxlength: 200 })}
      ${submit("Save hours")}
    </form>`;
  return page({ title: "Hours", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), status, body });
}

/**
 * @param {string} month
 * @param {number} delta
 */
function shiftMonth(month, delta) {
  const [year, monthNumber] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return next.toISOString().slice(0, 7);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request }} ctx
 * @param {string} id
 */
export async function hoursOne(ctx, id) {
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const row = await getHours(ctx.db, id);
  if (!row) return notFound(ctx.session, ctx.path);
  const people = await listPeople(ctx.db);
  const actor = { name: ctx.session.name, userId: ctx.session.userId };
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 20);
    if (action === "strike") {
      await strikeHours(ctx.db, actor, id);
      return redirect(`/admin/hours/${id}?notice=struck`);
    }
    if (action === "restore") {
      await restoreHours(ctx.db, actor, id);
      return redirect(`/admin/hours/${id}?notice=restored`);
    }
    const input = readHours(form);
    const errors = validateHours(input);
    if (!errors.person_id && !(await getPerson(ctx.db, input.person_id))) errors.person_id = "Choose a person.";
    if (Object.keys(errors).length) return renderHour(ctx, row, people, input, errors, 400);
    await updateHours(ctx.db, actor, id, input);
    return redirect(`/admin/hours/${id}?notice=hours`);
  }
  return renderHour(ctx, row, people, row, {}, 200);
}

/**
 * @param {{ session: any, path: string, url: URL }} ctx
 * @param {any} row
 * @param {any[]} people
 * @param {Record<string, unknown>} values
 * @param {Record<string, string>} errors
 * @param {number} status
 */
function renderHour(ctx, row, people, values, errors, status) {
  const strike = row.struck
    ? `<form method="post" action="/admin/hours/${esc(row.id)}">${hidden("_action", "restore")}${submit("Restore", "secondary")}</form>`
    : removeControl(`/admin/hours/${row.id}`);
  const body = `
    <h1 class="${row.struck ? "struck" : ""}">Hours for ${esc(row.person_name)}</h1>
    <p class="actions"><a href="/admin/hours?month=${esc(String(row.worked_on).slice(0, 7))}">Back to ${esc(formatMonth(String(row.worked_on).slice(0, 7)))}</a> <a href="/admin/history/hours/${esc(row.id)}">History</a> ${strike}</p>
    ${row.struck ? removedNote(row.struck_by, row.struck_at ? formatStamp(row.struck_at) : "") : ""}
    <p class="meta">Last change ${esc(formatStamp(row.updated_at))}${row.auto ? " · filled in from a shift or spot" : ""}.</p>
    <form method="post" action="/admin/hours/${esc(row.id)}" class="card">
      ${hidden("_action", "save")}
      ${field({ label: "Person", name: "person_id", value: values.person_id, options: personOptions(people, String(values.person_id || ""), "Choose a person"), error: errors.person_id })}
      ${field({ label: "Date", name: "worked_on", type: "date", value: values.worked_on, error: errors.worked_on })}
      ${field({ label: "Hours", name: "hours", type: "number", value: values.hours, min: 0.25, max: 24, step: "0.25", error: errors.hours })}
      ${field({ label: "Note", name: "note", value: values.note, maxlength: 200 })}
      ${submit("Save")}
    </form>`;
  return page({ title: "Edit hours", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), status, body });
}
