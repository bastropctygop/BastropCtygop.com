/**
 * Parse, validate, split, and decode Bastrop voter-map data.
 * Never log voter records from these helpers.
 */

export const EXPECTED_PRECINCTS = [
  "1001", "1002", "1003", "1004", "1005", "1006", "1007", "1008", "1009",
  "2010", "2011", "2012", "2013", "2014", "2015", "2016",
  "3017", "3018", "3019", "3020",
  "4021", "4022", "4023", "4024", "4025", "4026",
];

const PUBLIC = ["asOf", "pcts", "comm", "scores", "races", "cities", "zips", "years", "roads", "geo", "towns", "ratings"];
const CHAR_FIELDS = ["pct", "city", "zip", "status", "score", "isNew", "v26", "v24", "mstat", "last", "lastY", "rate"];
const PHONE_FIELDS = ["mob", "land"];
const PRIVATE = ["n", "vuid", "name", "addrs", "addr", "hh", "reg", "house", "prim", "mob", "land", "mail", ...CHAR_FIELDS];
const OPTIONAL = new Set(["mob", "land", "mail", "rate", "ratings"]);
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const DATA_RE = /<script\b[^>]*\bid=["']data["'][^>]*>([\s\S]*?)<\/script\s*>/i;
const VOTE_2026 = ["Did not vote", "Early Voting", "Election Day", "Mail Ballot"];
const LAST_PARTY = ["", "Democratic", "Republican"];

/**
 * @param {number} n
 */
export function b36(n) {
  if (!Number.isInteger(n) || n < 0) throw new Error("negative index");
  let out = "";
  let value = n;
  while (value) {
    out = ALPHABET[value % 36] + out;
    value = Math.floor(value / 36);
  }
  return out || "0";
}

/**
 * @param {string} html
 */
export function extractVoterJson(html) {
  const matches = [...String(html).matchAll(new RegExp(DATA_RE, "gi"))];
  if (matches.length !== 1) throw new Error("Expected exactly one voter data block.");
  try {
    return JSON.parse(matches[0][1]);
  } catch {
    throw new Error("The voter data block is not valid JSON.");
  }
}

/**
 * @param {Record<string, any>} data
 */
export function countyData(data) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const key of PUBLIC) {
    if (key in data) out[key] = data[key];
  }
  return out;
}

/**
 * @param {unknown} data
 */
export function validateVoterData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("The voter file is not a data object.");
  const record = /** @type {Record<string, any>} */ (data);
  const unknown = Object.keys(record).filter((key) => !PUBLIC.includes(key) && !PRIVATE.includes(key));
  if (unknown.length) throw new Error("Unknown fields in the voter file.");
  const required = [...PUBLIC, ...PRIVATE].filter((key) => !OPTIONAL.has(key));
  const missing = required.filter((key) => !(key in record));
  if (missing.length) throw new Error("The voter file is missing required fields.");
  const contact = ["mob", "land", "mail", "rate", "ratings"];
  const present = contact.filter((key) => key in record);
  if (present.length && present.length !== contact.length) throw new Error("Contact fields must be either all present or all absent.");
  const n = record.n;
  if (!Number.isInteger(n) || n <= 0) throw new Error("The source must contain at least one voter.");
  if (!Array.isArray(record.pcts) || record.pcts.length !== 26) throw new Error("The voter file must list 26 precincts.");
  if (record.pcts.join(",") !== EXPECTED_PRECINCTS.join(",")) throw new Error("The precinct list does not match Bastrop County.");
  if (typeof record.asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(record.asOf)) throw new Error("The as-of date is missing.");

  const check = (ok, what) => {
    if (!ok) throw new Error("Invalid data: " + what);
  };
  check(typeof record.vuid === "string" && record.vuid.length === n * 10, "vuid length");
  check(typeof record.name === "string" && record.name.split("\n").length === n, "name length");
  for (const key of CHAR_FIELDS) {
    if (key in record) check(typeof record[key] === "string" && record[key].length === n, key + " length");
  }
  check(Array.isArray(record.prim) && record.prim.length === 4 && record.prim.every((col) => typeof col === "string" && col.length === n), "prim lengths");
  for (const key of PHONE_FIELDS) {
    if (key in record) check(typeof record[key] === "string" && record[key].split(",").length === n, key + " length");
  }
  for (const key of ["addr", "hh", "reg"]) {
    check(typeof record[key] === "string" && record[key].split(",").length === n, key + " length");
  }
  const inRange = (key, limit) => {
    if (!(key in record)) return;
    check([...record[key]].every((ch) => {
      const code = ch.charCodeAt(0) - 48;
      return code >= 0 && code < limit;
    }), key + " code range");
  };
  inRange("pct", record.pcts.length);
  inRange("city", record.cities.length);
  inRange("zip", record.zips.length);
  inRange("score", record.scores.length);
  inRange("lastY", record.years.length);
  if ("ratings" in record) inRange("rate", record.ratings.length);
  check(Array.isArray(record.comm) && record.comm.length === record.pcts.length, "commissioner lookup length");
  check(new Set(record.pcts).size === record.pcts.length, "duplicate precincts");

  const house = record.house;
  check(house && typeof house === "object" && ["addr", "city", "lat", "lon"].every((key) => key in house) && Object.keys(house).length === 4, "house fields");
  const houseLen = house.lat.length;
  check(["addr", "city", "lat", "lon"].every((key) => Array.isArray(house[key]) && house[key].length === houseLen), "house column lengths");
  check(house.city.every((city) => Number.isInteger(city) && city >= 0 && city < record.cities.length), "house city range");
  const addressCount = String(record.addrs).split("\n").length;
  for (const token of record.addr.split(",")) {
    check(/^[0-9a-z]+$/.test(token) && parseInt(token, 36) < addressCount, "address index");
  }
  for (const token of record.hh.split(",")) {
    check(token === "" || (/^[0-9a-z]+$/.test(token) && parseInt(token, 36) < houseLen), "household index");
  }
  if (record.mail) {
    check(record.mail && typeof record.mail === "object" && !Array.isArray(record.mail), "mail object");
    for (const [key, value] of Object.entries(record.mail)) {
      check(/^(0|[1-9][0-9]*)$/.test(key) && Number(key) < n, "mail voter index");
      check(Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "string"), "mail value");
    }
  }
  decodeSmoke(record);
  return record;
}

