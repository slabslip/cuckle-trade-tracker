#!/usr/bin/env node
/** Open in-flight matchups must not count as finished games in form, PF/PA, or week history. */
import {
  applyInFlightWeekResults,
  buildLivePairStates,
  remainingSd,
  slateProjSd,
} from "../lib/live-matchup-progress.mjs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const rosters = [
  { roster_id: 6, settings: { wins: 5, losses: 8, fpts: 1881, fpts_decimal: 86, fpts_against: 1851, fpts_against_decimal: 84 } },
  { roster_id: 4, settings: { wins: 4, losses: 9, fpts: 1344, fpts_decimal: 20, fpts_against: 1972, fpts_against_decimal: 86 } },
  { roster_id: 1, settings: { wins: 9, losses: 4, fpts: 2000, fpts_decimal: 0, fpts_against: 1800, fpts_against_decimal: 0 } },
  { roster_id: 2, settings: { wins: 7, losses: 6, fpts: 1900, fpts_decimal: 0, fpts_against: 1800, fpts_against_decimal: 0 } },
];
const matchups = [
  { matchup_id: 1, roster_id: 6, starters: ["a", "b"], players_points: { a: 4.5, b: 0 }, points: 4.5 },
  { matchup_id: 1, roster_id: 4, starters: ["c", "d"], players_points: { c: 0, d: 0 }, points: 0 },
  { matchup_id: 2, roster_id: 1, starters: ["e"], players_points: { e: 120 }, points: 120 },
  { matchup_id: 2, roster_id: 2, starters: ["f"], players_points: { f: 100 }, points: 100 },
];
const stats = { a: { stats: { gp: 1 } }, e: { stats: { gp: 1 } }, f: { stats: { gp: 1 } } };
const proj = { a: 10, b: 120, c: 80, d: 0, e: 0, f: 0 };

const states = buildLivePairStates(matchups, stats, proj, 14);
const open = states.find((s) => s.a === 4 || s.b === 4);
const done = states.find((s) => s.a === 1 || s.b === 1);
if (!open || open.locked) fail("berg/ARae matchup should stay open");
if (!done || !done.locked) fail("fully played matchup should lock");

const out = applyInFlightWeekResults(rosters, matchups, states);
if (out.livePtsByRid[6] != null || out.livePtsByRid[4] != null) {
  fail("open matchup points must not enter week history");
}
if (out.livePtsByRid[1] !== 120 || out.livePtsByRid[2] !== 100) {
  fail("locked matchup points should enter week history");
}
const berg = out.rosters.find((r) => r.roster_id === 6).settings;
if (berg.fpts !== 1881 || berg.fpts_decimal !== 86 || berg.wins !== 5) {
  fail("open matchup must not change berg PF or record: " + JSON.stringify(berg));
}
const king = out.rosters.find((r) => r.roster_id === 1).settings;
if (king.fpts !== 2120 || king.wins !== 10) {
  fail("locked matchup should bank PF and W: " + JSON.stringify(king));
}

if (remainingSd(126) > slateProjSd(126) + 0.01) {
  fail("yet-to-play SD must not exceed pre-kickoff slate SD");
}

console.log(JSON.stringify({ ok: true, open_rem_sd: remainingSd(126) }, null, 2));
