import {
  createIndividualUser,
  findUserByUsername,
  listUsers,
  resetUserPassword,
  setUserActive,
  setUserProfile,
} from "./data.js";
import { esc, field, hidden, notFound, page, passwordInput, roleBadges, submit } from "./html.js";
import { formChecked, formList, formText, isUuid, readForm, redirect } from "./http.js";
import { hashPassword } from "./passwords.js";
import { ACCOUNT_ROLES, sortRoles } from "./roles.js";

const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {{ session: { roleId: string, name: string }, path: string }} ctx
 */
function adminOnly(ctx) {
  const roles = ctx.session.roleIds || [ctx.session.roleId];
  if (roles.includes("admin")) return null;
  return page({
    title: "Users",
    session: ctx.session,
    path: ctx.path,
    status: 403,
    body: `<div class="card"><h1>Users</h1><p>Only an admin can open this page.</p></div>`,
  });
}

/**
 * @param {string} value
 */
function cleanPassword(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request }} ctx
 */
export async function usersPage(ctx) {
  const denied = adminOnly(ctx);
  if (denied) return denied;
  /** @type {Record<string, string>} */
  let errors = {};
  /** @type {Record<string, string>} */
  let values = { roles: ["admin"], active: "1" };
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 40);
    const actor = { name: ctx.session.name, userId: ctx.session.userId };
    if (action !== "create") return redirect("/admin/users");
    values = {
      display_name: formText(form, "display_name", 80),
      username: formText(form, "username", 64).trim(),
      email: formText(form, "email", 254),
      roles: sortRoles(formList(form, "roles")),
      active: formChecked(form, "active") ? "1" : "0",
    };
    const password = cleanPassword(form.get("password"));
    errors = validateNewUser(values, password);
    if (!errors.username) {
      const taken = await findUserByUsername(ctx.db, values.username);
      if (taken) errors.username = "That username is already used.";
    }
    if (!Object.keys(errors).length) {
      const record = await hashPassword(password);
      await createIndividualUser(
        ctx.db,
        actor,
        {
          display_name: values.display_name,
          username: values.username,
          email: values.email,
          roleIds: values.roles,
          active: values.active === "1",
        },
        record,
      );
      return redirect("/admin/users?notice=saved");
    }
  }
  return renderUsers(ctx, await listUsers(ctx.db), values, errors, errors && Object.keys(errors).length ? 400 : 200);
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request }} ctx
 * @param {string} id
 */
export async function userOne(ctx, id) {
  const denied = adminOnly(ctx);
  if (denied) return denied;
  if (!isUuid(id)) return notFound(ctx.session, ctx.path);
  const users = await listUsers(ctx.db);
  const user = users.find((row) => row.id === id);
  if (!user) return notFound(ctx.session, ctx.path);
  const form = await readForm(ctx.request);
  const action = formText(form, "_action", 40);
  const actor = { name: ctx.session.name, userId: ctx.session.userId };
  if (user.login_kind === "shared") return redirect("/admin/users");
  if (action === "deactivate") {
    const result = await setUserActive(ctx.db, actor, id, false);
    if (result && result.error === "last_admin") {
      return renderUsers(ctx, users, { roles: ["admin"], active: "1" }, {
        [`active_${id}`]: "This is the last active Admin. Keep it active, or give Admin to someone else first.",
      }, 400);
    }
    return redirect("/admin/users?notice=saved");
  }
  if (action === "reactivate") {
    await setUserActive(ctx.db, actor, id, true);
    return redirect("/admin/users?notice=saved");
  }
  if (action === "save-profile") {
    const email = formText(form, "email", 254);
    const roles = sortRoles(formList(form, "roles"));
    /** @type {Record<string, string>} */
    const profileErrors = {};
    if (email && !EMAIL_RE.test(email)) profileErrors[`email_${id}`] = "Enter a valid email address, or leave it blank.";
    if (!roles.length) profileErrors[`roles_${id}`] = "Choose at least one role.";
    else if (roles.some((role) => !ACCOUNT_ROLES.some((item) => item.value === role))) {
      profileErrors[`roles_${id}`] = "Choose a role from the list.";
    }
    if (Object.keys(profileErrors).length) {
      const shown = users.map((row) => (row.id === id ? { ...row, email, role_ids: roles } : row));
      return renderUsers(ctx, shown, { roles: ["admin"], active: "1" }, profileErrors, 400);
    }
    const saved = await setUserProfile(ctx.db, actor, id, { email, roleIds: roles });
    if (saved && saved.error === "last_admin") {
      const shown = users.map((row) => (row.id === id ? { ...row, email, role_ids: roles } : row));
      return renderUsers(ctx, shown, { roles: ["admin"], active: "1" }, {
        [`roles_${id}`]: "You are the last Admin. Keep the Admin role on your own account.",
      }, 400);
    }
    return redirect("/admin/users?notice=saved");
  }
  if (action === "reset-password") {
    const password = cleanPassword(form.get("password"));
    const error = password.length < 4
      ? "Use at least 4 characters."
      : password.length > 200
        ? "Use 200 characters or fewer."
        : "";
    if (error) {
      return renderUsers(ctx, users, { roles: ["admin"], active: "1" }, { [`password_${id}`]: error }, 400);
    }
    const record = await hashPassword(password);
    await resetUserPassword(ctx.db, actor, id, record);
    return redirect("/admin/users?notice=saved");
  }
  return redirect("/admin/users");
}

/**
 * @param {string[]} selected
 * @param {string} [error]
 */
