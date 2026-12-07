import { listNotifications, listRoles, listUsers, setEmailsEnabled, setIntakeEmailsEnabled } from "./data.js";
import { emailsEnabled, intakeEmailsEnabled } from "./mail.js";
import { runNotifications } from "./notify.js";
import { empty, esc, field, hidden, page, roleBadges, submit } from "./html.js";
import { formChecked, formText, readForm, redirect } from "./http.js";
import { chicagoParts, formatStamp, isDay } from "./time.js";

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL, request: Request, env: any }} ctx
 */
export async function settingsPage(ctx) {
  /** @type {any} */
  let preview = null;
  if (ctx.request.method === "POST") {
    const form = await readForm(ctx.request);
    const action = formText(form, "_action", 20);
    if (action === "dry-run") {
      const requested = formText(form, "today", 10);
      const today = isDay(requested) ? requested : chicagoParts().day;
      preview = await runNotifications(ctx.env, ctx.db, {
        today,
        dryRun: true,
        respectClock: false,
        origin: ctx.url.origin,
      });
      preview.today = today;
    } else {
      const actor = { name: ctx.session.name, userId: ctx.session.userId };
      const enabled = formChecked(form, "emails_enabled") ? "1" : "0";
      const intake = formChecked(form, "intake_emails_enabled") ? "1" : "0";
      await setEmailsEnabled(ctx.db, actor, enabled);
      await setIntakeEmailsEnabled(ctx.db, actor, intake);
      return redirect("/admin/settings?notice=saved");
    }
  }
  const [enabled, intake, roles, users] = await Promise.all([
    emailsEnabled(ctx.db),
    intakeEmailsEnabled(ctx.db),
    listRoles(ctx.db),
    listUsers(ctx.db),
  ]);
  const previewHtml = preview ? renderPreview(preview) : "";
  const body = `
    <h1>Settings</h1>
    <p class="meta">Signed in as ${esc(ctx.session.name)}. The office shares one password. The name from the login page is what shows up in the change history.</p>
    <form method="post" action="/admin/settings" class="card">
      ${hidden("_action", "save")}
      <h2>Email</h2>
      ${field({
        label: "Send notification email",
        name: "emails_enabled",
        type: "checkbox",
        checked: enabled,
        help: "Off until a chair turns it on. Reminders, RSVP mail, coverage alerts, office nudges, and thank-you notes all wait on this switch.",
      })}
      ${field({
        label: "Email admins on new event requests / volunteer sign-ups",
        name: "intake_emails_enabled",
        type: "checkbox",
        checked: intake,
        help: "Off until a chair turns it on. When it is on, bastropctygop@gmail.com is emailed for a new volunteer sign-up, and the morning job lists sign-ups still marked New. New event requests are emailed to admins and event coordinators even when this is off.",
      })}
      ${submit("Save settings")}
    </form>
    <form method="post" action="/admin/settings" class="card">
      ${hidden("_action", "dry-run")}
      <h2>Dry run</h2>
      <p class="help">Shows the mail the daily job would send. This never sends anything, even if the switch is on.</p>
      ${field({ label: "Pretend today is", name: "today", type: "date", value: chicagoParts().day, help: "Use the last day of a month to preview thank-you notes." })}
      ${submit("Run dry run", "secondary")}
      ${previewHtml}
    </form>
    <div class="card">
      <h2>What the morning job sends</h2>
      <ul>
        <li>Shift and volunteer-spot reminders, two days before and one day before.</li>
        <li>Meeting reminders for guests who did not say no.</li>
        <li>A daily note to event owners about spots that are still open.</li>
        <li>Once, early in the month, a nudge to precinct chairs with no office shift that month.</li>
        <li>On the last day of the month, a thank-you with each person's hours.</li>
        <li>When the intake switch is on, a morning note listing volunteer sign-ups still marked New. New event requests are emailed separately, as soon as they arrive.</li>
      </ul>
      <p class="help">The job runs at about 8:00 AM Central. <a href="/admin/notifications">Email log</a></p>
    </div>
    <div class="card">
      <h2>Roles</h2>
      <p class="help">A login can hold more than one of these roles. Admin can do every task. Event Coordinator can review event requests.</p>
      <table class="stack"><thead><tr><th>Role</th><th>What it is for</th></tr></thead><tbody>
        ${roles.map((role) => `<tr><td data-label="Role">${esc(role.name)}</td><td data-label="What it is for">${esc(role.description)}</td></tr>`).join("")}
      </tbody></table>
      <h2>Logins</h2>
      <table class="stack"><thead><tr><th>Name</th><th>Role</th><th>Kind</th></tr></thead><tbody>
        ${users.map((user) => `<tr><td data-label="Name">${esc(user.display_name)}</td><td data-label="Role">${roleBadges(user.role_ids)}</td><td data-label="Kind">${esc(user.login_kind)}</td></tr>`).join("")}
      </tbody></table>
    </div>`;
  return page({ title: "Settings", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}

/**
 * @param {any} preview
 */
function renderPreview(preview) {
  const rows = preview.planned.length
    ? `<table class="stack"><thead><tr><th>Kind</th><th>To</th><th>Subject</th></tr></thead><tbody>${preview.planned.map((item) => `<tr>
        <td data-label="Kind">${esc(item.kind)}</td>
        <td data-label="To">${esc(item.email)}</td>
        <td data-label="Subject">${esc(item.subject)}<details><summary>Message</summary><pre>${esc(item.body)}</pre></details></td>
      </tr>`).join("")}</tbody></table>`
    : empty(`Nothing would be sent for ${preview.today}.`);
  const gate = preview.emailsEnabled
    ? "The reminder switch is on. This dry run still did not send anything."
    : "The reminder switch is off, so those daily notes would not send.";
  const intakeGate = preview.intakeEmailsEnabled
    ? "The volunteer sign-up switch is on."
    : "The volunteer sign-up switch is off, so that morning note would not send.";
  return `<div class="notice">Dry run for ${esc(preview.today)}. Sent: 0. ${esc(gate)} ${esc(intakeGate)}</div>${rows}`;
}

/**
 * @param {{ db: D1Database, session: any, path: string, url: URL }} ctx
 */
export async function notificationsPage(ctx) {
  const rows = await listNotifications(ctx.db);
  const table = rows.length
    ? `<table class="stack"><thead><tr><th>When</th><th>Kind</th><th>To</th><th>Status</th><th>Subject</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td data-label="When">${esc(formatStamp(row.created_at))}</td>
        <td data-label="Kind">${esc(row.kind)}</td>
        <td data-label="To">${esc(row.recipient_email)}</td>
        <td data-label="Status">${esc(row.status)}</td>
        <td data-label="Subject">${esc(row.subject)}</td>
      </tr>`).join("")}</tbody></table>`
    : empty("No notification emails have been sent.");
  const body = `<h1>Email log</h1><p class="meta"><a href="/admin/settings">Back to settings</a></p><div class="card">${table}</div>`;
  return page({ title: "Email log", session: ctx.session, path: ctx.path, body });
}
