#!/usr/bin/env node
/** Coulda woulda shoulda door: player search + 2 ahead / 2 behind. */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");
const sw = fs.readFileSync("sw.js", "utf8");
const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/coulda-woulda-shoulda.json", "utf8"),
);

if (!page.includes('const DATA_V = "') || !/^const CACHE = "chuckle-shell-v\d+/m.test(sw)) {
  fail("must keep DATA_V and SW cache");
}
for (const need of [
  'id: "coulda_woulda_shoulda"',
  'lab: "Coulda woulda shoulda"',
  "function couldaWouldaShouldaPortalHtml(",
  'data-coulda-woulda-shoulda-q',
  'data-coulda-woulda-shoulda-pick="',
  'getLeagueJson("coulda-woulda-shoulda.json")',
  "const DATA_DASH_MAX = 29",
  'src.splice(after + 1, 0, "coulda_woulda_shoulda")',
  "2 ahead",
  "2 behind",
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
  if (doorIds[27] !== "coulda_woulda_shoulda" || defIds[27] !== "coulda_woulda_shoulda") {
    fail("Coulda woulda shoulda must be door tile 28");
  }
  if (doorIds[26] !== "playoff_odds") fail("must not displace Playoff odds");
}
if (!Array.isArray(book.players) || book.players.length < 10) fail("book players thin");
{
  const hit = book.players.find((p) =>
    (p.seasons || []).some((s) => (s.ahead || []).length === 2 && (s.behind || []).length === 2));
  if (!hit) fail("need at least one player with full ±2 window");
  const season = hit.seasons.find((s) => s.ahead.length === 2 && s.behind.length === 2);
  if (season.ahead[0].pick_no !== season.pick_no - 2) fail("ahead order wrong");
  if (season.behind[1].pick_no !== season.pick_no + 2) fail("behind order wrong");
}
const design = "design-coulda-woulda-shoulda.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("coulda_woulda_shoulda")) fail(design + " must open tile");
}
if (!fs.readFileSync("build.mjs", "utf8").includes("build-coulda-woulda-shoulda.mjs")) {
  fail("build.mjs must run coulda builder");
}

console.log(JSON.stringify({
  ok: true,
  lab: "Coulda woulda shoulda",
  doors: 28,
  players: book.n_players,
  sample: book.players[0] && book.players[0].name,
}, null, 2));
