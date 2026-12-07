/**
 * Public /events and the homepage upcoming list.
 * Static events come from the build manifest. Approved calendar events
 * (not office shifts) are read from D1 on each request.
 */
import { ensureSchema } from "./admin/schema.js";

const CACHE = "public, max-age=60, must-revalidate";

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, ASSETS: { fetch: (input: Request | string) => Promise<Response> } }} env
 * @param {string} path
 */
export async function handlePublicEvents(request, env, path) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const url = new URL(request.url);
  const approved = path.match(/^\/events\/approved\/([0-9a-f-]{36})$/i);
  if (approved) return approvedEventPage(request, env, approved[1], url);
  if (path !== "/" && path !== "/events") return env.ASSETS.fetch(request);

  const assetUrl = new URL(path === "/" ? "/" : "/events/", url);
  const shell = await env.ASSETS.fetch(new Request(assetUrl, request));
  if (!shell.ok) return shell;
  const marker = path === "/" ? "HOME_EVENTS" : "PUBLIC_EVENTS";
  let html = await shell.text();
  if (!html.includes(`<!--${marker}_START-->`)) return htmlResponse(html, shell.status);
  try {
    const events = await mergedEvents(env, url);
    const today = chicagoToday();
    const upcoming = events.filter((event) => !event.listingOnly && event.date >= today).sort(bySoonest);
    const past = events.filter((event) => event.listingOnly || event.date < today).sort(byNewest);
    const block = path === "/" ? homeBlock(upcoming) : eventsPageBlock(upcoming, past);
    html = replaceMarker(html, marker, block);
  } catch (error) {
    console.error(JSON.stringify({ message: "public events render failed", reason: error instanceof Error ? error.name : "error" }));
  }
  return htmlResponse(html, 200);
}

/**
 * @param {{ DB?: D1Database, ASSETS: { fetch: (input: Request | string) => Promise<Response> } }} env
 * @param {URL} url
 */
async function mergedEvents(env, url) {
  const staticEvents = await loadStaticEvents(env, url);
  let dynamic = [];
  if (env.DB) {
    await ensureSchema(env.DB);
    const result = await env.DB.prepare(
      `SELECT id, title, description, location, starts_at, kind
       FROM events
       WHERE struck = 0 AND kind IN ('event', 'meeting')
       ORDER BY starts_at ASC`,
    ).all();
    dynamic = (result.results || []).map((row) => {
      const starts = String(row.starts_at || "");
      return {
        id: String(row.id),
        title: String(row.title || "Event"),
        date: starts.slice(0, 10),
        time: formatClock(starts.slice(11, 16)),
        location: String(row.location || ""),
        category: row.kind === "meeting" ? "Meeting" : "Community",
        description: String(row.description || ""),
        listingOnly: false,
        href: `/events/approved/${row.id}/`,
      };
    }).filter((event) => /^\d{4}-\d{2}-\d{2}$/.test(event.date));
  }
  return [...staticEvents, ...dynamic];
}

/**
 * @param {{ ASSETS: { fetch: (input: Request | string) => Promise<Response> } }} env
 * @param {URL} url
 */
async function loadStaticEvents(env, url) {
  const response = await env.ASSETS.fetch(new URL("/events-index.json", url));
  if (!response.ok) return [];
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, ASSETS: { fetch: (input: Request | string) => Promise<Response> } }} env
 * @param {string} id
 * @param {URL} url
 */