/**
 * Confirm the encoded columns decode without throwing. Does not return voter rows.
 * @param {Record<string, any>} data
 */
function decodeSmoke(data) {
  const n = data.n;
  if (data.vuid.substr((n - 1) * 10, 10).length !== 10) throw new Error("Invalid data: vuid decode");
  if (data.name.split("\n").length !== n) throw new Error("Invalid data: name decode");
  data.addr.split(",").map((token) => parseInt(token, 36));
  data.pct.charCodeAt(0) - 48;
}

/**
 * @param {Record<string, any>} data
 * @param {number[]} indexes
 */
export function sliceData(data, indexes) {
  const addresses = data.addrs.split("\n");
  const addr = data.addr.split(",");
  const hh = data.hh.split(",");
  const reg = data.reg.split(",");
  const names = data.name.split("\n");

  const remap = (values) => {
    /** @type {Map<number, number>} */
    const mapping = new Map();
    /** @type {string[]} */
    const encoded = [];
    /** @type {number[]} */
    const originals = [];
    for (const value of values) {
      if (value === "") {
        encoded.push("");
        continue;
      }
      const old = parseInt(value, 36);
      if (!mapping.has(old)) {
        mapping.set(old, originals.length);
        originals.push(old);
      }
      encoded.push(b36(mapping.get(old)));
    }
    return { encoded: encoded.join(","), originals };
  };

  const nextAddr = remap(indexes.map((i) => addr[i]));
  const nextHh = remap(indexes.map((i) => hh[i]));
  const house = data.house;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [key, value] of Object.entries(data)) {
    if (PUBLIC.includes(key)) out[key] = value;
    else if (key === "n") out[key] = indexes.length;
    else if (key === "vuid") out[key] = indexes.map((i) => value.substr(i * 10, 10)).join("");
    else if (key === "name") out[key] = indexes.map((i) => names[i]).join("\n");
    else if (key === "addrs") out[key] = nextAddr.originals.map((j) => addresses[j]).join("\n");
    else if (key === "addr") out[key] = nextAddr.encoded;
    else if (key === "hh") out[key] = nextHh.encoded;
    else if (key === "reg") out[key] = indexes.map((i) => reg[i]).join(",");
    else if (key === "house") {
      out[key] = Object.fromEntries(Object.keys(house).map((col) => [col, nextHh.originals.map((j) => house[col][j])]));
    } else if (key === "prim") out[key] = value.map((col) => indexes.map((i) => col[i]).join(""));
    else if (PHONE_FIELDS.includes(key)) {
      const col = value.split(",");
      out[key] = indexes.map((i) => col[i]).join(",");
    } else if (CHAR_FIELDS.includes(key)) out[key] = indexes.map((i) => value[i]).join("");
    else if (key === "mail") {
      /** @type {Record<string, string[]>} */
      const mail = {};
      indexes.forEach((old, next) => {
        if (String(old) in value) mail[String(next)] = value[String(old)];
      });
      out[key] = mail;
    } else throw new Error("Unknown field.");
  }
  return out;
}

/**
 * @param {Record<string, any>} data
 */
