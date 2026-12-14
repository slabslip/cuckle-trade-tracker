import assert from "node:assert/strict";
import {
  buildRookieTeBets, leagueTdRates, minPlusOdds, nextGameByTeam, tierFor,
} from "./rookie-te-bets.mjs";

const row = (pid, name, team, rookie, week, o = {}) => ({
  pid, name, team, rookie, week, share: 0.5, tgt: 3, rz: 1, td: 0, any: 0, first: 0, ...o,
});

// minPlusOdds: p=0.25, edge 0.1 -> need 3.4 -> +340
assert.equal(minPlusOdds(0.25), 340);
assert.equal(minPlusOdds(0.05), 2100);
assert.equal(minPlusOdds(0), null);
assert.equal(minPlusOdds(0.9), 100);

assert.equal(tierFor(null, false), "early");
assert.equal(tierFor(null, true), "pass");
assert.equal(tierFor(450), "look");
assert.equal(tierFor(1000), "long");
assert.equal(tierFor(5000), "pass");

const sched = [
  { week: 14, date: "2026-12-14", home: "JAX", away: "PIT", status: "pre_game" },
  { week: 14, date: "2026-12-13", home: "BAL", away: "TB", status: "complete" },
  { week: 15, date: "2026-12-20", home: "NE", away: "BAL", status: "pre_game" },
  { week: 15, date: "2026-12-20", home: "NYJ", away: "MIA", status: "pre_game" },
];
const next = nextGameByTeam(sched);
assert.equal(next.get("BAL").week, 15);
assert.equal(next.get("BAL").home, false);
assert.equal(next.get("BAL").opp, "NE");
assert.equal(next.get("PIT").opp, "JAX");
assert.ok(!next.has("TB"));

const rows = [
  // veteran TE sets the league rates: 4 rz targets, 2 TDs on them
  row("v1", "Vet", "KC", false, 1, { tgt: 8, rz: 2, td: 1, any: 1, first: 1 }),
  row("v1", "Vet", "KC", false, 2, { tgt: 8, rz: 2, td: 1, any: 1 }),
  row("v1", "Vet", "KC", false, 3, { tgt: 4, rz: 0 }),
  // rookie A: 3 games, red-zone usage
  row("a", "Rook A", "BAL", true, 1, { tgt: 5, rz: 2 }),
  row("a", "Rook A", "BAL", true, 2, { tgt: 4, rz: 1, td: 1, any: 1, first: 1 }),
  row("a", "Rook A", "BAL", true, 3, { tgt: 6, rz: 2 }),
  // rookie B: only 2 games
  row("b", "Rook B", "NYJ", true, 1),
  row("b", "Rook B", "NYJ", true, 2),
  // rookie C: 3 games, no targets
  row("c", "Rook C", "PIT", true, 1, { tgt: 0, rz: 0, share: 0.2 }),
  row("c", "Rook C", "PIT", true, 2, { tgt: 0, rz: 0, share: 0.2 }),
  row("c", "Rook C", "PIT", true, 3, { tgt: 0, rz: 0, share: 0.2 }),
];
const rates = leagueTdRates(rows);
assert.ok(rates.perRz > 0 && rates.perRz <= 0.6);
assert.ok(rates.firstShare > 0 && rates.firstShare < 1);

const book = buildRookieTeBets({ rows, schedule: sched, season: "2026", asOf: "2026-12-14" });
assert.equal(book.v, 1);
assert.deepEqual(book.tes.map((t) => t.pid).sort(), ["a", "b", "c"]);
assert.ok(!book.tes.some((t) => t.pid === "v1"), "veterans never appear");
const a = book.tes.find((t) => t.pid === "a");
const b = book.tes.find((t) => t.pid === "b");
const c = book.tes.find((t) => t.pid === "c");
assert.equal(a.games, 3);
assert.ok(a.p_any > 0 && a.p_any < 1);
assert.ok(a.p_first > 0 && a.p_first < a.p_any);
assert.ok(a.min_first > a.min_any, "first TD needs a longer price than anytime");
assert.equal(a.next.opp, "NE");
assert.equal(a.next.week, 15);
assert.equal(b.tier, "early");
assert.equal(b.min_any, null);
assert.equal(c.p_any, 0);
assert.equal(c.min_any, null);
assert.equal(c.tier, "pass", "no price when expected TDs are zero");
assert.equal(book.next_week, 14);
assert.equal(book.tes[0].pid, "a", "priced rows lead the list");
console.log("rookie-te-bets: ok");