async function approvedEventPage(request, env, id, url) {
  if (!env.DB) return env.ASSETS.fetch(request);
  await ensureSchema(env.DB);
  const row = await env.DB.prepare(
    "SELECT id, title, description, location, starts_at, ends_at, kind, struck FROM events WHERE id = ?",
  ).bind(id).first();
  if (!row || row.struck || !["event", "meeting"].includes(String(row.kind))) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const shell = await env.ASSETS.fetch(new Request(new URL("/events/", url), request));
  if (!shell.ok) return shell;
  const starts = String(row.starts_at || "");
  const date = starts.slice(0, 10);
  const time = formatClock(starts.slice(11, 16));
  const body = `<section class="py-10 lg:py-16"><div class="container max-w-3xl">
    <p class="mb-4"><a href="/events/" class="text-navy font-semibold hover:text-red-primary">Events</a></p>
    <h1 class="text-3xl lg:text-4xl font-extrabold text-text-primary mb-4">${esc(row.title)}</h1>
    <p class="text-lg text-text-secondary mb-2">${esc(longDate(date))}${time ? ` · ${esc(time)}` : ""}</p>
    ${row.location ? `<p class="text-text-secondary mb-6">${esc(row.location)}</p>` : ""}
    <div class="bg-white rounded-xl border border-gray-200 p-6 text-text-primary whitespace-pre-wrap">${esc(row.description || "")}</div>
  </div></section>`;
  let html = await shell.text();
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(row.title)} | Bastrop County Republican Party</title>`);
  html = html.replace(/<main id="main-content">[\s\S]*?<\/main>/, `<main id="main-content">${body}</main>`);
  return htmlResponse(html, 200);
}

/**
 * @param {any[]} upcoming
 * @param {any[]} past
 */
function eventsPageBlock(upcoming, past) {
  return `${section("Upcoming Events", upcoming.length ? cards(upcoming) : emptyUpcoming())}
    ${past.length ? section("Past events", cards(past)) : ""}`;
}

/**
 * @param {any[]} upcoming
 */
function homeBlock(upcoming) {
  const viewAll = upcoming.length
    ? `<a href="/events/" class="text-sm font-medium text-navy hover:text-red-primary transition-colors inline-flex items-center gap-1">View All <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 8l4 4m0 0l-4 4m4-4H3"></path></svg></a>`
    : "";
  const body = upcoming.length
    ? `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${upcoming.slice(0, 3).map(card).join("")}</div>`
    : `<div class="bg-white rounded-xl border border-gray-medium p-8 lg:p-10 text-center max-w-2xl mx-auto">
        <h3 class="text-xl font-bold text-text-primary mb-3">No upcoming events right now</h3>
        <p class="text-text-secondary mb-6">Check back soon. Sign up for the newsletter and we will let you know when the next gathering is announced.</p>
        <div class="flex flex-col sm:flex-row items-center justify-center gap-3">
          <a href="/newsletter/" class="inline-flex items-center justify-center bg-red-primary hover:bg-red-dark text-white font-bold text-sm px-5 py-3 rounded-lg transition-colors">Sign Up for the Newsletter</a>
          <a href="/events/" class="inline-flex items-center justify-center border-2 border-navy text-navy hover:bg-navy hover:text-white font-bold text-sm px-5 py-3 rounded-lg transition-colors">View Past Events</a>
        </div>
      </div>`;
  return `<div class="flex items-center justify-between mb-8"><h2 class="text-2xl lg:text-3xl font-extrabold text-text-primary">Upcoming Events</h2>${viewAll}</div>${body}`;
}

/**
 * @param {string} title
 * @param {string} inner
 */
function section(title, inner) {
  return `<div class="mb-12"><h2 class="text-xl font-bold text-navy mb-6 flex items-center gap-2"><span class="w-2 h-2 bg-red-primary rounded-full"></span>${esc(title)}</h2><div class="space-y-4">${inner}</div></div>`;
}

/**
 * @param {any[]} events
 */
function cards(events) {
  return events.map(card).join("");
}

/**
 * @param {any} event
 */
function card(event) {
  const date = event.date || "";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const month = months[Number(date.slice(5, 7)) - 1] || "";
  const day = Number(date.slice(8, 10));
  const title = event.href
    ? `<a href="${esc(event.href)}" class="after:absolute after:inset-0">${esc(event.title)}</a>`
    : esc(event.title);
  return `<article class="group flex gap-4 bg-white rounded-xl border border-gray-medium p-4 lg:p-5 relative">
    <div class="shrink-0 w-16 h-16 bg-navy rounded-lg flex flex-col items-center justify-center text-white" aria-hidden="true">
      <span class="text-xs font-bold uppercase tracking-wider leading-none">${month}</span>
      <span class="text-2xl font-extrabold leading-none mt-0.5">${day}</span>
    </div>
    <div class="min-w-0 flex-1">
      ${event.category ? `<span class="text-xs font-semibold text-red-primary uppercase tracking-wide">${esc(event.category)}</span>` : ""}
      <h3 class="text-base font-bold text-text-primary leading-snug mt-0.5">${title}</h3>
      <p class="mt-1.5 text-sm text-text-secondary">${esc(event.time || "")}${event.location ? ` · ${esc(event.location)}` : ""}</p>
    </div>
  </article>`;
}

function emptyUpcoming() {
  return `<div class="bg-white rounded-xl border border-gray-200 p-6 lg:p-8"><p class="text-lg font-semibold text-text-primary mb-2">No upcoming events right now.</p><p class="text-text-secondary">Check back soon, or look through the past events below.</p></div>`;
}

/**
 * @param {string} html
 * @param {string} marker
 * @param {string} block
 */
function replaceMarker(html, marker, block) {
  const pattern = new RegExp(`<!--${marker}_START-->[\\s\\S]*?<!--${marker}_END-->`);
  return html.replace(pattern, `<!--${marker}_START-->${block}<!--${marker}_END-->`);
}

/**
 * @param {string} html
 * @param {number} status
 */
function htmlResponse(html, status) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": CACHE,
      "CDN-Cache-Control": "max-age=60",
    },
  });
}

function chicagoToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * @param {any} a
 * @param {any} b
 */
function bySoonest(a, b) {
  return String(a.date).localeCompare(String(b.date)) || String(a.time).localeCompare(String(b.time));
}

/**
 * @param {any} a
 * @param {any} b
 */
function byNewest(a, b) {
  return String(b.date).localeCompare(String(a.date)) || String(b.time).localeCompare(String(a.time));
}

/**
 * @param {string} hhmm
 */
function formatClock(hhmm) {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) return "";
  let hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${minute} ${suffix}`;
}

/**
 * @param {string} iso
 */
function longDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * @param {unknown} value
 */
function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
