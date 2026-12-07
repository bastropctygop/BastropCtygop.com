import {
  assignmentsForPerson,
  createPerson,
  getPerson,
  listEventCoordinators,
  listPeople,
  restorePerson,
  strikePerson,
  updatePerson,
} from "./data.js";
import { getVolunteerSignupForPerson, markVolunteerContacted, restoreVolunteerSignup, strikeVolunteerSignup } from "./intake-data.js";
import {
  PERSON_ROLES,
  empty,
  esc,
  field,
  hidden,
  kindLabel,
  notFound,
  page,
  removeControl,
  removedNote,
  responseLabel,
  roleBadges,
  roleLabel,
  submit,
} from "./html.js";
import { formBlock, formChecked, formText, isUuid, readForm, redirect } from "./http.js";
import { hasRole } from "./roles.js";
import { chicagoParts, formatRange, formatStamp, quarterWindow } from "./time.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {FormData} form
 */
function readPerson(form) {
  return {
    name: formText(form, "name", 120),
    email: formText(form, "email", 254),
    phone: formText(form, "phone", 40),
    precinct: formText(form, "precinct", 32),
    role: formText(form, "role", 40),
    trained: formChecked(form, "trained"),
    notes: formBlock(form, "notes", 2000),
  };
}

/**
 * @param {ReturnType<typeof readPerson>} input
 */
function validatePerson(input) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!input.name) errors.name = "Enter a name.";
  if (input.email && !EMAIL_RE.test(input.email)) errors.email = "Enter a valid email address, or leave it blank.";
  if (!PERSON_ROLES.some(([value]) => value === input.role)) errors.role = "Choose a role.";
  return errors;
}

/**
 * @param {Record<string, unknown>} values
 * @param {Record<string, string>} errors
 * @param {string} action
 */
function personForm(values, errors, action) {
  return `<form method="post" action="${esc(action)}">
    ${field({ label: "Name", name: "name", value: values.name, required: true, maxlength: 120, error: errors.name })}
    ${field({ label: "Email", name: "email", type: "email", value: values.email, maxlength: 254, error: errors.email, help: "Needed for reminders, RSVP mail, and the monthly thank-you." })}
    ${field({ label: "Phone", name: "phone", type: "tel", value: values.phone, maxlength: 40 })}
    ${field({ label: "Precinct", name: "precinct", value: values.precinct, maxlength: 32 })}
    ${field({
      label: "Role",
      name: "role",
      value: values.role || "volunteer",
      options: PERSON_ROLES.map(([value, label]) => ({ value, label })),
      error: errors.role,
      help: "Precinct chairs who have not taken an office shift this month get one reminder, once email is turned on.",
    })}
    ${field({ label: "Trained", name: "trained", type: "checkbox", checked: Boolean(values.trained), help: "Check this after they have been trained." })}
    ${field({ label: "Notes", name: "notes", value: values.notes, textarea: true, maxlength: 2000 })}
    <div class="actions">${submit("Save")}</div>
  </form>`;
}

/**
 * @param {{ db: D1Database, session: { name: string, userId: string }, path: string, url: URL }} ctx
 */
