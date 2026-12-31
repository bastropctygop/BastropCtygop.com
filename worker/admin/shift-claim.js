/**
 * Public one-click office-shift signup and email opt-out.
 */
import { readShiftToken } from "./auth.js";
import { claimOpenShift, getEvent, getPerson, getSlot, listOpenOfficeShifts, setNoShiftEmails } from "./data.js";
import { esc, page } from "./html.js";
import { formText, readForm } from "./http.js";
import { formatRange } from "./time.js";

/**
 * @param {{ request: Request, env: { ADMIN_SESSION_SECRET?: string }, url: URL, db: D1Database }} ctx
 */
export async function shiftClaimPage(ctx) {
  const form = ctx.request.method === "POST" ? await readForm(ctx.request) : null;
  const token = form ? formText(form, "token", 2000) : (ctx.url.searchParams.get("token") || "").trim();
  const parsed = await readShiftToken(ctx.env.ADMIN_SESSION_SECRET || "", token);
  if (!parsed || parsed.kind !== "shift") {
    return page({
      title: "Office shift",
      session: null,
      publicPage: true,
      publicLabel: "Office shift",
      status: 400,
      body: `<div class="card login-card"><h1>This shift link is not valid</h1><p>Ask the office for a new link if you still want the shift.</p></div>`,
    });
  }
  const person = await getPerson(ctx.db, parsed.personId);
  const event = await getEvent(ctx.db, parsed.eventId);
  const slot = await getSlot(ctx.db, parsed.slotId);
  if (!person || person.struck || !event || event.struck || event.kind !== "shift" || !slot || slot.struck || slot.event_id !== event.id) {
    return page({
      title: "Office shift",
      session: null,
      publicPage: true,
      publicLabel: "Office shift",
      status: 400,
      body: `<div class="card login-card"><h1>This shift is no longer available</h1><p>The office calendar may have changed.</p></div>`,
    });
  }
  let message = "";
  if (form || ctx.url.searchParams.get("take") === "1") {
    const result = await claimOpenShift(ctx.db, { name: person.name, userId: null }, { slot_id: slot.id, person_id: person.id });
    if (result.ok) message = `<p class="ok">You are signed up for ${esc(event.title)}, ${esc(formatRange(event.starts_at, event.ends_at))}.</p>`;
    else if (result.reason === "already") message = `<p class="ok">You are already signed up for this shift.</p>`;
    else message = `<p class="gap">Sorry, this shift was just filled.</p>`;
  }
  const others = (await listOpenOfficeShifts(ctx.db, String(event.starts_at).slice(0, 7)))
    .filter((row) => row.id !== event.id)
    .slice(0, 8);
  const otherHtml = others.length
    ? `<h2>Other open shifts</h2><ul>${others.map((row) => `<li>${esc(row.title)} · ${esc(formatRange(row.starts_at, row.ends_at))}</li>`).join("")}</ul>`
    : `<p class="meta">No other office shifts are open this month.</p>`;
  return page({
    title: "Office shift",
    session: null,
    publicPage: true,
    publicLabel: "Office shift",
    body: `<div class="card login-card">
      <h1>${esc(event.title)}</h1>
      <p>${esc(formatRange(event.starts_at, event.ends_at))}${event.location ? ` · ${esc(event.location)}` : ""}</p>
      ${message || `<form method="post" action="/shift"><input type="hidden" name="token" value="${esc(token)}"><button type="submit">Take this shift</button></form>`}
      ${otherHtml}
    </div>`,
  });
}

/**
 * @param {{ request: Request, env: { ADMIN_SESSION_SECRET?: string }, url: URL, db: D1Database }} ctx
 */
export async function shiftOptOutPage(ctx) {
  const token = (ctx.url.searchParams.get("token") || "").trim();
  const parsed = await readShiftToken(ctx.env.ADMIN_SESSION_SECRET || "", token);
  if (!parsed || parsed.kind !== "optout") {
    return page({
      title: "Shift emails",
      session: null,
      publicPage: true,
      publicLabel: "Office shift",
      status: 400,
      body: `<div class="card login-card"><h1>This link is not valid</h1><p>Ask the office if you still want to stop shift emails.</p></div>`,
    });
  }
  const person = await getPerson(ctx.db, parsed.personId);
  if (!person) {
    return page({
      title: "Shift emails",
      session: null,
      publicPage: true,
      publicLabel: "Office shift",
      status: 400,
      body: `<div class="card login-card"><h1>This link is not valid</h1></div>`,
    });
  }
  await setNoShiftEmails(ctx.db, { name: person.name, userId: null }, person.id, 1);
  return page({
    title: "Shift emails",
    session: null,
    publicPage: true,
    publicLabel: "Office shift",
    body: `<div class="card login-card"><h1>Shift emails are off</h1><p>You will not get open-shift emails. The office can turn them back on from your People record.</p></div>`,
  });
}
