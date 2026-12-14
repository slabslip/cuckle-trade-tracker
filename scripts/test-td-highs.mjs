#!/usr/bin/env node
/** TD highs door: top 20 single-week team touchdown totals. */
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
if (!build.includes("build-td-highs.mjs")) {
  fail("build.mjs must run build-td-highs.mjs");
}
for (const need of [
  'id: "td_highs"',
  'lab: "TD highs"',
  "function tdHighsDetailHtml(",
  'data-td-highs-open="',
  'closest("[data-td-highs-open]")',
  'getLeagueJson("td-highs.json")',
  "tdHighsOpenKey",
  "const DATA_DASH_MAX = 33",
  'src.splice(after + 1, 0, "td_highs")',
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}
{
  const doors = (page.match(/const DATA_DOORS = \[([\s\S]*?)\];/) || [])[1] || "";
  const def = (page.match(/const DATA_DASH_DEFAULT = \[([\s\S]*?)\];/) || [])[1] || "";
  const doorIds = [...doors.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  const defIds = [...def.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  if (doorIds.length !== 33 || defIds.length !== 33) {
    fail("DATA_DOORS / DEFAULT must be 33 tiles, got " + doorIds.length + "/" + defIds.length);
  }
  if (doorIds[32] !== "td_highs" || defIds[32] !== "td_highs") {
    fail("TD highs must be door tile 33");
  }
  if (doorIds[31] !== "season_records") fail("must not displace Season records");
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/td-highs.json", "utf8"),
);
if (Number(book.v) < 1 || !Array.isArray(book.games) || book.games.length !== 20) {
  fail("td-highs book must hold the top 20 team-weeks");
}
if (!book.games.every((g, i) => g.rank === i + 1 && g.name && g.season && g.week != null
  && Number.isInteger(g.td) && g.td === g.pass_td + g.rush_td + g.rec_td + g.other_td
  && g.metric === String(g.td) && Array.isArray(g.scorers) && g.scorers.length >= 1
  && g.scorers.reduce((n, p) => n + p.td, 0) === g.td)) {
  fail("each game needs rank/name/season/week, a consistent TD split, and scorers that sum to it");
}
for (let i = 1; i < book.games.length; i++) {
  if (book.games[i].td > book.games[i - 1].td) fail("games must be sorted by TDs, high to low");
}
if (!(book.n_team_weeks >= 1000)) fail("book must cover every season's team-weeks");

const design = "design-td-highs.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("td_highs")) fail(design + " must open td_highs");
}

console.log(JSON.stringify({
  ok: true,
  lab: "TD highs",
  doors: 33,
  n_seasons: book.n_seasons,
  n_team_weeks: book.n_team_weeks,
  top: book.games.slice(0, 5).map((g) => ({
    rank: g.rank,
    name: g.name,
    season: g.season,
    week: g.week,
    td: g.td,
  })),
}, null, 2));
