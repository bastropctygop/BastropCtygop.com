/**
 * Public /events and the homepage upcoming list.
 * Static events come from the build manifest. Approved calendar events
 * (not office shifts) are read from D1 on each request.
 */
import { ensureSchema } from "./admin/schema.js";
import { withAssetContentType } from "./asset-type.js";
import { chicagoStamp, eventYears, partitionEvents } from "./public-event-list.js";

// Short on purpose: an event moves from Upcoming to Past within about a minute of ending.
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
  const yearMatch = path.match(/^\/events\/((?:19|20)\d{2})$/);
  if (yearMatch) return yearPage(request, env, yearMatch[1], url);
  if (path === "/events") {
    const queryYear = url.searchParams.get("year") || "";
    if (/^(?:19|20)\d{2}$/.test(queryYear)) {
      return Response.redirect(new URL(`/events/${queryYear}/`, url), 302);
    }
  }
  if (path !== "/" && path !== "/events") return patchEventYearLinks(request, env, path);

  const assetUrl = new URL(path === "/" ? "/" : "/events/", url);
  const shell = withAssetContentType(await env.ASSETS.fetch(new Request(assetUrl, request)), assetUrl.pathname);
  if (!shell.ok) return shell;
  const marker = path === "/" ? "HOME_EVENTS" : "PUBLIC_EVENTS";
  let html = await shell.text();
  if (!html.includes(`<!--${marker}_START-->`)) return htmlResponse(html, shell.status, shell);
  try {
    const events = await mergedEvents(env, url);
    const { upcoming, past } = partitionEvents(events, chicagoStamp());
    const block = path === "/" ? homeBlock(upcoming) : eventsPageBlock(upcoming, past);
    html = replaceMarker(html, marker, block);
    html = applyYearLinks(html, eventYears(events), path);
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
      `SELECT id, title, description, location, starts_at, ends_at, kind
       FROM events
       WHERE struck = 0 AND kind IN ('event', 'meeting')
       ORDER BY starts_at ASC`,
    ).all();
    dynamic = (result.results || []).map((row) => {
      const starts = String(row.starts_at || "");
      const ends = String(row.ends_at || "");
      return {
        id: String(row.id),
        title: String(row.title || "Event"),
        date: starts.slice(0, 10),
        time: formatClock(starts.slice(11, 16)),
        startsAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(starts) ? starts.slice(0, 16) : "",
        endsAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(ends) ? ends.slice(0, 16) : "",
        location: String(row.location || ""),
        category: row.kind === "meeting" ? "Meeting" : "Community",
        description: String(row.description || ""),
        listingOnly: false,
        href: `/events/approved/${row.id}/`,
        blurb: firstParagraph(row.description),
        facebook: "",
        address: "",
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
  if (!env.DB) return withAssetContentType(await env.ASSETS.fetch(request), url.pathname);
  await ensureSchema(env.DB);
  const row = await env.DB.prepare(
    "SELECT id, title, description, location, starts_at, ends_at, kind, struck FROM events WHERE id = ?",
  ).bind(id).first();
  if (!row || row.struck || !["event", "meeting"].includes(String(row.kind))) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const shell = withAssetContentType(await env.ASSETS.fetch(new Request(new URL("/events/", url), request)), "/events/");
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
  try {
    const events = await mergedEvents(env, url);
    html = applyYearLinks(html, eventYears(events), `/events/approved/${id}`);
  } catch (error) {
    console.error(JSON.stringify({ message: "public events year links failed", reason: error instanceof Error ? error.name : "error" }));
  }
  return htmlResponse(html, 200);
}

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, ASSETS: { fetch: (input: Request | string) => Promise<Response> } }} env
 * @param {string} path
 */
export async function patchEventYearLinks(request, env, path) {
  const shell = withAssetContentType(await env.ASSETS.fetch(request), new URL(request.url).pathname);
  const type = shell.headers.get("content-type") || "";
  if (!shell.ok || !type.includes("text/html")) return shell;
  const html = await shell.text();
  if (!html.includes("<!--EVENT_YEARS_")) return htmlResponse(html, shell.status, shell);
  try {
    const events = await mergedEvents(env, new URL(request.url));
    return htmlResponse(applyYearLinks(html, eventYears(events), path), shell.status);
  } catch (error) {
    console.error(JSON.stringify({ message: "public events year links failed", reason: error instanceof Error ? error.name : "error" }));
    return htmlResponse(html, shell.status, shell);
  }
}

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, ASSETS: { fetch: (input: Request | string) => Promise<Response> } }} env
 * @param {string} year
 * @param {URL} url
 */
