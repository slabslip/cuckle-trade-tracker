#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  applyInFlightWeekResults,
  buildLivePairStates,
  remainingSd,
  starterHasPlayed,
  starterRemainingMu,
} from "./live-matchup-progress.mjs";
import { runMonteCarlo } from "./projected-finish-mc.mjs";

assert.equal(starterHasPlayed({ stats: { gp: 1 } }, 0), true);
assert.equal(starterHasPlayed(null, 12.4), true);
assert.equal(starterHasPlayed(null, 0), false);
assert.equal(starterHasPlayed({ stats: {} }, 0), false);

{
  const row = {
    starters: ["a", "b", "c"],
    players_points: { a: 10, b: 0, c: 0 },
  };
  const stats = { a: { stats: { gp: 1 } }, b: { stats: { gp: 1 } } };
  const proj = { b: 15, c: 20 };
  // b already played (gp) even at 0 pts; c yet to play.
  const rem = starterRemainingMu(row, stats, proj);
  assert.equal(rem.rem_mu, 20);
  assert.equal(rem.pending.length, 1);
  assert.equal(rem.pending[0].player_id, "c");
}

assert.equal(remainingSd(0), 0);
assert.ok(remainingSd(20) >= 6);

{
  const matchups = [
    {
      matchup_id: 1,
      roster_id: 1,
      points: 100,
      starters: ["p1"],
      players_points: { p1: 100 },
    },
    {
      matchup_id: 1,
      roster_id: 2,
      points: 80,
      starters: ["p2"],
      players_points: { p2: 80 },
    },
    {
      matchup_id: 2,
      roster_id: 3,
      points: 50,
      starters: ["p3", "p4"],
      players_points: { p3: 50, p4: 0 },
    },
    {
      matchup_id: 2,
      roster_id: 4,
      points: 40,
      starters: ["p5"],
      players_points: { p5: 40 },
    },
  ];
  const stats = {
    p1: { stats: { gp: 1 } },
    p2: { stats: { gp: 1 } },
    p3: { stats: { gp: 1 } },
    // p4 yet to play
    p5: { stats: { gp: 1 } },
  };
  const proj = { p4: 25 };
  const states = buildLivePairStates(matchups, stats, proj, 13);
  assert.equal(states.length, 2);
  const locked = states.find((s) => s.a === 1 || s.b === 1);
  const open = states.find((s) => s.a === 3 || s.b === 3);
  assert.equal(locked.locked, true);
  assert.equal(open.locked, false);
  assert.equal(open.rem_mu_a + open.rem_mu_b, 25);

  const rosters = [
    { roster_id: 1, settings: { wins: 5, losses: 5, fpts: 1000, fpts_decimal: 0, fpts_against: 900, fpts_against_decimal: 0 } },
    { roster_id: 2, settings: { wins: 5, losses: 5, fpts: 1000, fpts_decimal: 0, fpts_against: 900, fpts_against_decimal: 0 } },
    { roster_id: 3, settings: { wins: 5, losses: 5, fpts: 1000, fpts_decimal: 0, fpts_against: 900, fpts_against_decimal: 0 } },
    { roster_id: 4, settings: { wins: 5, losses: 5, fpts: 1000, fpts_decimal: 0, fpts_against: 900, fpts_against_decimal: 0 } },
  ];
  const applied = applyInFlightWeekResults(rosters, matchups, states);
  const by = Object.fromEntries(applied.rosters.map((r) => [r.roster_id, r.settings]));
  // Locked matchup 1: roster 1 wins.
  assert.equal(by[1].wins, 6);
  assert.equal(by[2].losses, 6);
  // Open matchup 2: no W/L, PF/PA, or week history until it locks.
  assert.equal(by[3].wins, 5);
  assert.equal(by[4].wins, 5);
  assert.equal(by[3].fpts, 1000);
  assert.equal(applied.livePtsByRid[3], undefined);
  // Locked matchup 1 banks PF and week points.
  assert.equal(by[1].fpts, 1100);
  assert.equal(applied.livePtsByRid[1], 100);
}

// Live residual can flip a trailing team that still has mass left.
{
  const mc = runMonteCarlo({
    seats: {
      1: { wins: 6, losses: 6, ties: 0, pf: 1800, pa: 1700, weekPts: [120, 130, 125, 140, 110, 115] },
      2: { wins: 6, losses: 6, ties: 0, pf: 1750, pa: 1750, weekPts: [110, 115, 120, 125, 130, 100] },
      3: { wins: 0, losses: 12, ties: 0, pf: 900, pa: 2000, weekPts: [70, 75, 80, 65, 60, 55] },
      4: { wins: 0, losses: 12, ties: 0, pf: 880, pa: 2000, weekPts: [68, 72, 70, 66, 58, 50] },
      5: { wins: 0, losses: 12, ties: 0, pf: 860, pa: 2000, weekPts: [60, 70, 65, 55, 50, 45] },
      6: { wins: 0, losses: 12, ties: 0, pf: 840, pa: 2000, weekPts: [55, 60, 58, 52, 48, 40] },
      7: { wins: 12, losses: 0, ties: 0, pf: 2200, pa: 1500, weekPts: [160, 155, 170, 165, 150, 158] },
      8: { wins: 11, losses: 1, ties: 0, pf: 2100, pa: 1550, weekPts: [150, 148, 160, 155, 145, 152] },
    },
    remainingPairs: [[1, 2, 13]],
    livePairs: [{
      a: 1,
      b: 2,
      week: 13,
      live_a: 90,
      live_b: 70,
      rem_mu_a: 0,
      rem_mu_b: 40,
      rem_sd_a: 0,
      rem_sd_b: 12,
      locked: false,
    }],
    nSims: 800,
    seed: 3,
    week: 13,
    includePlayoffs: false,
  });
  // Team 2 trails 70–90 but has ~40 yet-to-play — should take RS place ahead of 1 in some sims.
  // mean_rs_place lower = better. Team 2 should sometimes beat team 1.
  assert.ok(mc.by_roster["2"].mean_rs_place < 4);
  assert.ok(mc.by_roster["1"].mean_rs_place < 4);
  // Not a pure lock for team 1: residual gives team 2 a real shot.
  assert.ok(mc.by_roster["2"].mean_rs_place < mc.by_roster["1"].mean_rs_place + 0.75);
}

console.log("live-matchup-progress.test.mjs ok");
