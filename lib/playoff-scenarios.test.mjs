#!/usr/bin/env node
import assert from "node:assert/strict";
import { attachPlayoffPaths } from "./playoff-paths.mjs";
import { attachPlayoffScenarios } from "./playoff-scenarios.mjs";

const seat = (id, name, w, l, pf, opp) => ({
  roster_id: id, name, wins: w, losses: l, ties: 0, pf, remaining: [{ week: 14, opp_roster_id: opp }],
});

// 4 teams, top-2 make it. A (9-4) and B (5-8) are decided; C (7-6) vs D (7-6) fight for the last spot.
const book = {
  seats: [seat(1, "A", 9, 4, 1000, 2), seat(2, "B", 5, 8, 900, 1), seat(3, "C", 7, 6, 800, 4), seat(4, "D", 7, 6, 850, 3)],
  pair_projections: [
    { a: 1, b: 2, week: 14, mu_a: 130, mu_b: 130 },
    { a: 3, b: 4, week: 14, mu_a: 140, mu_b: 120 },
  ],
};
attachPlayoffPaths(book.seats, { lastRegularWeek: 14, makeCutoff: 2, byeCutoff: 1 });
const r = attachPlayoffScenarios(book, { lastRegularWeek: 14, makeCutoff: 2, byeCutoff: 1 });
assert.equal(r.enumerated, true);

const c = book.seats[2].scenarios;
assert.equal(c.goal, "playoffs");
assert.equal(c.rows[0].atoms[0].t, "Win");
assert.ok(c.rows[0].p > 0.55 && c.rows[0].p < 0.8, "C is the favourite: " + c.rows[0].p);
for (let i = 1; i < c.rows.length; i++) assert.ok(c.rows[i - 1].p >= c.rows[i].p, "sorted by odds desc");

// Clinched / eliminated seats get no scenario list.
assert.equal(book.seats[1].scenarios, undefined);

// Several open weeks: not supported, no scenarios.
const multi = {
  seats: [
    { roster_id: 1, name: "A", wins: 1, losses: 1, ties: 0, pf: 1, remaining: [{ week: 13, opp_roster_id: 2 }, { week: 14, opp_roster_id: 2 }] },
    { roster_id: 2, name: "B", wins: 1, losses: 1, ties: 0, pf: 1, remaining: [{ week: 13, opp_roster_id: 1 }, { week: 14, opp_roster_id: 1 }] },
  ],
};
assert.equal(attachPlayoffScenarios(multi, { lastRegularWeek: 14 }).enumerated, false);
console.log("playoff-scenarios.test.mjs ok");
