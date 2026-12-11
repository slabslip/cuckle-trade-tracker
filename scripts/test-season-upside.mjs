#!/usr/bin/env node
/** Season upside door: possible vs started high/avg/low per seat. */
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
  fail("season upside must keep DATA_V and SW cache");
}
if (!build.includes("build-season-upside.mjs")) {
  fail("build.mjs must run build-season-upside.mjs");
}
for (const need of [
  'id: "season_upside"',
  'lab: "Season upside"',
  "function seasonUpsideDetailHtml(",
  'data-season-upside-open="',
  'closest("[data-season-upside-open]")',
  'getLeagueJson("season-upside.json")',
  "seasonUpsideOpenKey",
  "const DATA_DASH_MAX = 32",
  'src.splice(after + 1, 0, "season_upside")',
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
  if (doorIds[29] !== "season_upside" || defIds[29] !== "season_upside") {
    fail("Season upside must be door tile 30");
  }
  if (doorIds[28] !== "roster_changes") fail("must not displace Roster changes");
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/season-upside.json", "utf8"),
);
if (Number(book.v) < 1 || !Array.isArray(book.seats) || book.seats.length < 8) {
  fail("season-upside book missing seats");
}
if (book.n !== book.seats.length) fail("n must match seats length");
if (!book.seats.every((s) => s.rank && s.name
  && s.possible && s.possible.high != null && s.possible.avg != null && s.possible.low != null
  && s.started && s.started.high != null && s.started.avg != null && s.started.low != null
  && Array.isArray(s.weeks) && s.weeks.length >= 1
  && String(s.metric || "").includes("·"))) {
  fail("each seat needs possible/started high·avg·low + week tape");
}
if (!book.seats.every((s) => s.weeks.every((w) => Number(w.possible) >= Number(w.started)))) {
  fail("possible must be >= started every week");
}

const design = "design-season-upside.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("season_upside")) fail(design + " must open season_upside");
}

console.log(JSON.stringify({
  ok: true,
  lab: "Season upside",
  doors: 32,
  season: book.season,
  week: book.week,
  n_weeks: book.n_weeks,
  n: book.n,
  top: book.seats.slice(0, 3).map((s) => ({
    rank: s.rank,
    name: s.name,
    possible: s.possible,
    started: s.started,
  })),
}, null, 2));
