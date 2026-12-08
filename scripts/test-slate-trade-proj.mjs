#!/usr/bin/env node
/** Mid-week trade must zero ghost starters and reshape H2H slate means. */
import fs from "node:fs";
import {
  scoreSetStartersOwned,
  buildSlatePairProjections,
} from "../lib/live-matchup-progress.mjs";
import { runMonteCarlo } from "../lib/projected-finish-mc.mjs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const src = fs.readFileSync("lib/live-matchup-progress.mjs", "utf8");
const build = fs.readFileSync("build-projected-finish.mjs", "utf8");
const mc = fs.readFileSync("lib/projected-finish-mc.mjs", "utf8");
for (const need of [
  "scoreSetStartersOwned",
  "buildSlatePairProjections",
  "slateProjSd",
]) {
  if (!src.includes(`export function ${need}`)) fail("missing export " + need);
}
if (!build.includes("buildSlatePairProjections") || !build.includes("pairProjections")) {
  fail("build-projected-finish must wire slate pair projections");
}
if (!mc.includes("pairProjections") || !mc.includes("slatePairIndex")) {
  fail("MC must sample from pairProjections for upcoming H2H");
}

// Truman got 13345; Chief still lists 13345 in starters after the trade.
const matchups = [
  { matchup_id: 4, roster_id: 7, starters: ["9758", "13345", "11584"], points: 0 },
  { matchup_id: 4, roster_id: 3, starters: ["11566", "13345", "8137"], points: 0 },
];
const rosters = [
  { roster_id: 7, players: ["9758", "13345", "11584", "6801"] },
  { roster_id: 3, players: ["11566", "11576", "8137"] },
];
const proj = { "9758": 20, "13345": 12, "11584": 14, "11566": 18, "8137": 10, "11576": 7 };

const chief = scoreSetStartersOwned(matchups[1], new Set(rosters[1].players), proj);
if (chief.mu !== 28 || chief.holes !== 1) {
  fail(`Chief ghost Coleman should be zeroed, got mu=${chief.mu} holes=${chief.holes}`);
}
const truman = scoreSetStartersOwned(matchups[0], new Set(rosters[0].players), proj);
if (truman.mu !== 46 || truman.holes !== 0) {
  fail(`Truman should keep Coleman, got mu=${truman.mu} holes=${truman.holes}`);
}

const pairs = buildSlatePairProjections(matchups, rosters, proj, 14);
if (pairs.length !== 1) fail("expected one slate pair");
if (!(pairs[0].mu_a === 46 && pairs[0].mu_b === 28) && !(pairs[0].mu_a === 28 && pairs[0].mu_b === 46)) {
  fail("slate pair means wrong: " + JSON.stringify(pairs[0]));
}

const seats = {
  7: { wins: 6, losses: 7, ties: 0, pf: 1700, pa: 1800, weekPts: [120, 110, 100], proj_mu: 130 },
  3: { wins: 4, losses: 9, ties: 0, pf: 1710, pa: 1900, weekPts: [115, 105, 95], proj_mu: 110 },
};
const out = runMonteCarlo({
  seats,
  remainingPairs: [[7, 3, 14]],
  pairProjections: pairs,
  nSims: 2000,
  seed: 7,
  week: 13,
  includePlayoffs: false,
});
const tMake = out.by_roster["7"].p_make;
// With only 2 seats, make = top 6 of 2 = always 1. Check win via rs: Truman should usually finish #1.
const tRs = out.by_roster["7"].mean_rs_place;
if (!(tRs < 1.25)) fail("Truman should win slate H2H handily, mean_rs_place=" + tRs);

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/projected-finish.json", "utf8"),
);
if (Array.isArray(book.pair_projections) && book.pair_projections.length) {
  const h2h = book.pair_projections.find((p) =>
    (Number(p.a) === 7 && Number(p.b) === 3) || (Number(p.a) === 3 && Number(p.b) === 7));
  if (h2h) {
    const tMu = Number(h2h.a) === 7 ? h2h.mu_a : h2h.mu_b;
    const cMu = Number(h2h.a) === 3 ? h2h.mu_a : h2h.mu_b;
    // Coleman stays on Truman — he should still be favored even after Chief
    // fills ghost starter holes. Gap size moves with lineups.
    if (!(tMu > cMu)) {
      fail(`live Truman should still lead Chief slate: ${tMu} vs ${cMu}`);
    }
  }
  const seat = (book.seats || []).find((s) => s.name === "TrumanCooper");
  if (seat && seat.mc_p_champ == null) fail("Expected finish seats need mc_p_champ");
  if (seat && seat.mc_champ_n == null) fail("Expected finish seats need mc_champ_n");
}

console.log(JSON.stringify({
  ok: true,
  chief_mu: chief.mu,
  truman_mu: truman.mu,
  truman_mean_rs: tRs,
  t_make_toy: tMake,
}, null, 2));
