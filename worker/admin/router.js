/**
 * Staff routes. Every /admin page and /api/admin request checks the session here.
 */
import {
  SHARED_USER_ID,
  clearSessionCookie,
  clientIp,
  cookieSecure,
  loginLimited,
  missingAdminSecrets,
  originAllowed,
  passwordsMatch,
  readSession,
  recordLoginFailure,
  sessionCookie,
} from "./auth.js";
import { aboutPage } from "./about.js";
import { calendarPage, calendarPrintPage, coveragePage, officePage } from "./calendar.js";
import { dashboardPage } from "./dashboard.js";
import { eventCreate, eventOne, inviteOne, signupOne, slotOne } from "./events.js";
import { historyPage } from "./history.js";
import { hoursOne, hoursPage } from "./hours.js";
import { field, page, problem, submit } from "./html.js";
import { CALENDAR_PRINT_SCRIPT } from "./calendar-print-script.js";
import { OFFICE_SCHEDULE_SCRIPT } from "./office-schedule-script.js";
import { PASSWORD_TOGGLE_SCRIPT } from "./password-toggle-script.js";
import { hasRole } from "./roles.js";
import { formText, isUuid, jsonResponse, readForm, redirect } from "./http.js";
import { verifyPassword } from "./passwords.js";
import { findUserByUsername } from "./data.js";
import { countPendingEventRequests } from "./intake-data.js";
import { peopleCreate, peopleList, peopleOne } from "./people.js";
import { requestAction, requestEdit, requestsPage } from "./requests.js";
import { rsvpPage } from "./rsvp.js";
import { shiftClaimPage, shiftOptOutPage } from "./shift-claim.js";
import { ensureSchema } from "./schema.js";
import { notificationsPage, settingsPage } from "./settings.js";
import { userOne, usersPage } from "./users.js";
import {
  voterMapActivity,
  voterMapAsset,
  voterMapCsv,
  voterMapData,
  voterMapPage,
  voterMapPrint,
  voterMapUpload,
} from "./voter-map.js";
import { runNotifications } from "./notify.js";
import { chicagoParts, isDay } from "./time.js";

const UUID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, ADMIN_PASSWORD?: string, ADMIN_SESSION_SECRET?: string }} env
 */
export async function handleAdminRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  try {
    const voterAsset = request.method === "GET" ? voterMapAsset(path) : null;
    if (voterAsset) return voterAsset;
    if ((path === "/admin/assets/password-toggle.js" || path === "/admin/assets/calendar-print.js" || path === "/admin/assets/office-schedule.js") && request.method === "GET") {
      const script = path.endsWith("calendar-print.js")
        ? CALENDAR_PRINT_SCRIPT
        : path.endsWith("office-schedule.js")
          ? OFFICE_SCHEDULE_SCRIPT
          : PASSWORD_TOGGLE_SCRIPT;
      return new Response(script, {
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow",
        },
      });
    }
    if (!env.DB) return problem("The staff database is not connected.", 500);
    await ensureSchema(env.DB);
    const db = env.DB;
    if (!["GET", "POST"].includes(request.method)) return methodNotAllowed(path);
    if (request.method === "POST" && !originAllowed(request, url)) {
      if (path.startsWith("/api/")) return jsonResponse({ ok: false, error: "Forbidden." }, 403);
      return problem("That request was blocked.", 403);
    }
    if (path === "/rsvp") return rsvpPage({ request, env, url, db });
    if (path === "/shift") return shiftClaimPage({ request, env, url, db });
    if (path === "/shift-optout") return shiftOptOutPage({ request, env, url, db });
    if (path === "/admin/login" && request.method === "POST") return handleLogin(request, env, url, db);
    if (path === "/admin/logout" && request.method === "POST") return handleLogout(url);
    const session = await readSession(request, env, db);
    if (path === "/admin" || path === "/admin/login") {
      if (request.method !== "GET") return methodNotAllowed(path);
      if (session) return redirect("/admin/dashboard");
      return loginPage(url);
    }
    if (path === "/api/admin" || path.startsWith("/api/admin/")) {
      if (!session) return jsonResponse({ ok: false, error: "Sign in required." }, 401);
      return handleApi({ request, env, url, db, path, session });
    }
    if (path !== "/admin" && !path.startsWith("/admin/")) return problem("Not found.", 404);
    if (!session) return redirect("/admin");
    session.pendingRequests = await countPendingEventRequests(db);
    return dispatch({ request, env, url, db, path, session });
  } catch (error) {
    const code = error && /** @type {{ code?: string }} */ (error).code;
    if (code === "too_large") {
      if (path.startsWith("/api/")) return jsonResponse({ ok: false, error: "That submission is too large." }, 413);
      return problem("That submission is too large.", 413);
    }
    console.error(
      JSON.stringify({
        message: "admin request failed",
        reason: error instanceof Error ? error.name : "error",
      }),
    );
    if (path.startsWith("/api/")) return jsonResponse({ ok: false, error: "Something went wrong." }, 500);
    return problem("Something went wrong. Please try again.", 500);
  }
}

