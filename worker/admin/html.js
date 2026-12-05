/**
 * Server-rendered staff pages. Colors match the public site.
 */
import { htmlResponse } from "./http.js";

export const PERSON_ROLES = [
  ["precinct_chair", "Precinct chair"],
  ["volunteer", "Volunteer"],
  ["officer", "Officer"],
  ["election_worker", "Election worker"],
  ["other", "Other"],
];

export const EVENT_KINDS = [
  ["event", "Event"],
  ["meeting", "Meeting"],
  ["shift", "Office shift"],
];

export const RSVP_RESPONSES = [
  ["none", "No response"],
  ["yes", "Yes"],
  ["no", "No"],
  ["maybe", "Maybe"],
];

const NOTICES = {
  saved: "Saved.",
  struck: "Removed. It will stay visible, crossed out, and can be restored.",
  restored: "Restored.",
  signed_up: "Signed up.",
  already: "That person is already signed up.",
  invited: "Invitation saved.",
  minutes: "Minutes saved.",
  hours: "Hours saved.",
  synced: "Hours were filled in from completed shifts and slots.",
  completed: "Marked complete and hours were recorded.",
  completed_no_hours: "Marked complete. Add the hours by hand because this item has no length.",
  emails_off: "Email is turned off, so nothing was sent. You can still copy the RSVP link.",
  rsvp_sent: "RSVP email sent.",
  rsvp_none: "Nobody on this invitation list has an email address.",
  mail_failed: "The email could not be sent. Nothing was marked as sent.",
  logged_out: "You are signed out.",
  bad_login: "That password is not correct.",
  rate_limited: "Too many sign-in attempts from this network. Please wait 15 minutes and try again.",
  unavailable: "Sign-in is not available right now. Please try again later.",
  forbidden: "That request was blocked.",
};

const ERROR_NOTICES = new Set(["bad_login", "rate_limited", "unavailable", "forbidden", "mail_failed"]);

const NAV = [
  ["/admin/dashboard", "Dashboard"],
  ["/admin/calendar", "Calendar"],
  ["/admin/office", "Office"],
  ["/admin/people", "People"],
  ["/admin/hours", "Hours"],
  ["/admin/coverage", "Coverage"],
  ["/admin/settings", "Settings"],
  ["/admin/users", "Users"],
];

/**
 * Extra header menu. Add an item here to show it in the ☰ menu on every
 * signed-in page. `href` is a link. `action` is a same-origin form post.
 * @type {{ href?: string, action?: string, label: string }[]}
 */
const MENU = [
  { href: "/admin/about", label: "About" },
];

const BASE_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

const MENU_SCRIPT = `(function () {
  var button = document.querySelector(".menu-button");
  var panel = document.getElementById("staff-menu");
  if (!button || !panel) return;
  function open() {
    return button.getAttribute("aria-expanded") === "true";
  }
  function setOpen(next) {
    button.setAttribute("aria-expanded", next ? "true" : "false");
    button.setAttribute("aria-label", next ? "Close menu" : "Open menu");
    panel.hidden = !next;
    if (next) {
      var first = panel.querySelector("a, button");
      if (first) first.focus();
    }
  }
  button.addEventListener("click", function () {
    setOpen(!open());
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && open()) {
      setOpen(false);
      button.focus();
    }
  });
  document.addEventListener("click", function (event) {
    if (!open()) return;
    if (panel.contains(event.target) || button.contains(event.target)) return;
    setOpen(false);
  });
})();`;

/**
 * @param {unknown} value
 */
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * @param {string | null | undefined} code
 */
export function resolveNotice(code) {
  if (!code || !NOTICES[code]) return null;
  return { text: NOTICES[code], tone: ERROR_NOTICES.has(code) ? "error" : "info" };
}

/**
 * @param {string} kind
 */
export function kindLabel(kind) {
  return EVENT_KINDS.find(([value]) => value === kind)?.[1] || String(kind || "");
}

