/**
 * Check the public contact list against the server-only address book,
 * and write a gitignored JSON copy for review.
 *
 *   node scripts/generate-contact-directory.mjs
 *
 * The site does not load that JSON. The Worker reads worker/contact-directory.js.
 * Do not commit contact-directory.local.json.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTACT_DIRECTORY, PARTY_INBOX } from "../worker/contact-directory.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const contacts = JSON.parse(readFileSync(join(root, "src/data/contacts.json"), "utf8"));

const publicSlugs = new Set(contacts.map((person) => person.slug));
const missing = [...publicSlugs].filter((slug) => !CONTACT_DIRECTORY[slug]);
const extra = Object.keys(CONTACT_DIRECTORY).filter((slug) => !publicSlugs.has(slug));

if (missing.length || extra.length) {
  console.error(
    JSON.stringify({
      message: "contact directory does not match the public list",
      missing,
      extra,
    }),
  );
  process.exit(1);
}

const outputPath = join(root, "contact-directory.local.json");
writeFileSync(outputPath, `${JSON.stringify(CONTACT_DIRECTORY, null, 2)}\n`);

const allowed = new Set([
  PARTY_INBOX.toLowerCase(),
  "john.doe@example.com",
  "jane@example.com",
]);
const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const leaks = [];

for (const folder of ["src", "public"]) {
  for (const file of walk(join(root, folder))) {
    if (file.endsWith("contacts.json")) continue;
    const text = readFileSync(file, "utf8");
    const found = text.match(emailPattern) || [];
    for (const email of found) {
      if (!allowed.has(email.toLowerCase())) {
        leaks.push(`${relative(root, file)}: ${email}`);
      }
    }
  }
}

if (leaks.length) {
  console.error("Individual addresses are still in public files:");
  for (const leak of leaks) console.error(`  ${leak}`);
  process.exit(1);
}

console.log(`Wrote ${relative(root, outputPath)} (${Object.keys(CONTACT_DIRECTORY).length} people).`);
console.log("That file is gitignored. The Worker uses worker/contact-directory.js.");

/**
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  /** @type {string[]} */
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) files.push(...walk(path));
    else if (/\.(astro|js|ts|json|md|html|txt|css)$/.test(name)) files.push(path);
  }
  return files;
}
