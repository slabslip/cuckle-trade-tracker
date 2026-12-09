#!/usr/bin/env node
/** Roster changes door: Week 1 vs latest finished week per seat. */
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
  fail("roster changes must keep DATA_V and SW cache");
}
if (!build.includes("build-roster-changes.mjs")) {
  fail("build.mjs must run build-roster-changes.mjs");
}
for (const need of [
  'id: "roster_changes"',
  'lab: "Roster changes"',
  "function rosterChangesDetailHtml(",
  'data-roster-changes-open="',
  'closest("[data-roster-changes-open]")',
  'getLeagueJson("roster-changes.json")',
  "rosterChangesOpenKey",
  "const DATA_DASH_MAX = 29",
  'src.splice(after + 1, 0, "roster_changes")',
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}
{
  const doors = (page.match(/const DATA_DOORS = \[([\s\S]*?)\];/) || [])[1] || "";
  const def = (page.match(/const DATA_DASH_DEFAULT = \[([\s\S]*?)\];/) || [])[1] || "";
  const doorIds = [...doors.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  const defIds = [...def.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  if (doorIds.length !== 29 || defIds.length !== 29) {
    fail("DATA_DOORS / DEFAULT must be 29 tiles, got " + doorIds.length + "/" + defIds.length);
  }
  if (doorIds[28] !== "roster_changes" || defIds[28] !== "roster_changes") {
    fail("Roster changes must be door tile 29");
  }
  if (doorIds[27] !== "coulda_woulda_shoulda") fail("must not displace Coulda woulda shoulda");
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/roster-changes.json", "utf8"),
);
if (Number(book.v) < 1 || !Array.isArray(book.seats) || book.seats.length < 8) {
  fail("roster-changes book missing seats");
}
if (book.n !== book.seats.length) fail("n must match seats length");
if (!book.seats.every((s) => s.rank && s.name && s.churn != null
  && Array.isArray(s.kept) && Array.isArray(s.gone) && Array.isArray(s.added)
  && s.kept_n === s.kept.length && s.gone_n === s.gone.length && s.added_n === s.added.length)) {
  fail("each seat needs rank/name/churn/kept/gone/added counts");
}
{
  const unnamed = book.seats.flatMap((s) => [...(s.kept || []), ...(s.gone || []), ...(s.added || [])])
    .filter((p) => /^Player\s+\d+$/i.test(String(p.name || "")));
  if (unnamed.length > 5) {
    fail("too many unresolved Player #### names: " + unnamed.length);
  }
}
if (!fs.readFileSync("build-roster-changes.mjs", "utf8").includes("loadNflPlayers")) {
  fail("build-roster-changes.mjs must loadNflPlayers");
}
const design = "design-roster-changes.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("roster_changes")) fail(design + " must open roster_changes");
}

console.log(JSON.stringify({
  ok: true,
  lab: "Roster changes",
  doors: 29,
  season: book.season,
  start_week: book.start_week,
  end_week: book.end_week,
  n: book.n,
  top: book.seats.slice(0, 3).map((s) => ({
    rank: s.rank,
    name: s.name,
    churn: s.churn,
    gone_n: s.gone_n,
    added_n: s.added_n,
    kept_n: s.kept_n,
  })),
}, null, 2));