export async function peopleList(ctx) {
  const q = (ctx.url.searchParams.get("q") || "").trim().toLowerCase();
  const hide = ctx.url.searchParams.get("hide") === "1";
  const onlyNew = ctx.url.searchParams.get("new") === "1";
  const coordinators = await listEventCoordinators(ctx.db);
  let people = await listPeople(ctx.db);
  if (hide) people = people.filter((person) => !person.struck);
  if (onlyNew) people = people.filter((person) => person.signup_status === "new" && !person.signup_struck);
  if (q) {
    people = people.filter((person) => `${person.name} ${person.email} ${person.phone} ${person.precinct} ${person.role}`.toLowerCase().includes(q));
  }
  const rows = people.length
    ? `<table class="stack"><thead><tr><th>Name</th><th>Role</th><th>Precinct</th><th>Contact</th><th>Trained</th></tr></thead><tbody>
      ${people.map((person) => `<tr class="${person.struck ? "struck" : ""}">
        <td data-label="Name"><a href="/admin/people/${esc(person.id)}">${esc(person.name)}</a>${person.signup_status === "new" && !person.signup_struck ? ' <span class="badge">New</span>' : ""} ${roleBadges(person.account_roles)}</td>
        <td data-label="Role">${esc(roleLabel(person.role))}</td>
        <td data-label="Precinct">${esc(person.precinct || "—")}</td>
        <td data-label="Contact">${esc(person.email || person.phone || "—")}</td>
        <td data-label="Trained">${person.trained ? "Yes" : "No"}</td>
      </tr>`).join("")}
    </tbody></table>`
    : empty("No people match.");
  const body = `
    <div class="actions" style="justify-content:space-between"><h1>People</h1>${hasRole(ctx.session, "admin") ? `<a class="button" href="/admin/people/new">Add person</a>` : ""}</div>
    <p class="meta">${coordinators.length ? `Event coordinators: ${coordinators.map((person) => `${esc(person.display_name)}${person.email ? ` (${esc(person.email)})` : ""}`).join(", ")}. Assign this role on Users.` : "No event coordinator accounts yet. Assign that role on Users."}</p>
    <form method="get" action="/admin/people" class="card">
      ${field({ label: "Search", name: "q", value: ctx.url.searchParams.get("q") || "" })}
      ${field({ label: "Hide removed people", name: "hide", type: "checkbox", checked: hide })}
      ${field({ label: "New sign-ups only", name: "new", type: "checkbox", checked: onlyNew })}
      ${submit("Search", "secondary")}
    </form>
    <div class="card">${rows}</div>`;
  return page({ title: "People", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}

/**
 * @param {{ db: D1Database, session: { name: string, userId: string }, path: string, url: URL, request: Request }} ctx
 */
export async function peopleCreate(ctx) {
  if (ctx.request.method === "GET") {
    const body = `<h1>Add a person</h1><div class="card">${personForm({ role: "volunteer" }, {}, "/admin/people")}</div>`;
    return page({ title: "Add a person", session: ctx.session, path: ctx.path, body });
  }
  const values = readPerson(await readForm(ctx.request));
  const errors = validatePerson(values);
  if (Object.keys(errors).length) {
    return page({
      title: "Add a person",
      session: ctx.session,
      path: ctx.path,
      status: 400,
      body: `<h1>Add a person</h1><div class="card">${personForm(values, errors, "/admin/people")}</div>`,
    });
  }
  const row = await createPerson(ctx.db, { name: ctx.session.name, userId: ctx.session.userId }, values);
  return redirect(`/admin/people/${row.id}?notice=saved`);
}

/**
 * @param {{ db: D1Database, session: { name: string, userId: string, roleId: string }, path: string, url: URL, request: Request }} ctx
 * @param {string} id
 */
export async function peopleOne(ctx, id) {
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const person = await getPerson(ctx.db, id);
  if (!person) return notFound(ctx.session, ctx.path);
  const actor = { name: ctx.session.name, userId: ctx.session.userId };
  if (ctx.request.method === "POST") {
    if (!hasRole(ctx.session, "admin")) return redirect(`/admin/people/${id}?notice=forbidden`);
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 40);
    if (action === "strike") {
      await strikePerson(ctx.db, actor, id);
      const signup = await getVolunteerSignupForPerson(ctx.db, id);
      if (signup && !signup.struck) await strikeVolunteerSignup(ctx.db, actor, signup.id);
      return redirectNotice(ctx.url, `/admin/people/${id}?notice=struck`);
    }
    if (action === "restore") {
      await restorePerson(ctx.db, actor, id);
      const signup = await getVolunteerSignupForPerson(ctx.db, id);
      if (signup) await restoreVolunteerSignup(ctx.db, actor, signup.id);
      return redirectNotice(ctx.url, `/admin/people/${id}?notice=restored`);
    }
    if (action === "contacted") {
      await markVolunteerContacted(ctx.db, actor, id);
      return redirectNotice(ctx.url, `/admin/people/${id}?notice=saved`);
    }
    const values = readPerson(form);
    const errors = validatePerson(values);
    if (Object.keys(errors).length) return renderPerson(ctx, { ...person, ...values, trained: values.trained ? 1 : 0 }, errors, 400);
    await updatePerson(ctx.db, actor, id, values);
    return redirectNotice(ctx.url, `/admin/people/${id}?notice=saved`);
  }
  return renderPerson(ctx, person, {}, 200);
}

/**
 * @param {URL} url
 * @param {string} location
 */
function redirectNotice(_url, location) {
  return redirect(location);
}

/**
 * @param {{ session: { name: string }, path: string, url: URL, db: D1Database }} ctx
 * @param {Record<string, any>} person
 * @param {Record<string, string>} errors
 * @param {number} status
 */
async function renderPerson(ctx, person, errors, status) {
  const parts = chicagoParts();
  const window = quarterWindow(parts.day);
  const related = person.id ? await assignmentsForPerson(ctx.db, person.id, window.listStart, window.endLocal) : { signups: [], invites: [] };
  const assignments = related.signups.length
    ? `<ul>${related.signups.map((row) => `<li class="${row.struck || row.event_struck ? "struck" : ""}"><a href="/admin/events/${esc(row.event_id)}">${esc(row.title)}</a> · ${esc(row.slot_role)} · ${esc(kindLabel(row.kind))}<br><span class="meta">${esc(formatRange(row.starts_at, row.ends_at))}</span></li>`).join("")}</ul>`
    : empty("No shifts or spots in the next 3 months.");
  const meetings = related.invites.length
    ? `<ul>${related.invites.map((row) => `<li class="${row.struck || row.event_struck ? "struck" : ""}"><a href="/admin/events/${esc(row.event_id)}">${esc(row.title)}</a> · ${esc(responseLabel(row.response))}<br><span class="meta">${esc(formatRange(row.starts_at, row.ends_at))}</span></li>`).join("")}</ul>`
    : empty("No meeting invitations in the next 3 months.");
  const signup = person.id ? await getVolunteerSignupForPerson(ctx.db, person.id) : null;
  const signupNote = signup && signup.status === "new" && !signup.struck
    ? `<form method="post" action="/admin/people/${esc(person.id)}" class="card">${hidden("_action", "contacted")}
        <h2>New sign-up <span class="badge">New</span></h2>
        <p>Interests: ${esc(signup.interests || "—")}</p>
        <p>Availability: ${esc(signup.hours || "—")}</p>
        <p>Comments: ${esc(signup.comments || "—")}</p>
        <p class="meta">Submitted ${esc(formatStamp(signup.created_at))}. <a href="/admin/history/volunteer_signups/${esc(signup.id)}">History</a></p>
        ${submit("Mark contacted")}
      </form>`
    : signup
      ? `<p class="meta">Website sign-up: ${esc(signup.status)}${signup.struck ? ", removed" : ""}. <a href="/admin/history/volunteer_signups/${esc(signup.id)}">History</a></p>`
      : "";
  const strike = person.struck
    ? `<form method="post" action="/admin/people/${esc(person.id)}">${hidden("_action", "restore")}${submit("Restore", "secondary")}</form>`
    : removeControl(`/admin/people/${person.id}`);
  const editor = hasRole(ctx.session, "admin");
  const body = `
    <h1 class="${person.struck ? "struck" : ""}">${esc(person.name || "Person")}${signup && signup.status === "new" && !signup.struck ? ' <span class="badge">New</span>' : ""} ${roleBadges(person.account_roles)}</h1>
    ${editor ? `<p class="actions"><a href="/admin/history/people/${esc(person.id)}">History</a> ${strike}</p>` : `<p class="meta">${esc(roleLabel(person.role))} · ${esc(person.email || person.phone || "No contact")}</p>`}
    ${person.struck ? removedNote(person.struck_by, person.struck_at ? formatStamp(person.struck_at) : "") : ""}
    ${editor ? signupNote : signup ? `<p class="meta">Website sign-up: ${esc(signup.status)}. Interests: ${esc(signup.interests || "—")}. Availability: ${esc(signup.hours || "—")}.</p>` : ""}
    ${editor ? `<div class="card">${personForm(person, errors, `/admin/people/${esc(person.id)}`)}</div>` : `<div class="card"><p>${esc(person.notes || "No notes.")}</p></div>`}
    <div class="grid">
      <section class="card"><h2>Next 3 months</h2>${assignments}</section>
      <section class="card"><h2>Meeting invitations</h2>${meetings}</section>
    </div>`;
  return page({
    title: person.name || "Person",
    session: ctx.session,
    path: ctx.path,
    notice: ctx.url.searchParams.get("notice"),
    status,
    body,
  });
}
