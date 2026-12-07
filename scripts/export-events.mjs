/**
 * Writes public/events-index.json from the markdown event files
 * so the Worker can merge them with events saved in D1.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "src/content/events");
const files = (await readdir(dir)).filter((name) => name.endsWith(".md"));

function field(block, name) {
  const match = block.match(new RegExp(`^${name}:\\s*(.*)$`, "m"));
  if (!match) return "";
  return match[1].trim().replace(/^["']|["']$/g, "");
}

const events = [];
for (const file of files) {
  const raw = await readFile(join(dir, file), "utf8");
  const front = raw.match(/^---\n([\s\S]*?)\n---/);
  if (!front) continue;
  const block = front[1];
  const id = file.replace(/\.md$/, "");
  const listingOnly = /^listing_only:\s*true\s*$/m.test(block);
  const pageUrl = field(block, "page_url");
  events.push({
    id,
    title: field(block, "title"),
    date: field(block, "date").slice(0, 10),
    time: field(block, "time"),
    location: field(block, "location"),
    category: field(block, "category"),
    listingOnly,
    href: pageUrl || (listingOnly ? "" : `/events/${id}/`),
    blurb: field(block, "description"),
    facebook: field(block, "facebook_url"),
    address: field(block, "address"),
  });
}

events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
await writeFile(join(root, "public/events-index.json"), `${JSON.stringify(events, null, 2)}\n`);
console.log(`Wrote ${events.length} events to public/events-index.json`);
