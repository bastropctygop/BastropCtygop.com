import {
  assignmentsForPerson,
  createSignup,
  getEvent,
  getPerson,
  getSlot,
  listEventsBetween,
  listPeople,
  listSignupNamesBetween,
  listSlotsBetween,
} from "./data.js";
import { canManageOfficeShifts, handleOfficeBulk, officeScheduleForms } from "./office-bulk.js";
import { compactNames, groupSignupNames, officeOpenHint } from "./calendar-names.js";
import { isYearMonth, printTimeRange } from "./calendar-print.js";
import { empty, esc, field, hidden, kindLabel, page, personOptions, submit } from "./html.js";
import { hasRole } from "./roles.js";
import { formText, htmlResponse, isUuid, readForm, redirect } from "./http.js";
import { addMonths, chicagoParts, formatDay, formatMonth, formatRange, monthGrid, quarterWindow } from "./time.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * @param {string} eventId
 */
function signupButtons(eventId) {
  return `<div class="cal-signup">
    <form method="post" action="/admin/events/${esc(eventId)}">${hidden("_action", "self-signup")}${hidden("return", "/admin/calendar")}<button type="submit">Sign me up</button></form>
    <form method="post" action="/admin/events/${esc(eventId)}">${hidden("_action", "self-cancel")}${hidden("return", "/admin/calendar")}<button type="submit" class="secondary">Cancel my sign-up</button></form>
  </div>`;
}

/**
 * @param {string[]} names
 */
function namesHtml(names) {
  const compact = compactNames(names);
  if (!compact.text) return "";
  return `<span class="cal-names" title="${esc(compact.title)}">${esc(compact.text)}</span>`;
}

/**
 * @param {any} event
 * @param {Map<string, string[]>} namesByEvent
 * @param {Map<string, any[]>} slotsByEvent
 */
function eventSignupHtml(event, namesByEvent, slotsByEvent) {
  const names = namesHtml(namesByEvent.get(event.id) || []);
  const hint = officeOpenHint(event, slotsByEvent.get(event.id) || []);
  const open = hint ? `<span class="cal-open">${esc(hint)}</span>` : "";
  return `${names}${open}`;
}

/**
 * @param {string} ym
 * @param {any[]} events
 * @param {string} today
 * @param {Map<string, string[]>} namesByEvent
 * @param {Map<string, any[]>} slotsByEvent
 */
function renderMonth(ym, events, today, namesByEvent, slotsByEvent) {
  const byDay = new Map();
  for (const event of events) {
    const day = String(event.starts_at).slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(event);
  }
  const cells = monthGrid(ym).map((day) => {
    if (!day) return `<div class="cal-day empty"></div>`;
    const items = (byDay.get(day) || []).map((event) => {
      const cls = ["cal-event", event.kind, event.struck ? "struck" : ""].filter(Boolean).join(" ");
      return `<a class="${cls}" href="/admin/events/${esc(event.id)}" title="${esc(event.title)}">${esc(String(event.starts_at).slice(11, 16))} ${esc(event.title)}</a>${eventSignupHtml(event, namesByEvent, slotsByEvent)}${event.struck ? "" : signupButtons(event.id)}`;
    }).join("");
    return `<div class="cal-day${day === today ? " today" : ""}"><span class="cal-num">${Number(day.slice(8))}</span>${items}</div>`;
  }).join("");
  return `<section class="card"><h2>${esc(formatMonth(ym))}</h2><div class="cal-head">${WEEKDAYS.map((day) => `<span>${day}</span>`).join("")}</div><div class="cal-grid">${cells}</div></section>`;
}

/**
 * @param {any[]} slots
 */
function slotsByEventId(slots) {
  const map = new Map();
  for (const slot of slots) {
    if (!map.has(slot.event_id)) map.set(slot.event_id, []);
    map.get(slot.event_id).push(slot);
  }
  return map;
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL }} ctx
 */
