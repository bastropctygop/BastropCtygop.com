import { logNotification } from "./data.js";
import {
  approveEventRequest,
  declineEventRequest,
  getEventRequest,
  listEventRequests,
  restoreEventRequest,
  strikeEventRequest,
  updateEventRequest,
} from "./intake-data.js";
import { EVENT_CATEGORIES, validateEventRequest } from "../intake-fields.js";
import { REMOVE_HELP, empty, esc, field, hidden, page, removedNote, submit } from "./html.js";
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
 * @param {{ db: D1Database, session: { name: string, userId: string, roleIds?: string[] }, path: string, url: URL, request: Request, env: any }} ctx
 * @param {string} id
 */
export async function requestEdit(ctx, id) {
  if (!isUuid(id)) return redirect("/admin/requests");
  if (!hasRole(ctx.session, "admin") && !hasRole(ctx.session, "event_coordinator")) {
    return redirect("/admin/requests?notice=forbidden");
  }
  const current = await getEventRequest(ctx.db, id);
  if (!current) return redirect(`/admin/requests#${id}`);
  /** @type {Record<string, string>} */
  let values = requestValues(current);
  /** @type {Record<string, string>} */
  let errors = {};
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 20);
    values = readRequestForm(form);
    errors = validateEventRequest(values, { staff: true });
    if (!Object.keys(errors).length) {
      const actor = { name: ctx.session.name, userId: ctx.session.userId };
      const updated = await updateEventRequest(ctx.db, actor, id, values);
      if (!updated) return redirect(`/admin/requests#${id}`);
      if (action === "save-approve" && current.status === "pending") {
        const result = await approveEventRequest(ctx.db, actor, id);
        const notice = result ? await approvalNotice(ctx.env, ctx.db, result.request) : "saved";
        return redirect(`/admin/requests?notice=${notice}#${id}`);
      }
      return redirect(`/admin/requests/${id}/edit?notice=saved`);
    }
  }
  const body = `
    <h1>Edit event request</h1>
    <p class="meta"><a href="/admin/requests#${esc(id)}">Back to event requests</a>. ${current.event_id ? "Saving updates this request and the live calendar event. The public page picks that up within about a minute. This does not send email." : current.status === "pending" ? "Saving keeps it pending. Save &amp; approve publishes the edited details and emails the submitter those details." : "Saving updates this request."}</p>
    <form method="post" action="/admin/requests/${esc(id)}/edit" class="card">
      <h2>Contact</h2>
      ${field({ label: "Name", name: "submitter_name", value: values.submitter_name, required: true, maxlength: 120, error: errors.submitter_name })}
      ${field({ label: "Email", name: "submitter_email", type: "email", value: values.submitter_email, required: true, maxlength: 254, error: errors.submitter_email })}
      ${field({ label: "Phone", name: "submitter_phone", value: values.submitter_phone, maxlength: 40 })}
      ${field({ label: "Organization", name: "organization", value: values.organization, maxlength: 160 })}
      <h2>Event</h2>
      ${field({ label: "Title", name: "title", value: values.title, required: true, maxlength: 200, error: errors.title })}
      ${field({ label: "Category", name: "category", value: values.category, options: EVENT_CATEGORIES.map((item) => ({ value: item, label: item })), error: errors.category })}
      ${field({ label: "Date", name: "event_date", type: "date", value: values.event_date, required: true, error: errors.event_date })}
      ${field({ label: "End date", name: "event_end_date", type: "date", value: values.event_end_date, error: errors.event_end_date, help: "Leave blank for a one-day event." })}
      ${field({ label: "Time", name: "event_time", value: values.event_time, required: true, maxlength: 120, error: errors.event_time })}
      ${field({ label: "Venue", name: "location", value: values.location, required: true, maxlength: 200, error: errors.location })}
      ${field({ label: "Address", name: "address", value: values.address, required: true, maxlength: 300, error: errors.address })}
      ${field({ label: "Description", name: "description", value: values.description, textarea: true, maxlength: 5000, error: errors.description })}
      ${field({ label: "Registration or other link", name: "registration_url", value: values.registration_url, maxlength: 500, error: errors.registration_url, help: "The public form collects a link, not an image file." })}
      ${field({ label: "Additional notes", name: "notes", value: values.notes, textarea: true, maxlength: 2000 })}
      <div class="actions">
        <button type="submit" name="_action" value="save">Save</button>
        ${current.status === "pending" ? `<button type="submit" name="_action" value="save-approve" class="secondary">Save &amp; approve</button>` : ""}
      </div>
    </form>`;
  return page({
    title: "Edit event request",
    session: ctx.session,
    path: "/admin/requests",
    notice: ctx.url.searchParams.get("notice"),
    status: Object.keys(errors).length ? 400 : 200,
    body,
  });
}