/**
 * @param {string} path
 */
/**
 * @param {string} path
 * @param {string} method
 */
/**
 * Access is the union of every role on the account. Admin covers all of it.
 * @param {{ roleId?: string, roleIds?: string[] }} session
 * @param {string} path
 * @param {string} method
 */
function staffAllowed(session, path, method) {
  if (hasRole(session, "admin")) return true;
  if (hasRole(session, "event_coordinator") && coordinatorAllowed(path, method)) return true;
  if (hasRole(session, "precinct_chair") && chairAllowed(path, method)) return true;
  return false;
}

/**
 * Day-to-day pages for a precinct-chair login. Users, settings, and event-request approval stay off this list.
 * @param {string} path
 * @param {string} method
 */
function chairAllowed(path, method) {
  if (method === "GET" && (path === "/admin/dashboard" || path === "/admin/calendar" || path === "/admin/calendar/print" || path === "/admin/people" || path === "/admin/voter-map" || path === "/admin/voter-map/print" || path === "/admin/voter-map/csv" || path === "/admin/voter-map/data")) return true;
  if ((method === "GET" || method === "POST") && /^\/admin\/people\/[0-9a-f-]{36}$/i.test(path)) return true;
  if (/^\/admin\/events\/[0-9a-f-]{36}$/i.test(path) && (method === "GET" || method === "POST")) return true;
  return false;
}

function coordinatorAllowed(path, method) {
  if (method === "GET" && (path === "/admin/dashboard" || path === "/admin/calendar" || path === "/admin/calendar/print" || path === "/admin/office" || path === "/admin/about" || path === "/admin/requests" || path === "/admin/events" || path === "/admin/events/new" || path === "/admin/people")) {
    return true;
  }
  if ((method === "GET" || method === "POST") && /^\/admin\/people\/[0-9a-f-]{36}$/i.test(path)) return true;
  if (method === "POST" && (path === "/admin/office" || path === "/admin/events")) return true;
  if (/^\/admin\/requests\/[0-9a-f-]{36}(\/edit)?$/i.test(path)) return method === "GET" || method === "POST";
  if (/^\/admin\/events\/[0-9a-f-]{36}$/i.test(path) && (method === "GET" || method === "POST")) return true;
  if (method === "GET" && /^\/admin\/history\/(event_requests|events)\/[A-Za-z0-9_-]{1,80}$/.test(path)) return true;
  return false;
}

function methodNotAllowed(path) {
  if (path.startsWith("/api/")) {
    return jsonResponse({ ok: false, error: "Method not allowed." }, 405, { Allow: "GET, POST" });
  }
  return problem("That action is not available.", 405);
}

/**
 * @param {URL} url
 */
function loginPage(url) {
  const body = `<div class="card login-card">
    <h1>Staff login</h1>
    <p class="meta">Sign in with your username, or leave it blank to use the shared office password.</p>
    <form method="post" action="/admin/login">
      ${field({ label: "Username (leave blank to use the shared staff password)", name: "username", maxlength: 64, autocomplete: "username" })}
      ${field({ label: "Password", name: "password", type: "password", required: true, autocomplete: "current-password" })}
      ${field({ label: "Your name", name: "name", maxlength: 80, autocomplete: "name", help: "Only used for the shared password. Leave it blank to record those edits as Admin. A named account uses the name saved on that account." })}
      ${submit("Sign in")}
    </form>
  </div>`;
  const notice = url.searchParams.get("notice");
  const status = notice === "rate_limited" ? 429 : notice === "unavailable" ? 503 : 200;
  return page({ title: "Staff login", session: null, path: "/admin", notice, status, body });
}