async function yearPage(request, env, year, url) {
  const shell = withAssetContentType(await env.ASSETS.fetch(new Request(new URL("/events/", url), request)), "/events/");
  if (!shell.ok) return shell;
  let html = await shell.text();
  try {
    const events = await mergedEvents(env, url);
    const { upcoming, past } = partitionEvents(events, chicagoStamp(), year);
    const years = eventYears(events);
    html = html.replace(/<main id="main-content">[\s\S]*?<\/main>/, `<main id="main-content">${yearMain(year, upcoming, past, years)}</main>`);
    html = retitle(html, year, url.origin);
    html = applyYearLinks(html, years, `/events/${year}`);
  } catch (error) {
    console.error(JSON.stringify({ message: "public year page failed", reason: error instanceof Error ? error.name : "error" }));
    return withAssetContentType(await env.ASSETS.fetch(request), url.pathname);
  }
  return htmlResponse(html, 200);
}

/**
 * @param {string} year
 * @param {any[]} upcoming
 * @param {any[]} past
 * @param {string[]} years
 */
function yearMain(year, upcoming, past, years) {
  const others = years.filter((item) => item !== year);
  const otherLinks = others
    .map((item) => `<a href="/events/${item}/" class="text-navy font-semibold hover:text-red-primary underline">${esc(item)} events</a>`)
    .join(", ");
  const seeAlso = otherLinks
    ? `See ${otherLinks}, or <a href="/events/" class="text-navy font-semibold hover:text-red-primary underline">all events</a>.`
    : `<a href="/events/" class="text-navy font-semibold hover:text-red-primary underline">All events</a>`;
  const list = `${upcoming.length ? section("Upcoming Events", yearArticles(upcoming)) : ""}
    ${past.length ? section("Past events", yearArticles(past)) : ""}`;
  const empty = !upcoming.length && !past.length ? `<p class="text-text-secondary">No events are listed for this year yet.</p>` : "";
  return `${breadcrumb(year)}
    <section class="py-10 lg:py-16"><div class="container max-w-4xl">
      <h1 class="text-3xl lg:text-4xl font-extrabold text-text-primary mb-4">${esc(year)} Events</h1>
      <p class="text-lg text-text-secondary mb-3">Upcoming events in ${esc(year)} are listed first, soonest first. Events that have already taken place follow, with the most recent first. This includes gatherings added on the calendar and the written record on this site.</p>
      <p class="text-text-secondary mb-10">${seeAlso}</p>
      ${list}${empty}
    </div></section>`;
}

/**
 * @param {string} year
 */
function breadcrumb(year) {
  const chevron = `<svg class="w-4 h-4 text-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>`;
  return `<nav aria-label="Breadcrumb" class="bg-gray-light border-b border-gray-medium"><div class="container py-3"><ol class="flex flex-wrap items-center gap-1.5 text-sm">
    <li class="flex items-center gap-1.5"><a href="/" class="text-navy hover:text-red-primary transition-colors">Home</a></li>
    <li class="flex items-center gap-1.5">${chevron}<a href="/events/" class="text-navy hover:text-red-primary transition-colors">Events</a></li>
    <li class="flex items-center gap-1.5">${chevron}<span class="text-text-secondary font-medium">${esc(year)} Events</span></li>
  </ol></div></nav>`;
}

/**
 * @param {any[]} events
 */
function yearArticles(events) {
  return events.map(yearArticle).join("");
}

/**
 * @param {any} event
 */
function yearArticle(event) {
  const date = event.date || "";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const month = months[Number(date.slice(5, 7)) - 1] || "";
  const day = Number(date.slice(8, 10));
  const venue = event.address && event.address !== event.location ? `${event.location}, ${event.address}` : event.location;
  const href = safeHref(event.href);
  const title = href
    ? `<a href="${esc(href)}" class="hover:text-red-primary">${esc(event.title)}</a>`
    : esc(event.title);
  const details = href
    ? `<a href="${esc(href)}" class="inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:text-red-primary transition-colors">Event details</a>`
    : "";
  const facebook = /^https?:\/\//.test(String(event.facebook || ""))
    ? `<a href="${esc(event.facebook)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:text-red-primary transition-colors">View on Facebook</a>`
    : "";
  return `<article class="bg-white rounded-xl border border-gray-medium p-4 lg:p-5">
    <div class="flex gap-4">
      <div class="shrink-0 w-16 h-16 bg-navy rounded-lg flex flex-col items-center justify-center text-white" aria-hidden="true">
        <span class="text-xs font-bold uppercase tracking-wider leading-none">${month}</span>
        <span class="text-2xl font-extrabold leading-none mt-0.5">${day}</span>
      </div>
      <div class="min-w-0 flex-1">
        ${event.category ? `<p class="text-xs font-semibold text-red-primary uppercase tracking-wide">${esc(event.category)}</p>` : ""}
        <h3 class="text-base lg:text-lg font-bold text-text-primary leading-snug mt-0.5">${title}</h3>
        <p class="mt-1.5 text-sm text-text-secondary"><time datetime="${esc(date)}">${esc(longDate(date))}</time>${event.time ? ` · ${esc(event.time)}` : ""}</p>
        ${venue ? `<p class="mt-1 text-sm text-text-secondary">${esc(venue)}</p>` : ""}
        ${event.blurb ? `<p class="mt-3 text-sm text-text-primary leading-relaxed">${esc(event.blurb)}</p>` : ""}
        ${details || facebook ? `<div class="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3">${details}${facebook}</div>` : ""}
      </div>
    </div>
  </article>`;
}

