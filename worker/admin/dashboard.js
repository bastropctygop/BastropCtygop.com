import { listEventsBetween, listSlotsBetween, recentRevisions } from "./data.js";
import { countPendingEventRequests, listNewVolunteerSignups } from "./intake-data.js";
import { empty, esc, kindLabel, page } from "./html.js";
import { hasRole } from "./roles.js";
import { chicagoParts, formatDay, formatMonth, formatRange, formatStamp, quarterWindow } from "./time.js";

/**
 * @param {{ db: D1Database, session: { name: string }, path: string, url: URL }} ctx
 */
export async function dashboardPage(ctx) {
  const parts = chicagoParts();
  const window = quarterWindow(parts.day);
  const events = await listEventsBetween(ctx.db, window.listStart, window.endLocal);
  const slots = await listSlotsBetween(ctx.db, window.listStart, window.endLocal);
  const revisions = await recentRevisions(ctx.db);
  const [pendingRequests, newSignups] = await Promise.all([
    countPendingEventRequests(ctx.db),
    listNewVolunteerSignups(ctx.db),
  ]);
  const eventById = new Map(events.map((event) => [event.id, event]));
  const openSlots = slots.filter((slot) => {
    const event = eventById.get(slot.event_id);
    return event && !event.struck && !slot.struck && Number(slot.filled) < Number(slot.needed);
  });
  const upcoming = events.filter((event) => !event.struck).slice(0, 8);
  const meetings = events.filter((event) => event.kind === "meeting" && !event.struck).slice(0, 8);

  const upcomingHtml = upcoming.length
    ? `<ul>${upcoming.map((event) => `<li><a href="/admin/events/${esc(event.id)}">${esc(event.title)}</a> <span class="badge">${esc(kindLabel(event.kind))}</span><br><span class="meta">${esc(formatRange(event.starts_at, event.ends_at))}</span></li>`).join("")}</ul>`
    : empty("Nothing is scheduled in the next 3 months.");
  const openHtml = openSlots.length
    ? `<ul>${openSlots.slice(0, 8).map((slot) => {
        const event = eventById.get(slot.event_id);
        return `<li><a href="/admin/events/${esc(event.id)}">${esc(event.title)}</a>: ${esc(slot.role)} <span class="gap">${esc(slot.filled)} of ${esc(slot.needed)}</span></li>`;
      }).join("")}</ul>`
    : empty("Every requested spot in the next 3 months is filled.");
  const meetingHtml = meetings.length
    ? `<ul>${meetings.map((event) => `<li><a href="/admin/events/${esc(event.id)}">${esc(event.title)}</a><br><span class="meta">${esc(formatRange(event.starts_at, event.ends_at))}</span></li>`).join("")}</ul>`
    : empty("No meetings in the next 3 months.");
  const requestHtml = pendingRequests
    ? `<p><a href="/admin/requests">${pendingRequests} pending</a></p>`
    : empty("No event requests are waiting.");
  const signupHtml = newSignups.length
    ? `<ul>${newSignups.slice(0, 8).map((row) => `<li><a href="/admin/people/${esc(row.person_id)}">${esc(row.name)}</a> <span class="badge">New</span><br><span class="meta">${esc(row.interests || "No interests listed")} · ${esc(formatStamp(row.created_at))}</span></li>`).join("")}</ul>`
    : empty("No new volunteer sign-ups.");
  const changeHtml = revisions.length
    ? `<ul>${revisions.map((row) => `<li><a href="/admin/history/${esc(row.entity_type)}/${esc(row.entity_id)}">${esc(actionLabel(row.action))}</a> ${esc(row.entity_type)} · ${esc(row.actor_name)} · <span class="meta">${esc(formatStamp(row.created_at))}</span></li>`).join("")}</ul>`
    : empty("No changes have been recorded yet.");

  const body = `
    <h1>Dashboard</h1>
    <p class="meta">Signed in as ${esc(ctx.session.name)}. Showing ${esc(formatDay(window.today))} through ${esc(formatMonth(window.months[2]))}.${ctx.session.personId ? ` <a href="/admin/people/${esc(ctx.session.personId)}#availability">My availability</a>` : ""}</p>
    <div class="grid">
      <section class="card"><h2>Upcoming</h2>${upcomingHtml}<p><a href="/admin/calendar">Open the calendar</a></p></section>
      <section class="card"><h2>Open volunteer spots</h2>${openHtml}${hasRole(ctx.session, "admin") ? `<p><a href="/admin/coverage">Coverage gaps</a></p>` : ""}</section>
      <section class="card"><h2>Meetings</h2>${meetingHtml}</section>
      <section class="card"><h2>Recent changes</h2>${changeHtml}</section>
      ${hasRole(ctx.session, "admin") || hasRole(ctx.session, "event_coordinator") ? `<section class="card"><h2>Event requests</h2>${requestHtml}</section>` : ""}
      <section class="card"><h2>New volunteer sign-ups</h2>${signupHtml}<p><a href="/admin/people?new=1">New sign-ups</a></p></section>
    </div>
    ${hasRole(ctx.session, "admin") ? `<p class="actions"><a class="button" href="/admin/events/new">Add event</a> <a class="button secondary" href="/admin/people/new">Add person</a></p>` : ""}`;
  return page({ title: "Dashboard", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}

/**
 * @param {string} action
 */
function actionLabel(action) {
  return { create: "Created", update: "Updated", strike: "Removed", restore: "Restored" }[action] || action;
}