/**
 * @param {Request} request
 * @param {{ ADMIN_PASSWORD?: string, ADMIN_SESSION_SECRET?: string }} env
 * @param {URL} url
 * @param {D1Database} db
 */
async function handleLogin(request, env, url, db) {
  const ip = clientIp(request);
  if (await loginLimited(db, ip)) return loginPage(new URL("/admin?notice=rate_limited", url));
  const missing = missingAdminSecrets(env);
  if (missing.length) {
    console.error(JSON.stringify({ message: "admin login unavailable", reason: missing }));
    return loginPage(new URL("/admin?notice=unavailable", url));
  }
  const form = await readForm(request);
  const username = formText(form, "username", 64).trim();
  const password = typeof form.get("password") === "string" ? String(form.get("password")).trim().slice(0, 1000) : "";
  const signedIn = username
    ? await namedLogin(db, username, password)
    : await sharedLogin(env, password, formText(form, "name", 80) || "Admin");
  if (!signedIn) {
    await recordLoginFailure(db, ip);
    console.error(JSON.stringify({ message: "admin login failed" }));
    return redirect("/admin?notice=bad_login");
  }
  const cookie = await sessionCookie(String(env.ADMIN_SESSION_SECRET), signedIn, cookieSecure(url));
  return redirect("/admin/dashboard", { "Set-Cookie": cookie });
}

/**
 * @param {D1Database} db
 * @param {string} username
 * @param {string} password
 */
async function namedLogin(db, username, password) {
  const user = await findUserByUsername(db, username);
  const matches = await verifyPassword(password, user || {});
  if (!user || !user.active || user.login_kind === "shared" || !matches) return null;
  return {
    userId: String(user.id),
    name: formTextName(user.display_name),
  };
}

/**
 * @param {string} value
 */
function formTextName(value) {
  const name = String(value || "").replace(/[\u0000\r\n]/g, " ").trim().slice(0, 80);
  return name || "Admin";
}

/**
 * @param {{ ADMIN_PASSWORD?: string }} env
 * @param {string} password
 * @param {string} name
 */
async function sharedLogin(env, password, name) {
  if (!(await passwordsMatch(password, String(env.ADMIN_PASSWORD || "")))) return null;
  return { userId: SHARED_USER_ID, name };
}

/**
 * @param {URL} url
 */
function handleLogout(url) {
  return redirect("/", { "Set-Cookie": clearSessionCookie(cookieSecure(url)) });
}

/**
 * @param {{ request: Request, env: any, url: URL, db: D1Database, path: string, session: any }} ctx
 */
async function handleApi(ctx) {
  if (ctx.path === "/api/admin/session" && ctx.request.method === "GET") {
    return jsonResponse({ ok: true, name: ctx.session.name, role: ctx.session.roleId, roles: ctx.session.roleIds || [ctx.session.roleId] });
  }
  if (ctx.path === "/api/admin/notifications/dry-run" && ctx.request.method === "POST") {
    if (!hasRole(ctx.session, "admin")) return jsonResponse({ ok: false, error: "Forbidden." }, 403);
    const form = await readForm(ctx.request);
    const requested = formText(form, "today", 10);
    const today = isDay(requested) ? requested : chicagoParts().day;
    const result = await runNotifications(ctx.env, ctx.db, {
      today,
      dryRun: true,
      respectClock: false,
      origin: ctx.url.origin,
    });
    return jsonResponse({
      ok: true,
      sent: result.sent,
      failed: result.failed || 0,
      reason: result.reason,
      emailsEnabled: result.emailsEnabled,
      planned: result.planned.map((item) => ({
        kind: item.kind,
        to: item.email,
        subject: item.subject,
        body: item.body,
        dedupeKey: item.dedupeKey,
      })),
    });
  }
  if (ctx.request.method !== "GET" && ctx.request.method !== "POST") return methodNotAllowed(ctx.path);
  return jsonResponse({ ok: false, error: "Not found." }, 404);
}