/**
 * @param {string} html
 * @param {string[]} years
 * @param {string} path
 */
function applyYearLinks(html, years, path) {
  if (!years.length) return html;
  let next = html;
  next = replaceMarker(next, "EVENT_YEARS_DESKTOP", desktopYearLinks(years, path));
  next = replaceMarker(next, "EVENT_YEARS_MOBILE", mobileYearLinks(years, path));
  next = replaceMarker(next, "EVENT_YEARS_FOOTER", footerYearLinks(years));
  next = replaceMarker(next, "EVENT_YEARS_CARDS", cardYearLinks(years));
  return next;
}

/**
 * @param {string[]} years
 * @param {string} path
 */
function desktopYearLinks(years, path) {
  return years.map((year) => {
    const active = path === `/events/${year}`;
    const tone = active ? "text-navy font-bold bg-gray-50" : "text-text-muted hover:text-navy hover:bg-gray-50";
    return `<a href="/events/${year}/" class="block px-4 py-2 text-sm transition-colors duration-150 ${tone}">${esc(year)} Events</a>`;
  }).join("");
}

/**
 * @param {string[]} years
 * @param {string} path
 */
function mobileYearLinks(years, path) {
  return years.map((year) => {
    const active = path === `/events/${year}`;
    const tone = active ? "text-navy font-bold" : "text-text-muted hover:text-navy hover:bg-gray-50";
    return `<a href="/events/${year}/" class="block px-4 py-2 text-sm rounded-md transition-colors ${tone}">${esc(year)} Events</a>`;
  }).join("");
}

/**
 * @param {string[]} years
 */
function footerYearLinks(years) {
  return years.map((year) => `<li><a href="/events/${year}/" class="text-white/80 hover:text-white hover:translate-x-1 inline-block transition-all text-sm font-medium">${esc(year)} Events</a></li>`).join("");
}

/**
 * @param {string[]} years
 */
function cardYearLinks(years) {
  const icon = `<div class="w-10 h-10 rounded-lg bg-navy flex items-center justify-center shrink-0"><svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg></div>`;
  return years.map((year) => `<a href="/events/${year}/" class="flex items-center gap-3 bg-gray-light rounded-xl p-5 hover:shadow-[var(--shadow-card-hover)] transition-all border border-gray-200/60">${icon}<div><h3 class="font-bold text-text-primary text-sm">${esc(year)} Events</h3><p class="text-xs text-text-secondary">Meetings and gatherings from ${esc(year)}</p></div></a>`).join("");
}

/**
 * @param {string} html
 * @param {string} year
 * @param {string} origin
 */
function retitle(html, year, origin) {
  const title = `${year} Events | Bastrop County Republican Party`;
  const description = `Bastrop County Republican Party events from ${year}, including meetings and gatherings added to the calendar.`;
  const canonical = `${origin}/events/${year}/`;
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(description)}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${esc(canonical)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(title)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(description)}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${esc(canonical)}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${esc(title)}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(description)}$2`);
}

/**
 * @param {unknown} value
 */
function firstParagraph(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return text.split(/\n\s*\n/)[0].trim();
}

/**
 * @param {unknown} value
 */
function safeHref(value) {
  const href = String(value || "");
  if (href.startsWith("/") || /^https?:\/\//.test(href)) return href;
  return "";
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
/**
 * @param {string} html
 * @param {number} status
 * @param {Response} [source]
 */
function htmlResponse(html, status, source) {
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
  const cache = source?.headers?.get("Cache-Control");
  const cdn = source?.headers?.get("CDN-Cache-Control");
  headers.set("Cache-Control", cache || CACHE);
  if (cdn) headers.set("CDN-Cache-Control", cdn);
  else if (!source) headers.set("CDN-Cache-Control", "max-age=60");
  return new Response(html, { status, headers });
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
