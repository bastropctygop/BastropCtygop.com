import { getSignup, getSlot, listRevisions } from "./data.js";
import { esc, kindLabel, notFound, page, responseLabel, roleLabel } from "./html.js";
import { formatStamp } from "./time.js";

const TYPES = new Set(["people", "events", "slots", "signups", "invites", "hours", "settings", "users", "event_requests", "volunteer_signups", "person_availability"]);
const SKIP = new Set(["updated_at", "created_at", "ip_hash"]);
const LABELS = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  precinct: "Precinct",
  role: "Role",
  trained: "Trained",
  notes: "Notes",
  no_shift_emails: "No shift emails",
  weekday: "Weekday",
  start_time: "Start",
  end_time: "End",
  person_id: "Person",
  struck: "Removed",
  struck_at: "Removed on",
  struck_by: "Removed by",
  created_by: "Created by",
  updated_by: "Updated by",
  kind: "Type",
  title: "Title",
  description: "Description",
  location: "Location",
  starts_at: "Starts",
  ends_at: "Ends",
  owner_id: "Owner",
  minutes: "Minutes",
  needed: "People needed",
  default_hours: "Default hours",
  status: "Status",
  response: "Response",
  hours: "Hours",
  worked_on: "Date",
  note: "Note",
  auto: "Filled in automatically",
  note: "Note",
  value: "Value",
  key: "Setting",
  display_name: "Display name",
  username: "Username",
  role_id: "Role",
  roles: "Roles",
  login_kind: "Login",
  password_status: "Password",
  submitter_name: "Name",
  submitter_email: "Email",
  submitter_phone: "Phone",
  organization: "Organization",
  category: "Category",
  event_date: "Date",
  event_end_date: "End date",
  event_time: "Time",
  address: "Address",
  registration_url: "Registration",
  event_id: "Calendar event",
  decline_reason: "Reason",
  interests: "Interests",
  comments: "Comments",
  person_id: "Person",
  possible_spam: "Possible spam",
};

/**
 * @param {string} key
 * @param {unknown} value
 */
function showValue(key, value) {
  if (value == null || value === "") return "—";
  if (["trained", "struck", "auto", "active", "possible_spam"].includes(key)) return value ? "Yes" : "No";
  if (key === "kind") return kindLabel(String(value));
  if (key === "role") return roleLabel(String(value));
  if (key === "response") return responseLabel(String(value));
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

/**
 * @param {string | null} beforeJson
 * @param {string | null} afterJson
 * @param {string} action
 */
function diffHtml(beforeJson, afterJson, action) {
  /** @type {Record<string, unknown>} */
  let before = {};
  /** @type {Record<string, unknown>} */
  let after = {};
  try {
    before = beforeJson ? JSON.parse(beforeJson) : {};
  } catch {
    before = {};
  }
  try {
    after = afterJson ? JSON.parse(afterJson) : {};
  } catch {
    after = {};
  }
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !SKIP.has(key));
  const lines = [];
  for (const key of keys) {
    const left = before[key] ?? null;
    const right = after[key] ?? null;
    if (JSON.stringify(left) === JSON.stringify(right)) continue;
    if (action === "create" && (right == null || right === "" || right === 0)) continue;
    const label = LABELS[key] || key.replace(/_/g, " ");
    lines.push(`<p class="diff"><strong>${esc(label)}:</strong> <s>${esc(showValue(key, left))}</s> → ${esc(showValue(key, right))}</p>`);
  }
  return lines.length ? lines.join("") : `<p class="meta">No field changes in this version.</p>`;
}

/**
 * @param {{ db: D1Database, session: any, path: string }} ctx
 * @param {string} type
 * @param {string} id
 */
export async function historyPage(ctx, type, id) {
  if (!TYPES.has(type) || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return notFound(ctx.session, ctx.path);
  const revisions = await listRevisions(ctx.db, type, id);
  if (!revisions.length) return notFound(ctx.session, ctx.path);
  let back = "/admin/dashboard";
  if (type === "people") back = `/admin/people/${id}`;
  else if (type === "events") back = `/admin/events/${id}`;
  else if (type === "hours") back = `/admin/hours/${id}`;
  else if (type === "settings") back = "/admin/settings";
  else if (type === "users") back = "/admin/users";
  else if (type === "event_requests") back = `/admin/requests#${id}`;
  else if (type === "volunteer_signups" || type === "person_availability") {
    const after = safeParse(revisions[0].after_json);
    if (after.person_id) back = `/admin/people/${after.person_id}`;
  }
  else if (type === "slots") {
    const slot = await getSlot(ctx.db, id);
    if (slot) back = `/admin/events/${slot.event_id}`;
  } else if (type === "signups") {
    const signup = await getSignup(ctx.db, id);
    if (signup) {
      const slot = await getSlot(ctx.db, signup.slot_id);
      if (slot) back = `/admin/events/${slot.event_id}`;
    }
  } else if (type === "invites") {
    const after = safeParse(revisions[0].after_json);
    if (after.event_id) back = `/admin/events/${after.event_id}`;
  }
  const actionName = { create: "Created", update: "Updated", strike: "Removed", restore: "Restored" };
  const items = revisions.map((row) => `<article class="card">
      <h2>${esc(actionName[row.action] || row.action)}</h2>
      <p class="meta">${esc(row.actor_name)} · ${esc(formatStamp(row.created_at))}</p>
      ${diffHtml(row.before_json, row.after_json, row.action)}
    </article>`).join("");
  const body = `<h1>History</h1><p><a href="${esc(back)}">Back to the record</a></p>${items}`;
  return page({ title: "History", session: ctx.session, path: ctx.path, body });
}

/**
 * @param {string | null} json
 */
function safeParse(json) {
  try {
    return json ? JSON.parse(json) : {};
  } catch {
    return {};
  }
}