/**
 * @param {string} role
 */
export function roleLabel(role) {
  return PERSON_ROLES.find(([value]) => value === role)?.[1] || String(role || "");
}

/**
 * @param {string} response
 */
export function responseLabel(response) {
  return RSVP_RESPONSES.find(([value]) => value === response)?.[1] || String(response || "");
}

/**
 * @param {{ id: string, name: string, struck?: number }[]} people
 * @param {string | null | undefined} selected
 * @param {string} blankLabel
 */
export function personOptions(people, selected, blankLabel) {
  /** @type {{ value: string, label: string }[]} */
  const options = [{ value: "", label: blankLabel }];
  for (const person of people) {
    if (person.struck && person.id !== selected) continue;
    options.push({
      value: person.id,
      label: person.struck ? `${person.name} (removed)` : person.name,
    });
  }
  return options;
}

/**
 * @param {{ name: string } | null} session
 * @param {string} path
 */
export function notFound(session, path) {
  return page({
    title: "Not found",
    session,
    path,
    status: 404,
    body: `<div class="card"><h1>Not found</h1><p>That record is not in the staff area.</p></div>`,
  });
}

/**
 * @param {{ label: string, name: string, value?: unknown, type?: string, help?: string, error?: string, required?: boolean, options?: { value: string, label: string }[], textarea?: boolean, checked?: boolean, maxlength?: number, min?: string | number, max?: string | number, step?: string, autocomplete?: string }} opts
 */
export function field(opts) {
  const id = opts.name;
  const help = opts.help ? `<p class="help">${esc(opts.help)}</p>` : "";
  const error = opts.error ? `<p class="error">${esc(opts.error)}</p>` : "";
  if (opts.type === "checkbox") {
    const checked = opts.checked ? " checked" : "";
    return `<div class="form-row check"><label><input type="checkbox" id="${esc(id)}" name="${esc(opts.name)}" value="1"${checked}> ${esc(opts.label)}</label>${help}${error}</div>`;
  }
  const requiredMark = opts.required ? " *" : "";
  const label = `<label for="${esc(id)}">${esc(opts.label)}${requiredMark}</label>`;
  let control = "";
  if (opts.textarea) {
    control = `<textarea id="${esc(id)}" name="${esc(opts.name)}" maxlength="${opts.maxlength || 5000}">${esc(opts.value || "")}</textarea>`;
  } else if (opts.options) {
    const options = opts.options
      .map((option) => {
        const selected = String(option.value) === String(opts.value ?? "") ? " selected" : "";
        return `<option value="${esc(option.value)}"${selected}>${esc(option.label)}</option>`;
      })
      .join("");
    control = `<select id="${esc(id)}" name="${esc(opts.name)}">${options}</select>`;
  } else {
    const type = opts.type || "text";
    const required = opts.required ? " required" : "";
    const step = opts.step ? ` step="${esc(opts.step)}"` : "";
    const min = opts.min != null ? ` min="${esc(opts.min)}"` : "";
    const max = opts.max != null ? ` max="${esc(opts.max)}"` : "";
    const maxlength = opts.maxlength ? ` maxlength="${Number(opts.maxlength)}"` : "";
    const autocomplete = opts.autocomplete ? ` autocomplete="${esc(opts.autocomplete)}"` : "";
    control = `<input id="${esc(id)}" name="${esc(opts.name)}" type="${esc(type)}" value="${esc(opts.value || "")}"${required}${step}${min}${max}${maxlength}${autocomplete}>`;
  }
  return `<div class="form-row">${label}${control}${help}${error}</div>`;
}

/**
 * @param {string} name
 * @param {unknown} value
 */
export function hidden(name, value) {
  return `<input type="hidden" name="${esc(name)}" value="${esc(value ?? "")}">`;
}

/**
 * @param {string} label
 * @param {string} [className]
 */
