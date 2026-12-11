#!/usr/bin/env node
/** Season records door: best · worst completed-season W-L per seat. */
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
  fail("season records must keep DATA_V and SW cache");
}
if (!build.includes("build-season-records.mjs")) {
  fail("build.mjs must run build-season-records.mjs");
}
for (const need of [
  'id: "season_records"',
  'lab: "Season records"',
  "function seasonRecordsDetailHtml(",
  'data-season-records-open="',
  'closest("[data-season-records-open]")',
  'getLeagueJson("season-records.json")',
  "seasonRecordsOpenKey",
  "const DATA_DASH_MAX = 32",
  'src.splice(after + 1, 0, "season_records")',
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
  if (doorIds[31] !== "season_records" || defIds[31] !== "season_records") {
    fail("Season records must be door tile 32");
  }
  if (doorIds[30] !== "black_day") fail("must not displace Black day");
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/season-records.json", "utf8"),
);
if (Number(book.v) < 1 || !Array.isArray(book.seats) || book.seats.length < 8) {
  fail("season-records book missing seats");
}
if (book.n !== book.seats.length) fail("n must match seats length");
if (!book.seats.every((s) => s.rank && s.name
  && s.best && s.best.record && s.best.season
  && s.worst && s.worst.record && s.worst.season
  && Array.isArray(s.seasons) && s.seasons.length >= 1
  && String(s.metric || "").includes("·"))) {
  fail("each seat needs best · worst + year tape");
}

const design = "design-season-records.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("season_records")) fail(design + " must open season_records");
}

console.log(JSON.stringify({
  ok: true,
  lab: "Season records",
  doors: 32,
  n_seasons: book.n_seasons,
  n: book.n,
  top: book.seats.slice(0, 5).map((s) => ({
    rank: s.rank,
    name: s.name,
    metric: s.metric,
    best: s.best && { season: s.best.season, record: s.best.record },
    worst: s.worst && { season: s.worst.season, record: s.worst.record },
  })),
}, null, 2));
