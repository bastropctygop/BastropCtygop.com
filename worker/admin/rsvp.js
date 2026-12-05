import { readRsvpToken } from "./auth.js";
import { getInvite, setInviteResponse } from "./data.js";
import { esc, field, hidden, page, submit } from "./html.js";
import { formText, readForm } from "./http.js";
import { formatRange } from "./time.js";

/**
 * @param {{ request: Request, env: { ADMIN_SESSION_SECRET?: string }, url: URL, db: D1Database }} ctx
 */
export async function rsvpPage(ctx) {
  const form = ctx.request.method === "POST" ? await readForm(ctx.request) : null;
  const token = form ? formText(form, "token", 2000) : (ctx.url.searchParams.get("token") || "").trim();
  const parsed = await readRsvpToken(ctx.env.ADMIN_SESSION_SECRET || "", token);
  if (!parsed) {
    return page({
      title: "RSVP",
      session: null,
      publicPage: true,
      status: 400,
      body: `<div class="card login-card"><h1>This RSVP link is not valid</h1><p>Ask the office for a new link if you still need to respond.</p></div>`,
    });
  }
  const invite = await getInvite(ctx.db, parsed.inviteId);
  if (!invite || invite.struck || invite.event_struck) {
    return page({
      title: "RSVP",
      session: null,
      publicPage: true,
      status: 400,
      body: `<div class="card login-card"><h1>This invitation is no longer active</h1><p>The meeting may have been updated. Contact the office if you have a question.</p></div>`,
    });
  }
  let notice = null;
  if (form) {
    const response = formText(form, "response", 10);
    if (["yes", "no", "maybe"].includes(response)) {
      await setInviteResponse(
        ctx.db,
        { name: invite.person_name, userId: null },
        invite.id,
        response,
      );
      invite.response = response;
      notice = "saved";
    }
  }
  const saved = notice === "saved" ? `<p class="notice">Your response is saved. You can change it with this same link.</p>` : "";
  const body = `<div class="card login-card">
    <h1>${esc(invite.event_title)}</h1>
    <p>${esc(formatRange(invite.starts_at, invite.ends_at))}</p>
    ${invite.location ? `<p>${esc(invite.location)}</p>` : ""}
    ${invite.description ? `<p>${esc(invite.description)}</p>` : ""}
    <p>Responding as <strong>${esc(invite.person_name)}</strong>.</p>
    ${saved}
    <form method="post" action="/rsvp">
      ${hidden("token", token)}
      ${field({
        label: "Will you attend?",
        name: "response",
        value: invite.response === "none" ? "yes" : invite.response,
        options: [
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
          { value: "maybe", label: "Maybe" },
        ],
      })}
      ${submit("Save response")}
    </form>
  </div>`;
  return page({ title: "RSVP", session: null, publicPage: true, body });
}
