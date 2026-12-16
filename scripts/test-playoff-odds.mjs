#!/usr/bin/env node
/** Playoff odds door: make top-6 + first-round bye from Expected finish MC. */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");
const sw = fs.readFileSync("sw.js", "utf8");
const mc = fs.readFileSync("lib/projected-finish-mc.mjs", "utf8");

if (!page.includes('const DATA_V = "') || !/^const CACHE = "chuckle-shell-v\d+/m.test(sw)) {
  fail("playoff odds must keep DATA_V and SW cache");
}
if (!mc.includes("p_make:") || !mc.includes("p_bye:") || !mc.includes("s.mc_p_make") || !mc.includes("s.mc_p_bye")
  || !mc.includes("make_n:") || !mc.includes("s.mc_make_n")
  || !mc.includes("DEFAULT_MC_SIMS = 10000")) {
  fail("MC must emit exact make/bye counts and run 10000 sims");
}
if (!page.includes("function fmtOddsPct(") || !page.includes("toFixed(2)")) {
  fail("UI must format odds with two-decimal exact percents");
}
for (const need of [
  'id: "playoff_odds"',
  'lab: "Playoff odds"',
  "function playoffOddsDetailHtml(",
  'data-playoff-odds-open="',
  'closest("[data-playoff-odds-open]")',
  "playoffOddsOpenKey",
  'canon === "playoff_odds"',
  "const DATA_DASH_MAX = 33",
  'src.splice(after + 1, 0, "playoff_odds")',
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
  if (doorIds[26] !== "playoff_odds" || defIds[26] !== "playoff_odds") {
    fail("Playoff odds must be door tile 27");
  }
  if (doorIds[25] !== "trade_firsts") fail("must not displace Trade FIRSTS");
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/projected-finish.json", "utf8"),
);
if (!Array.isArray(book.seats) || book.seats.length < 2) fail("projected-finish seats missing");
if (!book.seats.every((s) => s.mc_p_make != null && s.mc_p_bye != null
  && s.mc_make_n != null && s.mc_bye_n != null
  && s.mc_p_champ != null && s.mc_champ_n != null)) {
  fail("each seat needs exact mc_p_make/mc_p_bye/mc_p_champ + make_n/bye_n/champ_n");
}
if (Number(book.remaining_games) === 0
  && Number(book.official_week) >= (Number(book.playoff_week_start) || 15) - 1) {
  const title = book.seats.reduce((n, s) => n + Number(s.mc_p_champ || 0), 0);
  if (!(title > 0.99 && title < 1.01)) fail("playoff title odds must sum to 1, got " + title);
  if (!page.includes("function playoffOddsTitleRace(") || !gen.includes("function playoffOddsTitleRace(")) {
    fail("playoff odds must lead with title odds after the regular season");
  }
}
if (book.in_flight) {
  if (!(book.live_open_n > 0) && !(book.live_locked_n >= 0)) {
    fail("in-flight book should report live_open_n / live_locked_n");
  }
  if (!Array.isArray(book.live_pairs)) fail("in-flight book needs live_pairs");
}
const tips = book.seats.find((s) => s.name === "TipsUp");
if (!tips) fail("TipsUp missing");
if (book.in_flight && Number(book.live_open_n) > 0) {
  // Mid-week with open games: a clinch is legitimate (100%) only when no
  // combination of results can drop Tips out of the top 6.
  if (!(tips.mc_p_make > 0.5 && tips.mc_p_make <= 1)) {
    fail("TipsUp mid-week make should be between 50% and 100%, got " + tips.mc_p_make);
  }
} else if (tips.mc_p_make !== 1 && !(tips.mc_p_make > 0.5)) {
  fail("TipsUp make looks broken: " + tips.mc_p_make);
}

const ranked = book.seats.slice().sort((a, b) => (b.mc_p_make - a.mc_p_make) || (b.mc_p_bye - a.mc_p_bye));
const design = "design-playoff-odds.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("playoff_odds")) fail(design + " must open playoff_odds");
}

console.log(JSON.stringify({
  ok: true,
  lab: "Playoff odds",
  doors: 28,
  week: book.week,
  sims: book.mc && book.mc.n_sims,
  top: ranked.slice(0, 3).map((s) => ({
    name: s.name,
    make: s.mc_p_make,
    bye: s.mc_p_bye,
  })),
}, null, 2));
