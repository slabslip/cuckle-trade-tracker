#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  gameStateByTeam,
  lineupSlots,
  resolveLineup,
  slotAccepts,
  summarizeLineup,
} from "./lineup-availability.mjs";
import {
  buildLivePairStates,
  buildSlatePairProjections,
  starterHasPlayed,
} from "./live-matchup-progress.mjs";

assert.deepEqual(
  lineupSlots(["QB", "RB", "FLEX", "BN", "BN", "IR"]),
  ["QB", "RB", "FLEX"],
);
assert.equal(slotAccepts("FLEX", "TE"), true);
assert.equal(slotAccepts("FLEX", "QB"), false);
assert.equal(slotAccepts("SUPER_FLEX", "QB"), true);
assert.equal(starterHasPlayed(null, -2.5), true);

const sched = [
  { week: 14, status: "complete", home: "NE", away: "MIN" },
  { week: 14, status: "in_progress", home: "KC", away: "DEN" },
  { week: 14, status: "pre_game", home: "BUF", away: "GB" },
  { week: 14, status: "pre_game", home: "CHI", away: "DET" },
];
const gameByTeam = gameStateByTeam(sched, 14);
assert.equal(gameStateByTeam(sched, 99), null);

const players = {
  qb: { position: "QB", team: "BUF" },
  rbOut: { position: "RB", team: "CHI", injury_status: "Out" },
  rbBench: { position: "RB", team: "DET" },
  wrBye: { position: "WR", team: "ARI" },
  wrBench: { position: "WR", team: "GB" },
  wrPlayed: { position: "WR", team: "MIN" },
  teLive: { position: "TE", team: "KC" },
  teBenchPlayed: { position: "TE", team: "NE" },
  ghost: { position: "RB", team: "DET" },
};
const proj = {
  qb: 20, rbOut: 14, rbBench: 9, wrBye: 12, wrBench: 7, wrPlayed: 11, teLive: 10, teBenchPlayed: 30, ghost: 15,
};
const slots = ["QB", "RB", "WR", "WR", "TE", "FLEX"];
const row = {
  starters: ["qb", "rbOut", "wrBye", "wrPlayed", "teLive", "ghost"],
  players: ["qb", "rbOut", "rbBench", "wrBye", "wrBench", "wrPlayed", "teLive", "teBenchPlayed"],
  players_points: { wrPlayed: 0, teLive: 4 },
};
const ctx = { slots, players, gameByTeam, projByPid: proj, requireOwned: true };

const lines = resolveLineup(row, ctx);
const by = Object.fromEntries(lines.map((l) => [l.slot + ":" + (l.sub_for || l.player_id), l]));
// Out RB replaced by healthy bench RB; bye WR replaced by bench WR.
assert.ok(by["RB:rbOut"] && by["RB:rbOut"].player_id === "rbBench");
assert.ok(by["WR:wrBye"] && by["WR:wrBye"].player_id === "wrBench");
// Finished game locks at its score even when the score is 0.
const played = lines.find((l) => l.slot === "WR" && l.player_id === "wrPlayed");
assert.equal(played.state, "done");
assert.equal(played.expected, 0);
// In-progress game: live 4 of a 10 projection leaves 6.
const live = lines.find((l) => l.player_id === "teLive");
assert.equal(live.state, "live");
assert.equal(live.rem, 6);
assert.equal(live.expected, 10);
// Traded-away starter stays a hole; completed-game bench player is not a sub.
const ghost = lines.find((l) => l.slot === "FLEX");
assert.equal(ghost.hole, true);
assert.ok(!lines.some((l) => l.player_id === "teBenchPlayed"));

const sum = summarizeLineup(lines);
assert.equal(sum.holes, 1);
assert.equal(sum.subs.length, 2);
assert.equal(sum.rem_mu, 20 + 9 + 7 + 6);
assert.equal(sum.mu, 20 + 9 + 7 + 0 + 10 + 0);

// Out starter with no eligible healthy bench scores zero instead of phantom points.
{
  const r = resolveLineup(
    { starters: ["rbOut"], players: ["rbOut"], players_points: {} },
    { slots: ["RB"], players, gameByTeam, projByPid: proj },
  );
  assert.equal(r[0].state, "none");
  assert.equal(r[0].expected, 0);
}

// IR/taxi stash players are never auto-subbed in.
{
  const r = resolveLineup(
    { roster_id: 7, starters: ["rbOut"], players: ["rbOut", "rbBench"], players_points: {} },
    { slots: ["RB"], players, gameByTeam, projByPid: proj, stashByRid: { 7: new Set(["rbBench"]) } },
  );
  assert.equal(r[0].state, "none");
  const r2 = resolveLineup(
    { roster_id: 7, starters: ["rbOut"], players: ["rbOut", "rbBench"], players_points: {} },
    { slots: ["RB"], players, gameByTeam, projByPid: proj, stashByRid: { 7: new Set() } },
  );
  assert.equal(r2[0].player_id, "rbBench");
}

// Slate and live agree on the same lineup.
{
  const matchups = [
    { matchup_id: 1, roster_id: 1, starters: row.starters, players: row.players, players_points: row.players_points, points: 4 },
    { matchup_id: 1, roster_id: 2, starters: ["qb"], players: ["qb"], players_points: {}, points: 0 },
  ];
  const rosters = [
    { roster_id: 1, players: row.players },
    { roster_id: 2, players: ["qb"] },
  ];
  const c = { slots, players, gameByTeam };
  const slate = buildSlatePairProjections(matchups, rosters, proj, 14, c);
  const liveStates = buildLivePairStates(matchups, {}, proj, 14, c);
  assert.equal(slate[0].mu_a, 4 + liveStates[0].rem_mu_a);
  assert.equal(liveStates[0].locked, false);
}

console.log("lineup-availability.test.mjs ok");
