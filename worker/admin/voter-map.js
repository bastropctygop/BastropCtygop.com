/**
 * Staff voter map. Precinct chairs receive only their own precinct slice.
 * Admins may request one precinct or the whole county.
 */
import { empty, esc, field, page, submit } from "./html.js";
import { htmlResponse, jsonResponse, redirect } from "./http.js";
import { hasRole } from "./roles.js";
import { voterScope } from "./voter-map-access.js";
import {
  csvRows,
  csvText,
  emptyPrecinct,
  EXPECTED_PRECINCTS,
  extractVoterJson,
  splitVoterData,
} from "./voter-map-data.js";
import { audit, currentUpload, putChunks, readJson, recentAudit } from "./voter-map-store.js";
import voterMapCssText from "./voter-map-style.txt";
import voterMapClientText from "./voter-map-client.txt";
import voterMapBootText from "./voter-map-boot.txt";
import voterMapPrintText from "./voter-map-print.txt";

const MAX_UPLOAD = 12_000_000;
const PRIVATE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

/**
 * @param {string} path
 */
export function voterMapAsset(path) {
  const files = {
    "/admin/assets/voter-map.css": [voterMapCssText, "text/css; charset=utf-8"],
    "/admin/assets/voter-map-client.js": [voterMapClientText, "application/javascript; charset=utf-8"],
    "/admin/assets/voter-map-boot.js": [voterMapBootText, "application/javascript; charset=utf-8"],
    "/admin/assets/voter-map-print.js": [voterMapPrintText, "application/javascript; charset=utf-8"],
  };
  const file = files[path];
  if (!file) return null;
  return new Response(file[0], {
    headers: {
      "Content-Type": file[1],
      "Cache-Control": "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/**
 * @param {{ db: D1Database, session: any, url: URL, request: Request, path: string }} ctx
 */
export async function voterMapPage(ctx) {
  const scope = await voterScope(ctx, ctx.url.searchParams.get("precinct"));
  if (scope.error === "forbidden") return forbidden(ctx);
  if (scope.noPrecinct) return noPrecinct(ctx);
  const upload = await currentUpload(ctx.db);
  await audit(ctx.db, { userId: ctx.session.userId, name: ctx.session.name, precinct: scope.precinct, action: "view" });
  const picker = scope.admin
    ? `<label>Precinct <select id="precinct-pick" name="precinct">${["all", ...EXPECTED_PRECINCTS].map((id) => `<option value="${id}"${(ctx.url.searchParams.get("precinct") || "all") === id ? " selected" : ""}>${id === "all" ? "All" : id}</option>`).join("")}</select></label>`
    : `<span>Precinct ${esc(scope.precinct)}</span>`;
  const query = scope.admin && ctx.url.searchParams.get("precinct") ? `?precinct=${encodeURIComponent(ctx.url.searchParams.get("precinct"))}` : "";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Voter map | BCRP Staff</title>
  <link rel="stylesheet" href="/admin/assets/voter-map.css">
</head>
<body>
  <div class="staffbar">
    <a href="/admin/dashboard">Staff area</a>
    ${picker}
    <a href="/admin/voter-map/csv${query}">Download CSV</a>
    <button type="button" id="print-list">Print list</button>
    ${scope.admin ? `<a href="/admin/voter-map/upload">Upload voter file</a><a href="/admin/voter-map/activity">Activity</a>` : ""}
    <span>${upload ? `Data as of ${esc(upload.as_of)}` : "No voter file uploaded yet"}</span>
  </div>
  <p id="boot-status">Loading voters</p>
  ${dashboardBody()}
  <script src="/admin/assets/voter-map-boot.js" defer></script>
</body>
</html>`;
  return htmlResponse(html, 200, {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
}

function dashboardBody() {
  return `<header><div><h1>Bastrop County voters</h1><p>Primary history shows a lean. It does not show how any one person voted in November.</p></div>
<nav id="tabs" aria-label="Pages"><a href="#precincts">Precinct map</a><a href="#voters">Voter map</a><a href="#swing">Swing voters</a><a href="#new">New and newly registered</a><a href="#lookup">Voter lookup</a></nav></header>
<div id="filters" role="group" aria-label="Filters"></div>
<div id="find"><label for="q">Search by name, address or VUID</label><input id="q" type="search" autocomplete="off" spellcheck="false"></div>
<div id="cards" aria-live="polite"></div>
<main><div id="mapbox"><div id="map"><canvas id="cv" role="img" aria-label="Map of Bastrop County"></canvas><div class="box" id="mnote">Loading voters</div><div class="box" id="tip"></div>
<div id="zoom"><button class="btn" id="zin" aria-label="Zoom in" title="Zoom in">+</button><button class="btn" id="zout" aria-label="Zoom out" title="Zoom out">&minus;</button><button class="btn" id="zhome" aria-label="Whole county" title="Whole county">&#8962;</button><button class="btn" id="zfit" aria-label="Fit to the points shown" title="Fit to the points shown">&#9678;</button></div></div><div id="legend"></div></div>
<div id="lists"></div></main>
<footer id="foot"></footer>`;
}

/**
 * @param {{ db: D1Database, session: any, url: URL }} ctx
 */
export async function voterMapData(ctx) {
  const scope = await voterScope(ctx, ctx.url.searchParams.get("precinct"));
  if (scope.error === "forbidden") return jsonResponse({ ok: false, error: "Forbidden." }, 403, PRIVATE);
  if (scope.noPrecinct) return jsonResponse({ ok: false, error: "No precinct assigned." }, 403, PRIVATE);
  const upload = await currentUpload(ctx.db);
  if (!upload) return jsonResponse({ ok: false, error: "No voter file has been uploaded." }, 404, PRIVATE);
  const data = await loadSlice(ctx.db, upload.id, scope.precinct);
  return jsonResponse(data, 200, PRIVATE);
}

/**
 * @param {{ db: D1Database, session: any, url: URL }} ctx
 */
export async function voterMapCsv(ctx) {
  const scope = await voterScope(ctx, ctx.url.searchParams.get("precinct"));
  if (scope.error === "forbidden") return jsonResponse({ ok: false, error: "Forbidden." }, 403, PRIVATE);
  if (scope.noPrecinct) return jsonResponse({ ok: false, error: "No precinct assigned." }, 403, PRIVATE);
  const upload = await currentUpload(ctx.db);
  if (!upload) return jsonResponse({ ok: false, error: "No voter file has been uploaded." }, 404, PRIVATE);
  const data = await loadSlice(ctx.db, upload.id, scope.precinct);
  await audit(ctx.db, { userId: ctx.session.userId, name: ctx.session.name, precinct: scope.precinct, action: "download" });
  const filename = scope.precinct === "all" ? "bastrop-voters.csv" : `bastrop-voters-${scope.precinct}.csv`;
  return new Response(csvText(csvRows(data)), {
    headers: {
      ...PRIVATE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

/**
 * @param {{ db: D1Database, session: any, url: URL, path: string }} ctx
 */
export async function voterMapPrint(ctx) {
  const scope = await voterScope(ctx, ctx.url.searchParams.get("precinct"));
  if (scope.error === "forbidden") return forbidden(ctx);
  if (scope.noPrecinct) return noPrecinct(ctx);
  await audit(ctx.db, { userId: ctx.session.userId, name: ctx.session.name, precinct: scope.precinct, action: "print" });
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Voter list</title>
  <link rel="stylesheet" href="/admin/assets/voter-map.css">
</head>
<body class="print-body">
  <div class="print-toolbar">
    <a href="/admin/voter-map${scope.admin && scope.precinct !== "all" ? `?precinct=${esc(scope.precinct)}` : ""}">Back to voter map</a>
    <button type="button" class="print-now">Print</button>
  </div>
  <article class="print-sheet">
    <header class="print-head">
      <img src="/BCRP-Logo.png" alt="Bastrop County Republican Party logo">
      <div>
        <p class="print-org">Bastrop County Republican Party</p>
        <h1>Voter list${scope.precinct === "all" ? "" : ` · Precinct ${esc(scope.precinct)}`}</h1>
        <p id="print-count"></p>
      </div>
    </header>
    <p id="print-status">Loading voters</p>
    <table>
      <thead><tr><th>Name</th><th>Address</th><th>City</th><th>ZIP</th><th>Precinct</th><th>VUID</th><th>Mobile</th><th>Email</th><th>Score</th><th>Status</th></tr></thead>
      <tbody id="print-rows"></tbody>
    </table>
  </article>
  <script src="/admin/assets/voter-map-print.js" defer></script>
</body>
</html>`;
  return htmlResponse(html, 200, {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
}

/**
 * @param {{ db: D1Database, session: any, path: string, request: Request, url: URL }} ctx
 */
export async function voterMapUpload(ctx) {
  if (!hasRole(ctx.session, "admin")) return forbidden(ctx);
  const upload = await currentUpload(ctx.db);
  let error = "";
  if (ctx.request.method === "POST") {
    try {
      await saveUpload(ctx);
      return redirect("/admin/voter-map/upload?notice=saved");
    } catch (err) {
      error = err instanceof Error ? err.message : "The file could not be saved.";
    }
  }
  const counts = upload ? JSON.parse(upload.precinct_counts) : null;
  const body = `
    <h1>Upload voter map</h1>
    <div class="card">
      ${upload ? `<p>Current file is as of <strong>${esc(upload.as_of)}</strong>, uploaded ${esc(upload.uploaded_at)} by ${esc(upload.uploaded_by)}. ${esc(String(upload.voter_count))} voters.</p>
      <p class="meta">${Object.entries(counts || {}).map(([id, n]) => `${esc(id)}: ${esc(String(n))}`).join(" · ")}</p>` : empty("No voter file has been uploaded yet.")}
      ${error ? `<p class="error">${esc(error)}</p>` : ""}
      <form method="post" action="/admin/voter-map/upload" enctype="multipart/form-data">
        ${field({ label: "Voter map HTML file", name: "file", type: "file", required: true, help: "Use the chairman's voter-map HTML file. The previous file stays in place unless this upload passes validation." })}
        ${submit("Upload and replace")}
      </form>
    </div>`;
  return page({ title: "Upload voter map", session: ctx.session, path: ctx.path, notice: ctx.url.searchParams.get("notice"), body });
}

/**
 * @param {{ db: D1Database, session: any, path: string }} ctx
 */
export async function voterMapActivity(ctx) {
  if (!hasRole(ctx.session, "admin")) return forbidden(ctx);
  const rows = await recentAudit(ctx.db);
  const body = `<h1>Voter map activity</h1><div class="card">${rows.length ? `<table class="stack"><thead><tr><th>When</th><th>Who</th><th>Precinct</th><th>Action</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.created_at)}</td><td>${esc(row.user_name)}</td><td>${esc(row.precinct || "—")}</td><td>${esc(row.action)}</td></tr>`).join("")}</tbody></table>` : empty("No voter map activity yet.")}</div>`;
  return page({ title: "Voter map activity", session: ctx.session, path: ctx.path, body });
}

/**
 * @param {D1Database} db
 * @param {string} uploadId
 * @param {string} precinct
 */
async function loadSlice(db, uploadId, precinct) {
  if (precinct === "all") {
    const full = await readJson(db, uploadId, "full");
    if (!full) throw new Error("missing");
    return full;
  }
  const slice = await readJson(db, uploadId, `precinct-${precinct}`);
  if (slice) return slice;
  const county = await readJson(db, uploadId, "county");
  return emptyPrecinct(county || { pcts: EXPECTED_PRECINCTS });
}

/**
 * @param {{ db: D1Database, session: any, request: Request }} ctx
 */
async function saveUpload(ctx) {
  const length = Number(ctx.request.headers.get("content-length") || "0");
  if (Number.isFinite(length) && length > MAX_UPLOAD) throw new Error("That file is too large.");
  const form = await ctx.request.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw new Error("Choose a voter map HTML file.");
  const html = await file.text();
  if (html.length > MAX_UPLOAD) throw new Error("That file is too large.");
  const parsed = extractVoterJson(html);
  const split = splitVoterData(parsed);
  const id = crypto.randomUUID();
  await putChunks(ctx.db, id, "full", JSON.stringify(split.full));
  await putChunks(ctx.db, id, "county", JSON.stringify(split.county));
  const counts = {};
  for (const precinct of EXPECTED_PRECINCTS) {
    counts[precinct] = split.precincts[precinct].n;
    await putChunks(ctx.db, id, `precinct-${precinct}`, JSON.stringify(split.precincts[precinct]));
  }
  await ctx.db.batch([
    ctx.db.prepare("UPDATE voter_map_uploads SET current = 0 WHERE current = 1"),
    ctx.db.prepare(
      `INSERT INTO voter_map_uploads (id, as_of, voter_count, precinct_counts, uploaded_at, uploaded_by, uploaded_by_user_id, current)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    ).bind(id, split.full.asOf, split.full.n, JSON.stringify(counts), new Date().toISOString(), ctx.session.name, ctx.session.userId || null),
  ]);
  await audit(ctx.db, { userId: ctx.session.userId, name: ctx.session.name, precinct: "all", action: "upload" });
}

function forbidden(ctx) {
  return page({
    title: "Not available",
    session: ctx.session,
    path: ctx.path,
    status: 403,
    body: `<div class="card"><h1>Not available</h1><p>${hasRole(ctx.session, "precinct_chair") && !hasRole(ctx.session, "admin") ? "This login can open only its own precinct." : "The voter map is only for admins and precinct chairs."}</p></div>`,
  });
}

function noPrecinct(ctx) {
  return page({
    title: "No precinct assigned",
    session: ctx.session,
    path: ctx.path,
    body: `<div class="card"><h1>No precinct assigned</h1><p>This login is not linked to a precinct chair record with a precinct. Ask an admin to link the login and set the precinct on People.</p></div>`,
  });
}