export async function calendarPage(ctx) {
  const parts = chicagoParts();
  const window = quarterWindow(parts.day);
  const view = ctx.url.searchParams.get("view") || "month";
  const events = await listEventsBetween(ctx.db, window.startLocal, window.endLocal);
  const [signupRows, slots] = await Promise.all([
    listSignupNamesBetween(ctx.db, window.startLocal, window.endLocal),
    listSlotsBetween(ctx.db, window.startLocal, window.endLocal),
  ]);
  const namesByEvent = groupSignupNames(signupRows);
  const slotsByEvent = slotsByEventId(slots);
  const people = view === "person" ? await listPeople(ctx.db) : [];
  const selected = ctx.url.searchParams.get("person") || "";
  const printMonth = window.months[0];
  const printPicker = view === "month"
    ? `<form class="actions" method="get" action="/admin/calendar/print">
        <label>Print month
          <select name="month">${window.months.map((ym) => `<option value="${esc(ym)}"${ym === printMonth ? " selected" : ""}>${esc(formatMonth(ym))}</option>`).join("")}</select>
        </label>
        <button type="submit">Print</button>
      </form>`
    : "";
  const tabs = `<p class="actions">
    <a class="button ${view === "month" ? "" : "secondary"}" href="/admin/calendar?view=month">Month</a>
    <a class="button ${view === "list" ? "" : "secondary"}" href="/admin/calendar?view=list">List</a>
    <a class="button ${view === "person" ? "" : "secondary"}" href="/admin/calendar?view=person">By person</a>
    ${hasRole(ctx.session, "admin") ? `<a class="button secondary" href="/admin/events/new">Add</a>` : ""}
  </p>${printPicker}`;
  let body = `<h1>Calendar</h1><p class="meta">The next 3 months, in Central time. Removed items stay on the calendar, crossed out.</p>${tabs}`;
  if (view === "list") {
    const rows = events.filter((event) => String(event.starts_at) >= window.listStart);
    body += rows.length
      ? `<div class="card"><table class="stack"><thead><tr><th>When</th><th>What</th><th>Type</th><th>Owner</th><th>Signed up</th><th>Sign up</th></tr></thead><tbody>${rows.map((event) => `<tr class="${event.struck ? "struck" : ""}">
          <td data-label="When">${esc(formatRange(event.starts_at, event.ends_at))}</td>
          <td data-label="What"><a href="/admin/events/${esc(event.id)}">${esc(event.title)}</a>${hasRole(ctx.session, "admin") || hasRole(ctx.session, "event_coordinator") ? ` · <a href="/admin/events/${esc(event.id)}">Edit</a>` : ""}${event.location ? `<br><span class="meta">${esc(event.location)}</span>` : ""}</td>
          <td data-label="Type">${esc(kindLabel(event.kind))}</td>
          <td data-label="Owner">${esc(event.owner_name || "—")}</td>
          <td data-label="Signed up">${eventSignupHtml(event, namesByEvent, slotsByEvent) || "—"}</td>
          <td data-label="Sign up">${event.struck ? "" : signupButtons(event.id)}</td>
        </tr>`).join("")}</tbody></table></div>`
      : `<div class="card">${empty("Nothing is scheduled in the next 3 months.")}</div>`;
  } else if (view === "person") {
    body += `<form method="get" action="/admin/calendar" class="card">${hidden("view", "person")}
      ${field({ label: "Person", name: "person", value: selected, options: personOptions(people, selected, "Choose a person") })}
      ${submit("Show", "secondary")}
    </form>`;
    if (isUuid(selected)) {
      const related = await assignmentsForPerson(ctx.db, selected, window.listStart, window.endLocal);
      const signups = related.signups.length
        ? `<ul>${related.signups.map((row) => `<li class="${row.struck || row.event_struck ? "struck" : ""}"><a href="/admin/events/${esc(row.event_id)}">${esc(row.title)}</a> · ${esc(row.slot_role)} · ${esc(kindLabel(row.kind))}<br><span class="meta">${esc(formatRange(row.starts_at, row.ends_at))}</span></li>`).join("")}</ul>`
        : empty("No shifts or spots in the next 3 months.");
      const invites = related.invites.length
        ? `<ul>${related.invites.map((row) => `<li class="${row.struck || row.event_struck ? "struck" : ""}"><a href="/admin/events/${esc(row.event_id)}">${esc(row.title)}</a> · ${esc(row.response)}<br><span class="meta">${esc(formatRange(row.starts_at, row.ends_at))}</span></li>`).join("")}</ul>`
        : empty("No meeting invitations in the next 3 months.");
      body += `<div class="grid"><section class="card"><h2>Shifts and spots</h2>${signups}</section><section class="card"><h2>Meetings</h2>${invites}</section></div>`;
    }
  } else {
    body += window.months.map((ym) => renderMonth(ym, events, parts.day, namesByEvent, slotsByEvent)).join("");
  }
  return page({ title: "Calendar", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}

/**
 * @param {{ db: D1Database, session: any, url: URL }} ctx
 */
export async function calendarPrintPage(ctx) {
  const parts = chicagoParts();
  const requested = ctx.url.searchParams.get("month") || "";
  const ym = isYearMonth(requested) ? requested : parts.day.slice(0, 7);
  const startLocal = `${ym}-01T00:00`;
  const endLocal = `${addMonths(`${ym}-01`, 1)}T00:00`;
  const events = (await listEventsBetween(ctx.db, startLocal, endLocal)).filter((event) => !event.struck);
  const [signupRows, slots] = await Promise.all([
    listSignupNamesBetween(ctx.db, startLocal, endLocal),
    listSlotsBetween(ctx.db, startLocal, endLocal),
  ]);
  const namesByEvent = groupSignupNames(signupRows);
  const slotsByEvent = slotsByEventId(slots);
  const byDay = new Map();
  for (const event of events) {
    const day = String(event.starts_at).slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(event);
  }
  const grid = monthGrid(ym);
  const weeks = Math.ceil(grid.length / 7);
  const cells = grid.map((day) => {
    if (!day) return `<div class="print-day empty"></div>`;
    const items = (byDay.get(day) || []).map((event) => {
      const names = compactNames(namesByEvent.get(event.id) || [], 3);
      const hint = officeOpenHint(event, slotsByEvent.get(event.id) || []);
      return `<div class="print-item ${esc(event.kind)}">
        <div class="print-title"><span class="print-time">${esc(printTimeRange(event.starts_at, event.ends_at))}</span> ${esc(event.title)}</div>
        ${names.text ? `<div class="print-names">${esc(names.text).replace(/\+(\d+) more/g, '<span class="print-more-inline">+$1 more</span>')}</div>` : ""}
        ${hint ? `<div class="print-open">${esc(hint)}</div>` : ""}
      </div>`;
    }).join("");
    return `<div class="print-day"><div class="print-num">${Number(day.slice(8))}</div>${items}<div class="print-more" hidden></div></div>`;
  }).join("");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(formatMonth(ym))} calendar</title>
  <style>
    @page { size: letter landscape; margin: 0.35in; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; }
    .print-toolbar { display: flex; gap: 0.6rem; align-items: center; padding: 0.6rem 0.8rem; }
    .print-toolbar a, .print-toolbar button { font: inherit; }
    .print-sheet { width: 10.3in; height: 7.8in; margin: 0 auto; display: flex; flex-direction: column; }
    .print-head { display: flex; align-items: center; gap: 0.7rem; border-bottom: 3px solid #0D3B66; padding-bottom: 0.25rem; }
    .print-head img { width: 0.72in; height: 0.72in; }
    .print-org { margin: 0; color: #0D3B66; font-size: 13px; font-weight: 700; letter-spacing: 0.02em; }
    .print-month { margin: 0; color: #B72436; font-size: 28px; line-height: 1.05; }
    .print-weekdays, .print-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
    .print-weekdays { margin-top: 0.18rem; }
    .print-weekdays span { text-align: center; font-size: 11px; font-weight: 700; color: #0D3B66; padding: 0.08rem 0; }
    .print-grid { flex: 1; grid-template-rows: repeat(${weeks}, minmax(0, 1fr)); border-top: 1px solid #0D3B66; border-left: 1px solid #0D3B66; }
    .print-day { min-height: 0; overflow: hidden; border-right: 1px solid #0D3B66; border-bottom: 1px solid #0D3B66; padding: 0.08rem 0.12rem 0.1rem; }
    .print-day.empty { background: #f4f4f4; }
    .print-num { font-size: 11px; font-weight: 700; color: #0D3B66; }
    .print-item { margin-top: 0.06rem; }
    .print-title { font-size: 9.5px; line-height: 1.15; font-weight: 700; }
    .print-time { color: #B72436; }
    .print-item.meeting .print-time { color: #0D3B66; }
    .print-item.shift .print-time { color: #7A5A00; }
    .print-names, .print-open, .print-more { font-size: 8.5px; line-height: 1.15; color: #222; }
    .print-more-inline { white-space: nowrap; }
    .print-open, .print-more { font-weight: 700; color: #B72436; }
    .print-foot { display: flex; justify-content: space-between; gap: 1rem; margin-top: 0.18rem; font-size: 10px; color: #222; border-top: 2px solid #B72436; padding-top: 0.12rem; }
    @media print {
      .print-toolbar { display: none !important; }
      html, body { background: #fff; }
      .print-sheet { width: auto; height: 7.8in; margin: 0; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <a href="/admin/calendar?view=month">Back to calendar</a>
    <button type="button" class="print-now">Print</button>
  </div>
  <article class="print-sheet">
    <header class="print-head">
      <img src="/BCRP-Logo.png" alt="Bastrop County Republican Party logo">
      <div>
        <p class="print-org">Bastrop County Republican Party</p>
        <h1 class="print-month">${esc(formatMonth(ym))}</h1>
      </div>
    </header>
    <div class="print-weekdays">${WEEKDAYS.map((day) => `<span>${day}</span>`).join("")}</div>
    <div class="print-grid">${cells}</div>
    <footer class="print-foot">
      <span>Printed ${esc(formatDay(parts.day))}</span>
      <span>443 Highway 71 West, Bastrop TX 78602</span>
    </footer>
  </article>
  <script src="/admin/assets/calendar-print.js" defer></script>
</body>
</html>`;
  return htmlResponse(html);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request }} ctx
 */
export async function officePage(ctx) {
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const bulk = await handleOfficeBulk(ctx, form);
    if (bulk) return bulk;
    const slotId = formText(form, "slot_id", 40);
    const personId = formText(form, "person_id", 40);
    const slot = isUuid(slotId) ? await getSlot(ctx.db, slotId) : null;
    const person = isUuid(personId) ? await getPerson(ctx.db, personId) : null;
    if (!slot || !person) return redirect("/admin/office?notice=forbidden");
    const event = await getEvent(ctx.db, slot.event_id);
    if (!event || event.kind !== "shift") return redirect("/admin/office?notice=forbidden");
    const result = await createSignup(ctx.db, { name: ctx.session.name, userId: ctx.session.userId }, { slot_id: slotId, person_id: personId });
    return redirect(`/admin/office?notice=${result.ok ? "signed_up" : "already"}`);
  }
  const parts = chicagoParts();
  const window = quarterWindow(parts.day);
  const events = (await listEventsBetween(ctx.db, window.startLocal, window.endLocal)).filter((event) => event.kind === "shift");
  const [slots, signupRows, people] = await Promise.all([
    listSlotsBetween(ctx.db, window.startLocal, window.endLocal),
    listSignupNamesBetween(ctx.db, window.startLocal, window.endLocal),
    listPeople(ctx.db),
  ]);
  const slotsByEvent = slotsByEventId(slots);
  const namesByEvent = groupSignupNames(signupRows);
  const open = events.filter((event) => !event.struck && (slotsByEvent.get(event.id) || []).some((slot) => !slot.struck && Number(slot.filled) < Number(slot.needed)));
  const forms = open.map((event) => {
    const spot = (slotsByEvent.get(event.id) || []).find((slot) => !slot.struck && Number(slot.filled) < Number(slot.needed));
    if (!spot) return "";
    return `<form method="post" action="/admin/office" class="card">
      ${hidden("slot_id", spot.id)}
      <h2 class=""><a href="/admin/events/${esc(event.id)}">${esc(event.title)}</a></h2>
      <p class="meta">${esc(formatRange(event.starts_at, event.ends_at))}${event.location ? ` · ${esc(event.location)}` : ""} · ${esc(spot.role)} ${esc(spot.filled)} of ${esc(spot.needed)}</p>
      ${namesHtml(namesByEvent.get(event.id) || []) ? `<p class="cal-names" title="${esc(compactNames(namesByEvent.get(event.id) || []).title)}">Signed up: ${esc(compactNames(namesByEvent.get(event.id) || []).text)}</p>` : ""}
      ${field({ label: "Person", name: "person_id", value: "", options: personOptions(people, "", "Choose a person") })}
      ${submit("Sign up")}
    </form>`;
  }).join("");
  const created = ctx.url.searchParams.get("created");
  const skipped = ctx.url.searchParams.get("skipped");
  const removed = ctx.url.searchParams.get("removed");
  const bulkNotice = created != null
    ? `<p class="notice info" role="status">Created ${esc(created)} shift${created === "1" ? "" : "s"}${Number(skipped) ? ` (${esc(skipped)} skipped, already existed)` : ""}.</p>`
    : removed != null
      ? `<p class="notice info" role="status">Removed ${esc(removed)} shift${removed === "1" ? "" : "s"}. They stay restorable.</p>`
      : "";
  const manage = canManageOfficeShifts(ctx.session);
  const schedule = manage ? await officeScheduleForms(ctx) : "";
  const body = `
    <div class="actions" style="justify-content:space-between"><h1>Office calendar</h1>${manage ? `<a class="button" href="/admin/events/new?kind=shift">Add a shift</a>` : ""}</div>
    ${bulkNotice}
    <p class="meta">Office coverage for the next 3 months. Precinct chairs are asked to take one shift each month.</p>
    ${schedule}
    ${window.months.map((ym) => renderMonth(ym, events, parts.day, namesByEvent, slotsByEvent)).join("")}
    <h2>Open shifts</h2>
    ${forms || `<div class="card">${empty("Every office shift in this window is filled.")}</div>`}`;
  return page({ title: "Office calendar", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}

/**
 * @param {{ db: D1Database, session: { roleId: string, personId: string | null, name: string }, path: string, url: URL }} ctx
 */
export async function coveragePage(ctx) {
  const parts = chicagoParts();
  const window = quarterWindow(parts.day);
  const events = await listEventsBetween(ctx.db, window.listStart, window.endLocal);
  const slots = await listSlotsBetween(ctx.db, window.listStart, window.endLocal);
  const eventById = new Map(events.map((event) => [event.id, event]));
  const seesAll = (ctx.session.roleIds || [ctx.session.roleId]).includes("admin");
  /** @type {Map<string, { owner: string, items: string[] }>} */
  const groups = new Map();
  for (const slot of slots) {
    if (slot.struck) continue;
    if (Number(slot.filled) >= Number(slot.needed)) continue;
    const event = eventById.get(slot.event_id);
    if (!event || event.struck) continue;
    if (!seesAll && event.owner_id !== ctx.session.personId) continue;
    const key = event.owner_id || "";
    if (!groups.has(key)) groups.set(key, { owner: event.owner_name || "No owner", items: [] });
    groups.get(key).items.push(
      `<li><a href="/admin/events/${esc(event.id)}">${esc(event.title)}</a> · ${esc(formatRange(event.starts_at, event.ends_at))}<br>${esc(slot.role)} <span class="gap">${esc(slot.filled)} of ${esc(slot.needed)}</span></li>`,
    );
  }
  const cards = [...groups.values()].map((group) => `<section class="card"><h2>${esc(group.owner)}</h2><ul>${group.items.join("")}</ul></section>`).join("");
  const body = `
    <h1>Coverage gaps</h1>
    <p class="meta">Spots that still need people over the next 3 months. Event owners are emailed each morning once email is turned on. ${seesAll ? "This login sees every owner." : "This login sees the events it owns."}</p>
    ${cards || `<div class="card">${empty("No open spots in the next 3 months.")}</div>`}`;
  return page({ title: "Coverage gaps", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}
