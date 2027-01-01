import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { memoryD1 } from "../d1-memory.js";
import { ensureSchema, resetSchemaCache } from "./schema.js";
import { voterScope } from "./voter-map-access.js";
import { csvRows, extractVoterJson, splitVoterData, validateVoterData } from "./voter-map-data.js";
import { currentUpload, putChunks, readJson } from "./voter-map-store.js";

const sample = JSON.parse(readFileSync(new URL("../../fixtures/voter-map-sample.json", import.meta.url), "utf8"));

test("sample data validates, splits, and keeps precincts apart", () => {
  validateVoterData(sample);
  const split = splitVoterData(sample);
  assert.equal(split.full.n, 201);
  assert.equal(Object.keys(split.precincts).length, 26);
  assert.equal(split.precincts["1001"].n, 67);
  assert.equal(split.precincts["1003"].n, 67);
  assert.equal(split.precincts["3020"].n, 67);
  assert.equal(split.precincts["2013"].n, 0);
  const names = split.precincts["1001"].name.split("\n");
  assert.equal(names.length, 67);
  assert.equal(split.precincts["1001"].pct.length, 67);
});

test("HTML upload extracts the data block and rejects a broken file", () => {
  const html = `<script type="application/json" id="data">${JSON.stringify(sample)}</script>`;
  const parsed = extractVoterJson(html);
  assert.equal(parsed.n, 201);
  assert.throws(() => extractVoterJson("<p>no data</p>"));
  assert.throws(() => validateVoterData({ ...sample, n: 3 }));
});

test("CSV rows decode names, precincts, and vote flags", () => {
  const split = splitVoterData(sample);
  const rows = csvRows(split.precincts["1001"]);
  assert.equal(rows[0][0], "Name");
  assert.equal(rows.length, 68);
  assert.equal(rows[1][4], "1001");
  assert.match(rows[1][5], /^\d{10}$/);
  assert.ok(["Yes", "No"].includes(rows[1][12]));
  assert.ok(["Voted", "No"].includes(rows[1][15]));
});

test("a chair cannot fetch another precinct by changing the query", async () => {
  resetSchemaCache();
  const db = memoryD1();
  await ensureSchema(db);
  const personId = "11111111-1111-4111-8111-111111111111";
  await db.prepare(
    `INSERT INTO people (id, name, email, phone, precinct, role, trained, notes, struck, created_at, updated_at, created_by, updated_by)
     VALUES (?, 'Chair One', '', '', '1001', 'precinct_chair', 0, '', 0, ?, ?, 'test', 'test')`,
  ).bind(personId, new Date().toISOString(), new Date().toISOString()).run();
  const chair = { roleIds: ["precinct_chair"], personId };
  assert.deepEqual(await voterScope({ db, session: chair }, null), { precinct: "1001", admin: false });
  assert.equal((await voterScope({ db, session: chair }, "1003")).error, "forbidden");
  assert.equal((await voterScope({ db, session: chair }, "all")).error, "forbidden");
  assert.equal((await voterScope({ db, session: { roleIds: ["event_coordinator"], personId: null } }, null)).error, "forbidden");
  assert.equal((await voterScope({ db, session: { roleIds: ["admin"], personId: null } }, "all")).precinct, "all");
  assert.equal((await voterScope({ db, session: { roleIds: ["precinct_chair"], personId: null } }, null)).noPrecinct, true);
});

test("validated upload stores slices and a failed upload leaves the current file", async () => {
  resetSchemaCache();
  const db = memoryD1();
  await ensureSchema(db);
  const split = splitVoterData(sample);
  const id = "upload-1";
  await putChunks(db, id, "full", JSON.stringify(split.full));
  await putChunks(db, id, "precinct-1001", JSON.stringify(split.precincts["1001"]));
  await db.prepare(
    `INSERT INTO voter_map_uploads (id, as_of, voter_count, precinct_counts, uploaded_at, uploaded_by, uploaded_by_user_id, current)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
  ).bind(id, split.full.asOf, split.full.n, "{}", new Date().toISOString(), "Admin", "admin").run();
  const stored = await readJson(db, id, "precinct-1001");
  assert.equal(stored.n, 67);
  assert.equal((await currentUpload(db)).id, id);
  assert.throws(() => splitVoterData({ ...sample, pcts: sample.pcts.slice(0, 3) }));
  assert.equal((await currentUpload(db)).id, id);
});
