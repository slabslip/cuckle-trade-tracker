#!/usr/bin/env node
/** Black day door: busiest trade calendar days, expand to deals. */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");
const sw = fs.readFileSync("sw.js", "utf8");
const build = fs.readFileSync("build.mjs", "utf8");

if (!page.includes('const DATA_V = "') || !/^const CACHE = "chuckle-shell-v\d+/m.test(sw)) {
  fail("black day must keep DATA_V and SW cache");
}
if (!build.includes("build-black-day.mjs")) {
  fail("build.mjs must run build-black-day.mjs");
}
for (const need of [
  'id: "black_day"',
  'lab: "Black day"',
  "function blackDayDetailHtml(",
  'data-black-day-open="',
  'closest("[data-black-day-open]")',
  'getLeagueJson("black-day.json")',
  "blackDayOpenKey",
  "const DATA_DASH_MAX = 32",
  'src.splice(after + 1, 0, "black_day")',
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}
{
  const doors = (page.match(/const DATA_DOORS = \[([\s\S]*?)\];/) || [])[1] || "";
  const def = (page.match(/const DATA_DASH_DEFAULT = \[([\s\S]*?)\];/) || [])[1] || "";
  const doorIds = [...doors.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  const defIds = [...def.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  if (doorIds.length !== 32 || defIds.length !== 32) {
    fail("DATA_DOORS / DEFAULT must be 32 tiles, got " + doorIds.length + "/" + defIds.length);
  }
  if (doorIds[30] !== "black_day" || defIds[30] !== "black_day") {
    fail("Black day must be door tile 31");
  }
  if (doorIds[29] !== "season_upside") fail("must not displace Season upside");
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/black-day.json", "utf8"),
);
if (Number(book.v) < 1 || !Array.isArray(book.days) || book.days.length < 3) {
  fail("black-day book missing days");
}
if (book.n !== book.days.length) fail("n must match days length");
if (!book.peak || !String(book.peak.title || "").startsWith("Black ")) {
  fail("peak must be titled Black <weekday>");
}
if (!book.days.every((d) => d.rank && d.title && String(d.title).startsWith("Black ")
  && d.date && d.n >= 1 && Array.isArray(d.trades) && d.trades.length === d.n
  && d.trades.every((t) => t.transaction_id && t.headline))) {
  fail("each day needs Black title + full trade list");
}
{
  const detail = (page.match(/function blackDayDetailHtml\([\s\S]*?\n    function /) || [])[0]
    || (gen.match(/function blackDayDetailHtml\([\s\S]*?\n    function /) || [])[0]
    || "";
  if (!detail.includes("bag.in") || detail.includes("gave") || detail.includes(" · gave ")) {
    fail("Black day detail must list only what each seat received (no gave line)");
  }
  if (!detail.includes("black-deal") || !detail.includes("black-deal-list")
    || !detail.includes("black-deal-arrow") || !detail.includes("<li>")) {
    fail("Black day deals must be left/right columns with bullet lists and ↔");
  }
  if (!(page.includes(".black-deal") || gen.includes(".black-deal"))) {
    fail("Black day deal CSS missing");
  }
}

const design = "design-black-day.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("black_day")) fail(design + " must open black_day");
}

console.log(JSON.stringify({
  ok: true,
  lab: "Black day",
  doors: 32,
  peak: book.peak,
  top: book.days.slice(0, 5).map((d) => ({
    rank: d.rank,
    title: d.title,
    date: d.date,
    n: d.n,
  })),
}, null, 2));