/**
 * @param {Record<string, any>} row
 */
function requestValues(row) {
  return {
    submitter_name: String(row.submitter_name || ""),
    submitter_email: String(row.submitter_email || ""),
    submitter_phone: String(row.submitter_phone || ""),
    organization: String(row.organization || ""),
    title: String(row.title || ""),
    category: String(row.category || ""),
    event_date: String(row.event_date || ""),
    event_end_date: String(row.event_end_date || ""),
    event_time: String(row.event_time || ""),
    location: String(row.location || ""),
    address: String(row.address || ""),
    description: String(row.description || ""),
    registration_url: String(row.registration_url || ""),
    notes: String(row.notes || ""),
  };
}

/**
 * @param {FormData} form
 */
function readRequestForm(form) {
  return {
    submitter_name: formText(form, "submitter_name", 120),
    submitter_email: formText(form, "submitter_email", 254),
    submitter_phone: formText(form, "submitter_phone", 40),
    organization: formText(form, "organization", 160),
    title: formText(form, "title", 200),
    category: formText(form, "category", 40),
    event_date: formText(form, "event_date", 10),
    event_end_date: formText(form, "event_end_date", 10),
    event_time: formText(form, "event_time", 120),
    location: formText(form, "location", 200),
    address: formText(form, "address", 300),
    description: formBlock(form, "description", 5000),
    registration_url: formText(form, "registration_url", 500),
    notes: formBlock(form, "notes", 2000),
  };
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
  const edit = `<a class="button secondary" href="/admin/requests/${esc(row.id)}/edit">Edit</a>`;
  const approve = !struck && row.status === "pending"
    ? `<form method="post" action="/admin/requests/${esc(row.id)}">${hidden("_action", "approve")}${submit("Add to the calendar")}</form>`
    : "";
  const removeHelp = row.event_id
    ? "Remove this request? It stays in this list, crossed out, and can be restored. The calendar event will come off the public site too."
    : REMOVE_HELP;
  const removeOrRestore = struck
    ? `<form method="post" action="/admin/requests/${esc(row.id)}">${hidden("_action", "restore")}${submit("Restore", "secondary")}</form>`
    : `<form method="post" action="/admin/requests/${esc(row.id)}" data-confirm="${esc(removeHelp)}">${hidden("_action", "strike")}${submit("Remove", "quiet")}</form>`;
  const decline = !struck && row.status === "pending"
    ? `<form method="post" action="/admin/requests/${esc(row.id)}">${hidden("_action", "decline")}${field({ label: "Reason for declining", name: "decline_reason", textarea: true, maxlength: 1000, help: "Optional. Saved on this request." })}${submit("Decline", "secondary")}</form>`
    : "";
  const actions = `<div class="actions">${edit}${approve}${removeOrRestore}</div>${struck ? "" : `<p class="help">${esc(removeHelp)}</p>`}${decline}`;
  return `<article id="${esc(row.id)}" class="${struck ? "struck" : ""}" style="scroll-margin-top:1rem;border-top:1px solid #E5E5E5;padding-top:0.75rem;margin-top:0.75rem">
    <h3>${esc(row.title)} <span class="badge">${esc(row.status)}</span>${row.possible_spam ? ' <span class="badge">Possible spam</span>' : ""}</h3>
    ${struck ? removedNote(row.struck_by, row.struck_at ? formatStamp(row.struck_at) : "") : ""}
    ${lines}
    ${eventLink}
    <p><a href="/admin/history/event_requests/${esc(row.id)}">History</a></p>
    ${actions}
  </article>`;
}