function roleChecks(selected, error, idSuffix) {
  const chosen = new Set(selected);
  const labelId = `roles-label-${idSuffix}`;
  const boxes = ACCOUNT_ROLES.map((role) => `<label class="check"><input type="checkbox" name="roles" value="${esc(role.value)}"${chosen.has(role.value) ? " checked" : ""}> ${esc(role.label)}</label>`).join("");
  return `<div class="form-row"><span id="${labelId}">Roles</span><div aria-labelledby="${labelId}">${boxes}</div>${error ? `<p class="error">${esc(error)}</p>` : ""}<p class="help">A person can hold more than one role. Choose at least one. Admin can do everything. Event Coordinator can review requests. Someone with both can do everything.</p></div>`;
}

/**
 * @param {Record<string, string>} values
 * @param {string} password
 */
function validateNewUser(values, password) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!values.display_name) errors.display_name = "Enter the name that should appear in the history.";
  if (!USERNAME_RE.test(values.username)) {
    errors.username = "Use letters, numbers, dots, underscores, or hyphens, up to 64 characters.";
  }
  if (!values.roles.length) errors.roles = "Choose at least one role.";
  else if (values.roles.some((role) => !ACCOUNT_ROLES.some((item) => item.value === role))) errors.roles = "Choose a role from the list.";
  if (values.email && !EMAIL_RE.test(values.email)) errors.email = "Enter a valid email address, or leave it blank.";
  if (password.length < 4) errors.password = "Use at least 4 characters.";
  else if (password.length > 200) errors.password = "Use 200 characters or fewer.";
  return errors;
}

/**
 * @param {{ session: any, path: string, url: URL }} ctx
 * @param {any[]} users
 * @param {Record<string, string>} values
 * @param {Record<string, string>} errors
 * @param {number} status
 */
function renderUsers(ctx, users, values, errors, status) {
  const rows = users.map((user) => {
    const shared = user.login_kind === "shared";
    const actions = shared
      ? `<p class="help">This is the shared office login. Its password is the office password, not one stored on this page.</p>`
      : `<form method="post" action="/admin/users/${esc(user.id)}">
          ${hidden("_action", "save-profile")}
          ${field({ label: "Email", name: "email", type: "email", value: user.email || "", maxlength: 254, error: errors[`email_${user.id}`], help: "Used for new event-request notices. Approval mail to a submitter does not use this address." })}
          ${roleChecks(user.role_ids || [], errors[`roles_${user.id}`], user.id)}
          ${submit("Save roles and email", "secondary")}
        </form>
        <form method="post" action="/admin/users/${esc(user.id)}" class="actions">
          ${hidden("_action", "reset-password")}
          ${passwordInput({ name: "password", autocomplete: "new-password", ariaLabel: `New password for ${user.username || user.display_name}`, placeholder: "New password" })}
          ${submit("Reset password", "secondary")}
          ${errors[`password_${user.id}`] ? `<p class="error">${esc(errors[`password_${user.id}`])}</p>` : ""}
          ${errors[`active_${user.id}`] ? `<p class="error">${esc(errors[`active_${user.id}`])}</p>` : ""}
        </form>
        <form method="post" action="/admin/users/${esc(user.id)}">
          ${hidden("_action", user.active ? "deactivate" : "reactivate")}
          ${submit(user.active ? "Deactivate" : "Reactivate", "quiet")}
        </form>
        <p><a href="/admin/history/users/${esc(user.id)}">History</a></p>`;
    return `<article class="card">
      <h2 class="${user.active ? "" : "struck"}">${esc(user.display_name)} ${roleBadges(shared ? ["admin"] : user.role_ids)}</h2>
      <p class="meta">${shared ? "Shared office login" : esc(user.username || "No username")} · ${user.email ? esc(user.email) : "No email"} · ${user.active ? "Active" : "Inactive"}</p>
      ${actions}
    </article>`;
  }).join("");
  const body = `
    <h1>Users</h1>
    <p class="meta">Named accounts sign in with a username and can hold more than one role. The shared office password still works when the username is left blank. Passwords are not shown again after they are saved.</p>
    <form method="post" action="/admin/users" class="card">
      <h2>Add a user</h2>
      ${hidden("_action", "create")}
      ${field({ label: "Display name", name: "display_name", value: values.display_name || "", required: true, maxlength: 80, error: errors.display_name, help: "This name is written on the change history." })}
      ${field({ label: "Username", name: "username", value: values.username || "", required: true, maxlength: 64, autocomplete: "off", error: errors.username, help: "Letters, numbers, dots, underscores, or hyphens. Capitalization does not matter at sign-in." })}
      ${field({ label: "Email", name: "email", type: "email", value: values.email || "", maxlength: 254, error: errors.email, help: "Optional. Active admins and event coordinators with an email are notified when a new event request arrives." })}
      ${roleChecks(values.roles || [], errors.roles, "new")}
      ${field({ label: "Active", name: "active", type: "checkbox", checked: values.active !== "0", help: "An inactive account cannot sign in." })}
      ${field({ label: "Password", name: "password", type: "password", autocomplete: "new-password", required: true, error: errors.password, help: "At least 4 characters. Capitalization matters. Spaces at the start or end are removed." })}
      ${submit("Create user")}
    </form>
    ${rows}`;
  return page({
    title: "Users",
    session: ctx.session,
    path: ctx.path,
    notice: ctx.url.searchParams.get("notice"),
    status,
    body,
  });
}