#!/usr/bin/env node
/** Home rookie TE bet board: builder wiring, page section, and weekly refresh job. */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");
const sw = fs.readFileSync("sw.js", "utf8");
const build = fs.readFileSync("build.mjs", "utf8");
const wf = fs.readFileSync(".github/workflows/rookie-te-weekly.yml", "utf8");

if (!page.includes('const DATA_V = "') || !/^const CACHE = "chuckle-shell-v\d+/m.test(sw)) {
  fail("rookie TE board must keep DATA_V and SW cache");
}
if (!build.includes("build-rookie-te-bets.mjs")) fail("build.mjs must run build-rookie-te-bets.mjs");
for (const need of [
  'getLeagueJson("rookie-te-bets.json")',
  "function homeRookieBetsHtml(",
  "+ homeRookieBetsHtml();",
  'aria-label="Rookie TE bets"',
  "rookieTeBetsBook = null",
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}
{
  const prog = gen.slice(gen.indexOf("function leagueInProgress()"));
  const body = prog.slice(0, prog.indexOf("function rookieBetPlus"));
  if (body.indexOf("homeDeskHtml()") > body.indexOf("homeRookieBetsHtml()")) {
    fail("rookie TE bets must sit below Team Ideas on Home");
  }
}
for (const need of ["cron:", "build-rookie-te-bets.mjs", "bust-data-v.mjs", "rookie-te-bets.json"]) {
  if (!wf.includes(need)) fail("weekly workflow missing: " + need);
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/rookie-te-bets.json", "utf8"),
);
if (Number(book.v) < 1 || !Array.isArray(book.tes) || !book.tes.length) fail("book needs rookie TEs");
for (const t of book.tes) {
  if (!t.name || !t.team || !["look", "long", "pass", "early"].includes(t.tier)) {
    fail("bad TE row: " + JSON.stringify(t));
  }
  if (t.tier === "look" || t.tier === "long") {
    if (!(t.min_any >= 100) || !(t.min_first > t.min_any)) fail("price order wrong for " + t.name);
  }
  if (t.tier === "early" && (t.min_any != null || t.games >= book.min_games)) {
    fail("early rows must have too few games and no price: " + t.name);
  }
}
const tiers = book.tes.map((t) => ["look", "long", "pass", "early"].indexOf(t.tier));
if (tiers.some((x, i) => i && x < tiers[i - 1])) fail("rows must run look, long, pass, early");
console.log("rookie te bets: ok (" + book.tes.length + " TEs)");
