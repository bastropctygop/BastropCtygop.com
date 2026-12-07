import { logNotification } from "./data.js";
import {
  approveEventRequest,
  declineEventRequest,
  listEventRequests,
  restoreEventRequest,
  strikeEventRequest,
} from "./intake-data.js";
import { empty, esc, field, hidden, page, removeControl, removedNote, submit } from "./html.js";
import { formBlock, formText, isUuid, readForm, redirect } from "./http.js";
import { sendTransactionalEmail } from "./mail.js";
import { hasRole } from "./roles.js";
import { formatStamp } from "./time.js";

const CALENDAR_URL = "https://www.bastropctygop.com/events/";

/**
 * @param {{ db: D1Database, session: { name: string, userId: string }, path: string, url: URL, request: Request }} ctx
 */
export async function requestsPage(ctx) {
  if (ctx.request.method !== "GET") return redirect("/admin/requests");
  const rows = await listEventRequests(ctx.db);
  const groups = [
    ["pending", "Pending"],
    ["approved", "Approved"],
    ["declined", "Declined"],
  ];
  const sections = groups.map(([status, label]) => {
    const items = rows.filter((row) => row.status === status);
    const cards = items.length
      ? items.map((row) => requestCard(row)).join("")
      : empty(`No ${label.toLowerCase()} requests.`);
    return `<section class="card"><h2>${esc(label)} <span class="badge">${items.filter((row) => !row.struck).length}</span></h2>${cards}</section>`;
  }).join("");
  const body = `
    <h1>Event requests</h1>
    <p class="meta">Submissions from the public event form. Approving adds the event to the calendar. Declining keeps the request and can include a short reason. Nothing is deleted.</p>
    ${sections}`;
  return page({
    title: "Event requests",
    session: ctx.session,
    path: ctx.path,
    notice: ctx.url.searchParams.get("notice"),
    body,
  });
}

/**
 * @param {{ db: D1Database, session: { name: string, userId: string }, path: string, request: Request }} ctx
 * @param {string} id
 */
export async function requestAction(ctx, id) {
  if (!isUuid(id)) return redirect("/admin/requests");
  if (ctx.request.method !== "POST") return redirect(`/admin/requests#${id}`);
  const form = await readForm(ctx.request);
  const action = formText(form, "_action", 20);
  const actor = { name: ctx.session.name, userId: ctx.session.userId };
  if (action === "approve") {
    const result = await approveEventRequest(ctx.db, actor, id);
    const notice = result ? await approvalNotice(ctx.env, ctx.db, result.request) : "saved";
    return redirect(`/admin/requests?notice=${notice}#${id}`);
  }
  if (action === "decline") await declineEventRequest(ctx.db, actor, id, formBlock(form, "decline_reason", 1000));
  else if (action === "strike") {
    if (!hasRole(ctx.session, "admin")) return redirect(`/admin/requests?notice=forbidden#${id}`);
    await strikeEventRequest(ctx.db, actor, id);
  } else if (action === "restore") {
    if (!hasRole(ctx.session, "admin")) return redirect(`/admin/requests?notice=forbidden#${id}`);
    await restoreEventRequest(ctx.db, actor, id);
  }
  const notice = action === "strike" ? "struck" : action === "restore" ? "restored" : "saved";
  return redirect(`/admin/requests?notice=${notice}#${id}`);
}

/**
 * The approval itself is already saved. A mail failure only changes the notice.
 * @param {{ APPS_SCRIPT_URL?: string, APPS_SCRIPT_TOKEN?: string }} env
 * @param {D1Database} db
 * @param {Record<string, any>} request
 */
async function approvalNotice(env, db, request) {
  const to = String(request.submitter_email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return "approved_no_email";
  const when = `${request.event_date}${request.event_end_date ? ` through ${request.event_end_date}` : ""}`;
  const where = [request.location, request.address].filter(Boolean).join(", ");
  const subject = `[bastropctygop.com] Your event was approved: ${request.title}`;
  const message = [
    `Hello ${request.submitter_name},`,
    "",
    "Your event was approved and added to the Bastrop County Republican Party calendar.",
    "",
    `Title: ${request.title}`,
    `Date: ${when}`,
    `Time: ${request.event_time}`,
    `Location: ${where}`,
    "",
    `See the calendar: ${CALENDAR_URL}`,
    "",
    "If you have questions, call the office at 512.409.1415.",
  ].join("\n");
  try {
    const result = await sendTransactionalEmail(env, { to, subject, message });
    await logNotification(db, {
      kind: "event_approved",
      dedupeKey: result.sent ? `event-approved:${request.id}` : `event-approved:${request.id}:failed:${new Date().toISOString()}`,
      email: to,
      subject,
      body: message,
      status: result.sent ? "sent" : "failed",
      detail: result.sent ? "" : result.reason || "",
    });
    return result.sent ? "approved" : "approved_mail_failed";
  } catch (error) {
    console.error(JSON.stringify({ message: "approval mail failed", reason: error instanceof Error ? error.name : "error" }));
    return "approved_mail_failed";
  }
}

/**
 * @param {Record<string, any>} row
 */
function requestCard(row) {
  const struck = Number(row.struck) === 1;
  const when = `${row.event_date}${row.event_end_date ? ` through ${row.event_end_date}` : ""} · ${row.event_time}`;
  const details = [
    ["From", `${row.submitter_name} · ${row.submitter_email}${row.submitter_phone ? ` · ${row.submitter_phone}` : ""}`],
    ["Organization", row.organization],
    ["Category", row.category],
    ["When", when],
    ["Venue", row.location],
    ["Address", row.address],
    ["Description", row.description],
    ["Registration", row.registration_url],
    ["Notes", row.notes],
    ["Submitted", formatStamp(row.created_at)],
    ["Reason", row.decline_reason],
  ].filter(([, value]) => value);
  const lines = details.map(([label, value]) => `<p><strong>${esc(label)}.</strong> ${esc(value)}</p>`).join("");
  const eventLink = row.event_id ? `<p><a href="/admin/events/${esc(row.event_id)}">Open the calendar event</a></p>` : "";
  const actions = struck
    ? `<form method="post" action="/admin/requests/${esc(row.id)}">${hidden("_action", "restore")}${submit("Restore", "secondary")}</form>`
    : `${row.status === "pending" ? `<form method="post" action="/admin/requests/${esc(row.id)}" class="actions">${hidden("_action", "approve")}${submit("Add to the calendar")}</form>
        <form method="post" action="/admin/requests/${esc(row.id)}">${hidden("_action", "decline")}${field({ label: "Reason for declining", name: "decline_reason", textarea: true, maxlength: 1000, help: "Optional. Saved on this request." })}${submit("Decline", "secondary")}</form>` : ""}
        ${removeControl(`/admin/requests/${row.id}`)}`;
  return `<article id="${esc(row.id)}" class="${struck ? "struck" : ""}" style="scroll-margin-top:1rem;border-top:1px solid #E5E5E5;padding-top:0.75rem;margin-top:0.75rem">
    <h3>${esc(row.title)} <span class="badge">${esc(row.status)}</span></h3>
    ${struck ? removedNote(row.struck_by, row.struck_at ? formatStamp(row.struck_at) : "") : ""}
    ${lines}
    ${eventLink}
    <p><a href="/admin/history/event_requests/${esc(row.id)}">History</a></p>
    ${actions}
  </article>`;
}
