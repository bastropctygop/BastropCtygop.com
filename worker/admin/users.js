import {
  createIndividualUser,
  findUserByUsername,
  listUsers,
  resetUserPassword,
  setUserActive,
} from "./data.js";
import { esc, field, hidden, notFound, page, submit } from "./html.js";
import { formChecked, formText, isUuid, readForm, redirect } from "./http.js";
import { hashPassword } from "./passwords.js";

const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/**
 * @param {{ session: { roleId: string, name: string }, path: string }} ctx
 */
function adminOnly(ctx) {
  if (ctx.session.roleId === "admin") return null;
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
  let values = { role: "admin", active: "1" };
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 40);
    const actor = { name: ctx.session.name, userId: ctx.session.userId };
    if (action !== "create") return redirect("/admin/users");
    values = {
      display_name: formText(form, "display_name", 80),
      username: formText(form, "username", 64).trim(),
      role: formText(form, "role", 40) || "admin",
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
    await setUserActive(ctx.db, actor, id, false);
    return redirect("/admin/users?notice=saved");
  }
  if (action === "reactivate") {
    await setUserActive(ctx.db, actor, id, true);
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
      return renderUsers(ctx, users, { role: "admin", active: "1" }, { [`password_${id}`]: error }, 400);
    }
    const record = await hashPassword(password);
    await resetUserPassword(ctx.db, actor, id, record);
    return redirect("/admin/users?notice=saved");
  }
  return redirect("/admin/users");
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
  if (values.role !== "admin") errors.role = "Admin is the only role that can sign in right now.";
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
      : `<form method="post" action="/admin/users/${esc(user.id)}" class="actions">
          ${hidden("_action", "reset-password")}
          <input type="password" name="password" autocomplete="new-password" aria-label="New password for ${esc(user.username || user.display_name)}" placeholder="New password">
          ${submit("Reset password", "secondary")}
          ${errors[`password_${user.id}`] ? `<p class="error">${esc(errors[`password_${user.id}`])}</p>` : ""}
        </form>
        <form method="post" action="/admin/users/${esc(user.id)}">
          ${hidden("_action", user.active ? "deactivate" : "reactivate")}
          ${submit(user.active ? "Deactivate" : "Reactivate", "quiet")}
        </form>
        <p><a href="/admin/history/users/${esc(user.id)}">History</a></p>`;
    return `<article class="card">
      <h2 class="${user.active ? "" : "struck"}">${esc(user.display_name)}</h2>
      <p class="meta">${shared ? "Shared office login" : esc(user.username || "No username")} · ${esc(user.role_name)} · ${user.active ? "Active" : "Inactive"}</p>
      ${actions}
    </article>`;
  }).join("");
  const body = `
    <h1>Users</h1>
    <p class="meta">Named accounts sign in with a username. The shared office password still works when the username is left blank. Passwords are not shown again after they are saved.</p>
    <form method="post" action="/admin/users" class="card">
      <h2>Add a user</h2>
      ${hidden("_action", "create")}
      ${field({ label: "Display name", name: "display_name", value: values.display_name || "", required: true, maxlength: 80, error: errors.display_name, help: "This name is written on the change history." })}
      ${field({ label: "Username", name: "username", value: values.username || "", required: true, maxlength: 64, autocomplete: "off", error: errors.username, help: "Letters, numbers, dots, underscores, or hyphens. Capitalization does not matter at sign-in." })}
      ${field({
        label: "Role",
        name: "role",
        value: values.role || "admin",
        options: [{ value: "admin", label: "Admin" }],
        error: errors.role,
      })}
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