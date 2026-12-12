#!/usr/bin/env node
import assert from "node:assert/strict";
import { attachPlayoffPaths, collectGames } from "./playoff-paths.mjs";

const seat = (id, name, w, l, opp) => ({
  roster_id: id, name, wins: w, losses: l, ties: 0, remaining: opp ? [{ week: 14, opp_roster_id: opp }] : [],
});

// 4 teams, 2 playoff spots (cutoff passed), 1 week left: A-B, C-D.
{
  const seats = [seat(1, "A", 9, 4, 2), seat(2, "B", 5, 8, 1), seat(3, "C", 7, 6, 4), seat(4, "D", 7, 6, 3)];
  assert.equal(collectGames(seats, 14).length, 2);
  attachPlayoffPaths(seats, { lastRegularWeek: 14, makeCutoff: 2, byeCutoff: 1 });
  const by = Object.fromEntries(seats.map((s) => [s.name, s.need]));
  assert.equal(by.A.make.status, "clinched");
  assert.equal(by.B.make.status, "out");
  assert.equal(by.A.bye.status, "clinched");
  // C and D tie on wins for the last spot only if they split with A winning: C wins -> 8-6 vs A 9-5 or 10-4.
  assert.equal(by.C.make.status, "alive");
  assert.deepEqual(by.C.make.lines.map((l) => l.text), ["C beats D"]);
  assert.equal(by.D.make.lines[0].text, "D beats C");
}

// Win/lose of a third party matters and is named.
{
  const seats = [
    seat(1, "A", 8, 5, 2), seat(2, "B", 8, 5, 1), seat(3, "C", 7, 6, 4), seat(4, "D", 6, 7, 3),
    seat(5, "E", 7, 6, 6), seat(6, "F", 6, 7, 5),
  ];
  attachPlayoffPaths(seats, { lastRegularWeek: 14, makeCutoff: 3, byeCutoff: 1 });
  const e = seats.find((s) => s.name === "E").need.make;
  assert.equal(e.status, "alive");
  assert.ok(e.lines.length >= 1);
}

// Too many open games: no enumeration, no `need`.
{
  const seats = [];
  for (let i = 1; i <= 20; i += 2) {
    seats.push({ roster_id: i, name: "T" + i, wins: 5, losses: 5, remaining: [
      { week: 11, opp_roster_id: i + 1 }, { week: 12, opp_roster_id: i + 1 } ] });
    seats.push({ roster_id: i + 1, name: "T" + (i + 1), wins: 5, losses: 5, remaining: [
      { week: 11, opp_roster_id: i }, { week: 12, opp_roster_id: i } ] });
  }
  const r = attachPlayoffPaths(seats, { lastRegularWeek: 14 });
  assert.equal(r.enumerated, false);
  assert.equal(seats[0].need, undefined);
}

console.log("playoff-paths.test.mjs ok");