export function submit(label, className = "") {
  return `<button type="submit" class="${esc(className)}">${esc(label)}</button>`;
}

/** Shown beside every Remove button. The row is kept. */
export const REMOVE_HELP = "Remove this item? It will stay visible, crossed out, and can be restored.";

/**
 * @param {string} action
 */
export function removeControl(action) {
  return `<form method="post" action="${esc(action)}">${hidden("_action", "strike")}<p class="help">${esc(REMOVE_HELP)}</p>${submit("Remove", "quiet")}</form>`;
}

/**
 * @param {unknown} name
 * @param {string} [when]
 */
export function removedNote(name, when) {
  const who = esc(name || "someone");
  const dated = when ? ` on ${esc(when)}` : "";
  return `<p class="notice">Removed by ${who}${dated}.</p>`;
}

/**
 * @param {string} text
 */
export function empty(text) {
  return `<p class="empty">${esc(text)}</p>`;
}

/**
 * @param {{ title: string, session: { name: string } | null, path?: string, body: string, notice?: string | null }} opts
 */
export function layout(opts) {
  const notice = typeof opts.notice === "string" ? resolveNotice(opts.notice) : null;
  const path = opts.path || "";
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const nav = opts.publicPage
    ? ""
    : opts.session
      ? `<nav aria-label="Staff">${NAV.map(([href, label]) => {
          const on = path === href || path.startsWith(`${href}/`);
          return `<a href="${href}"${on ? ' aria-current="page"' : ""}>${label}</a>`;
        }).join("")}</nav>
        ${staffMenu(path, opts.session.roleId)}
        <form method="post" action="/admin/logout" class="logout">${hidden("_action", "logout")}<button type="submit">Log out</button></form>`
      : `<a class="site-link" href="/">Back to the website</a>`;
  const script = opts.session && !opts.publicPage
    ? `<script nonce="${nonce}">${MENU_SCRIPT}</script>`
    : "";
  const brand = opts.publicPage
    ? `<a class="brand" href="/"><small>Bastrop County Republican Party</small>Meeting RSVP</a>`
    : `<a class="brand" href="${opts.session ? "/admin/dashboard" : "/admin"}"><small>Bastrop County Republican Party</small>Staff area</a>`;
  const banner = notice ? `<p class="notice ${notice.tone}" role="status">${esc(notice.text)}</p>` : "";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(opts.title)}${opts.publicPage ? " | Bastrop County Republican Party" : " | BCRP Staff"}</title>
  <link rel="icon" href="/favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Libre+Baskerville:wght@700&display=swap" rel="stylesheet">
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, "Segoe UI", Roboto, sans-serif; color: #1A1A1A; background: #F5F5F5; line-height: 1.5; }
    a { color: #0D3B66; }
    .skip { position: absolute; left: -999px; top: 0; background: #0D3B66; color: #fff; padding: 0.5rem 1rem; z-index: 5; }
    .skip:focus { left: 0; }
    header.top { background: #0D3B66; color: #fff; border-bottom: 4px solid #F2B705; }
    .top-inner { max-width: 1100px; margin: 0 auto; padding: 0.85rem 1rem; display: flex; flex-wrap: wrap; gap: 0.75rem 1rem; align-items: center; justify-content: space-between; }
    .brand { color: #fff; text-decoration: none; font-weight: 800; letter-spacing: 0.01em; }
    .brand small { display: block; font-weight: 600; color: #F2B705; letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.68rem; }
    nav { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    nav a { color: #fff; text-decoration: none; font-size: 0.92rem; font-weight: 600; padding: 0.45rem 0.6rem; border-radius: 0.4rem; min-height: 44px; display: inline-flex; align-items: center; }
    nav a[aria-current="page"], nav a:hover { background: rgba(255,255,255,0.12); }
    .logout button, .site-link, .menu-button { background: transparent; color: #fff; border: 1px solid rgba(255,255,255,0.45); border-radius: 0.4rem; min-height: 44px; padding: 0.4rem 0.75rem; font: inherit; font-weight: 700; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
    .menu { position: relative; }
    .menu-button { min-width: 44px; justify-content: center; font-size: 1.35rem; line-height: 1; padding: 0 0.75rem; }
    .menu-panel { position: absolute; right: 0; top: calc(100% + 0.45rem); z-index: 30; min-width: 14rem; background: #fff; color: #1A1A1A; border: 1px solid #E5E5E5; border-radius: 0.65rem; box-shadow: 0 10px 20px rgba(0,0,0,0.14); padding: 0.35rem; }
    .menu-panel a, .menu-panel button { width: 100%; justify-content: flex-start; background: transparent; color: #0D3B66; border: 0; border-radius: 0.4rem; text-decoration: none; font-weight: 700; }
    .menu-panel a:hover, .menu-panel button:hover, .menu-panel a[aria-current="page"] { background: #F5F5F5; }
    .guide h2 { scroll-margin-top: 1rem; }
    .toc ol { margin: 0; padding-left: 1.2rem; }
    .toc li { margin: 0.3rem 0; }
    .guide h3 { color: #0D3B66; font-size: 1.02rem; margin: 1rem 0 0.35rem; }
    .wrap { max-width: 1100px; margin: 0 auto; padding: 1.25rem 1rem 3rem; }
    h1 { font-family: "Libre Baskerville", Georgia, serif; color: #0D3B66; font-size: 1.8rem; line-height: 1.25; margin: 0 0 0.75rem; }
    h2 { color: #0D3B66; font-size: 1.15rem; margin: 0 0 0.75rem; }
    .card { background: #fff; border: 1px solid #E5E5E5; border-radius: 0.75rem; padding: 1rem; margin-bottom: 1rem; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem; }
    .notice { border-radius: 0.5rem; padding: 0.75rem 1rem; margin: 0 0 1rem; background: #fff; border-left: 4px solid #0D3B66; }
    .notice.error { border-left-color: #B72436; }
    label { display: block; font-weight: 700; margin-bottom: 0.25rem; }
    .help, .empty, .meta { color: #4A4A4A; font-size: 0.92rem; }
    .error { color: #9A1C2C; font-size: 0.9rem; margin: 0.25rem 0 0; }
    input, select, textarea { width: 100%; max-width: 40rem; font: inherit; font-size: 16px; padding: 0.65rem 0.7rem; border: 1px solid #E5E5E5; border-radius: 0.5rem; background: #fff; color: #1A1A1A; }
    textarea { min-height: 8rem; }
    .form-row { margin-bottom: 0.9rem; }
    .check label, label.check { font-weight: 600; display: flex; gap: 0.5rem; align-items: center; }
    .actions input, .actions select { width: auto; max-width: 14rem; flex: 1 1 8rem; }
    .check input { width: 1.1rem; height: 1.1rem; max-width: none; }
    button, .button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0.5rem 0.9rem; border-radius: 0.5rem; border: 0; background: #B72436; color: #fff; font: inherit; font-weight: 700; cursor: pointer; text-decoration: none; }
    button.secondary, a.secondary { background: #fff; color: #0D3B66; border: 1px solid #0D3B66; }
    button.quiet, a.quiet { background: #fff; color: #9A1C2C; border: 1px solid #E5E5E5; }
    .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.55rem 0.45rem; border-bottom: 1px solid #E5E5E5; vertical-align: top; }
    th { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: #4A4A4A; }
    .struck { text-decoration: line-through; opacity: 0.72; }
    .badge { display: inline-block; font-size: 0.75rem; font-weight: 700; padding: 0.1rem 0.4rem; border-radius: 999px; background: #F5F5F5; color: #0D3B66; }
    .gap { color: #9A1C2C; font-weight: 700; white-space: nowrap; }
    .ok { color: #0D3B66; font-weight: 700; }
    .cal-head, .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
    .cal-head span { text-align: center; font-size: 0.72rem; font-weight: 700; color: #4A4A4A; }
    .cal-day { min-height: 4.6rem; background: #fff; border: 1px solid #E5E5E5; border-radius: 0.4rem; padding: 0.25rem; }
    .cal-day.empty { background: transparent; border-color: transparent; }
    .cal-day.today { outline: 2px solid #0D3B66; }
    .cal-num { font-size: 0.75rem; font-weight: 700; color: #4A4A4A; }
    .cal-event { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; color: #0D3B66; background: #F5F5F5; border-left: 3px solid #B72436; padding: 0.1rem 0.25rem; margin-top: 0.15rem; border-radius: 0.2rem; font-size: 0.72rem; }
    .cal-event.meeting { border-left-color: #0D3B66; }
    .cal-event.shift { border-left-color: #F2B705; }
    .login-card { max-width: 28rem; margin: 1.5rem auto; }
    .diff { font-size: 0.92rem; margin: 0.35rem 0; }
    .diff s, .before { color: #6B7280; }
    a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 3px solid #F2B705; outline-offset: 2px; }
    @media (max-width: 700px) {
      h1 { font-size: 1.45rem; }
      .cal-day { min-height: 3.2rem; }
      table.stack thead { display: none; }
      table.stack tr { display: block; margin-bottom: 0.75rem; border: 1px solid #E5E5E5; border-radius: 0.75rem; }
      table.stack td { display: block; border: 0; padding: 0.35rem 0.75rem; }
      table.stack td::before { content: attr(data-label); display: block; font-size: 0.72rem; font-weight: 700; color: #4A4A4A; text-transform: uppercase; letter-spacing: 0.03em; }
      table.stack td:first-child { padding-top: 0.7rem; }
      table.stack td:last-child { padding-bottom: 0.7rem; }
    }
  </style>
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <div class="top-inner">
      ${brand}
      ${nav}
    </div>
  </header>
  <main id="main" class="wrap">
    ${banner}
    ${opts.body}
  </main>
  ${script}
</body>
</html>`;
  return { html, nonce, hasScript: Boolean(script) };
}

/**
 * @param {string} path
 * @param {string} [roleId]
 */
function staffMenu(path, roleId) {
  const items = MENU.filter((item) => !item.admin || roleId === "admin").map((item) => {
    if (item.action) {
      return `<form method="post" action="${esc(item.action)}">${hidden("_action", "logout")}<button type="submit">${esc(item.label)}</button></form>`;
    }
    const href = item.href || "/admin/dashboard";
    const on = path === href || path.startsWith(`${href}/`);
    return `<a href="${esc(href)}" role="menuitem"${on ? ' aria-current="page"' : ""}>${esc(item.label)}</a>`;
  }).join("");
  return `<div class="menu">
    <button type="button" class="menu-button" aria-expanded="false" aria-controls="staff-menu" aria-haspopup="menu" aria-label="Open menu">☰</button>
    <div id="staff-menu" class="menu-panel" role="menu" hidden>${items}</div>
  </div>`;
}

/**
 * @param {{ title: string, session: { name: string } | null, path?: string, body: string, notice?: string | null, status?: number, headers?: Record<string, string> }} opts
 */
export function page(opts) {
  const rendered = layout(opts);
  const headers = { ...(opts.headers || {}) };
  if (rendered.hasScript) {
    headers["Content-Security-Policy"] = `${BASE_CSP}; script-src 'nonce-${rendered.nonce}'`;
  }
  return htmlResponse(rendered.html, opts.status || 200, headers);
}

/**
 * @param {string} message
 * @param {number} [status]
 */
export function problem(message, status = 400) {
  return page({
    title: "Staff area",
    session: null,
    body: `<div class="card"><h1>Staff area</h1><p>${esc(message)}</p></div>`,
    status,
  });
}