/**
 * @param {{ request: Request, env: any, url: URL, db: D1Database, path: string, session: any }} ctx
 */
async function dispatch(ctx) {
  const { path, request } = ctx;
  if (!staffAllowed(ctx.session, path, request.method)) {
    return page({
      title: "Not available",
      session: ctx.session,
      path,
      status: 403,
      body: `<div class="card"><h1>Not available</h1><p>That page is not included in this account's roles. An Admin can open every page. An Event Coordinator can use the dashboard, the calendar, and Event Requests.</p></div>`,
    });
  }
  let match;
  if (path === "/admin/about") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return aboutPage(ctx);
  }
  if (path === "/admin/dashboard") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return dashboardPage(ctx);
  }
  if (path === "/admin/calendar/print") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return calendarPrintPage(ctx);
  }
  if (path === "/admin/calendar") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return calendarPage(ctx);
  }
  if (path === "/admin/voter-map") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return voterMapPage(ctx);
  }
  if (path === "/admin/voter-map/data") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return voterMapData(ctx);
  }
  if (path === "/admin/voter-map/csv") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return voterMapCsv(ctx);
  }
  if (path === "/admin/voter-map/print") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return voterMapPrint(ctx);
  }
  if (path === "/admin/voter-map/upload") return voterMapUpload(ctx);
  if (path === "/admin/voter-map/activity") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return voterMapActivity(ctx);
  }
  if (path === "/admin/requests") return requestsPage(ctx);
  match = path.match(new RegExp(`^/admin/requests/${UUID}/edit$`, "i"));
  if (match) return requestEdit(ctx, match[1]);
  match = path.match(new RegExp(`^/admin/requests/${UUID}$`, "i"));
  if (match) return requestAction(ctx, match[1]);
  if (path === "/admin/office") return officePage(ctx);
  if (path === "/admin/coverage") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return coveragePage(ctx);
  }
  if (path === "/admin/people/new") return peopleCreate(ctx);
  if (path === "/admin/people") return request.method === "POST" ? peopleCreate(ctx) : peopleList(ctx);
  match = path.match(new RegExp(`^/admin/people/${UUID}$`, "i"));
  if (match && isUuid(match[1])) return peopleOne(ctx, match[1]);
  if (path === "/admin/events/new" || (path === "/admin/events" && request.method === "POST")) return eventCreate(ctx);
  if (path === "/admin/events") return redirect("/admin/calendar");
  match = path.match(new RegExp(`^/admin/events/${UUID}$`, "i"));
  if (match) return eventOne(ctx, match[1]);
  match = path.match(new RegExp(`^/admin/slots/${UUID}$`, "i"));
  if (match && request.method === "POST") return slotOne(ctx, match[1]);
  match = path.match(new RegExp(`^/admin/signups/${UUID}$`, "i"));
  if (match && request.method === "POST") return signupOne(ctx, match[1]);
  match = path.match(new RegExp(`^/admin/invites/${UUID}$`, "i"));
  if (match && request.method === "POST") return inviteOne(ctx, match[1]);
  if (path === "/admin/hours") return hoursPage(ctx);
  match = path.match(new RegExp(`^/admin/hours/${UUID}$`, "i"));
  if (match) return hoursOne(ctx, match[1]);
  if (path === "/admin/users") return usersPage(ctx);
  match = path.match(new RegExp(`^/admin/users/${UUID}$`, "i"));
  if (match && request.method === "POST") return userOne(ctx, match[1]);
  if (path === "/admin/settings") return settingsPage(ctx);
  if (path === "/admin/notifications") {
    if (request.method !== "GET") return methodNotAllowed(path);
    return notificationsPage(ctx);
  }
  match = path.match(/^\/admin\/history\/([a-z]+)\/([A-Za-z0-9_-]{1,80})$/);
  if (match && request.method === "GET") return historyPage(ctx, match[1], match[2]);
  return problem("That page is not in the staff area.", 404);
}