export function splitVoterData(data) {
  validateVoterData(data);
  /** @type {number[][]} */
  const groups = data.pcts.map(() => []);
  for (let i = 0; i < data.n; i++) groups[data.pct.charCodeAt(i) - 48].push(i);
  /** @type {Record<string, any>} */
  const precincts = {};
  for (let j = 0; j < data.pcts.length; j++) precincts[data.pcts[j]] = sliceData(data, groups[j]);
  const total = Object.values(precincts).reduce((sum, part) => sum + part.n, 0);
  if (total !== data.n) throw new Error("Precinct counts do not sum to the source count.");
  return { county: countyData(data), precincts, full: data };
}

/**
 * @param {string} phone
 */
function formatPhone(phone) {
  return phone ? `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}` : "";
}

/**
 * @param {number | null} day
 */
function showDay(day) {
  if (day == null) return "";
  const date = new Date(Date.UTC(1900, 0, 1) + day * 864e5);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`;
}

/**
 * @param {string} asOf
 * @param {number} months
 */
function windowStart(asOf, months) {
  const [year, month, day] = asOf.split("-").map(Number);
  const end = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  const start = new Date(Date.UTC(year, month - 1 - months, Math.min(day, end)));
  return Math.round((start.getTime() - Date.UTC(1900, 0, 1)) / 864e5);
}

/**
 * Decode one authorized slice into spreadsheet rows. Callers must not log the result.
 * @param {Record<string, any>} data
 */
export function csvRows(data) {
  const header = [
    "Name", "Address", "City", "ZIP", "Precinct", "VUID", "Mobile", "Landline", "Email",
    "Primary score", "Rating", "Status", "New voter", "Newly registered", "Last voted",
    "Voted 2024", "Voted 2026", "2026 method",
  ];
  if (!data?.n) return [header];
  const names = data.name.split("\n");
  const addrs = data.addrs.split("\n");
  const addrIx = data.addr.split(",").map((token) => parseInt(token, 36));
  const cities = data.city;
  const zips = data.zip;
  const pct = data.pct;
  const score = data.score;
  const status = data.status;
  const isNew = data.isNew;
  const v24 = data.v24;
  const v26 = data.v26;
  const lastY = data.lastY;
  const mstat = data.mstat;
  const rate = data.rate || "";
  const mob = data.mob ? data.mob.split(",") : [];
  const land = data.land ? data.land.split(",") : [];
  const mail = data.mail || {};
  const reg = data.reg.split(",").map((token) => (token === "" ? null : parseInt(token, 36)));
  const asOfDay = (() => {
    const [year, month, day] = data.asOf.split("-").map(Number);
    return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(1900, 0, 1)) / 864e5);
  })();
  const from = windowStart(data.asOf, 24);
  const rows = [header];
  for (let i = 0; i < data.n; i++) {
    const address = addrs[addrIx[i]] || (mstat.charCodeAt(i) - 48 === 2 ? "Address withheld on roll" : "");
    const newly = reg[i] != null && reg[i] >= from && reg[i] <= asOfDay;
    const voted26 = v26.charCodeAt(i) - 48;
    rows.push([
      names[i],
      address,
      data.cities[cities.charCodeAt(i) - 48] || "",
      data.zips[zips.charCodeAt(i) - 48] || "",
      data.pcts[pct.charCodeAt(i) - 48] || "",
      data.vuid.substr(i * 10, 10),
      formatPhone(mob[i] || ""),
      formatPhone(land[i] || ""),
      mail[String(i)] ? mail[String(i)][0] : "",
      data.scores[score.charCodeAt(i) - 48] || "",
      data.ratings ? data.ratings[rate.charCodeAt(i) - 48] || "" : "",
      status.charCodeAt(i) - 48 ? "Suspense" : "Active",
      isNew.charCodeAt(i) - 48 ? "Yes" : "No",
      newly ? "Yes" : "No",
      data.years[lastY.charCodeAt(i) - 48] ? `${LAST_PARTY[data.last.charCodeAt(i) - 48] || ""} ${data.years[lastY.charCodeAt(i) - 48]}`.trim() : "",
      v24.charCodeAt(i) - 48 ? "Voted" : "No",
      voted26 ? "Voted" : "No",
      VOTE_2026[voted26] || "",
    ]);
  }
  return rows;
}

/**
 * @param {string[][]} rows
 */
export function csvText(rows) {
  return rows.map((row) => row.map((cell) => {
    const text = String(cell ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(",")).join("\n") + "\n";
}

/**
 * Empty precinct object that keeps county lookup tables.
 * @param {Record<string, any>} county
 */
export function emptyPrecinct(county) {
  return {
    ...county,
    n: 0,
    vuid: "",
    name: "",
    addrs: "",
    addr: "",
    hh: "",
    reg: "",
    house: { addr: [], city: [], lat: [], lon: [] },
    prim: ["", "", "", ""],
    pct: "",
    city: "",
    zip: "",
    status: "",
    score: "",
    isNew: "",
    v26: "",
    v24: "",
    mstat: "",
    last: "",
    lastY: "",
    mob: "",
    land: "",
    mail: {},
    rate: "",
  };
}
