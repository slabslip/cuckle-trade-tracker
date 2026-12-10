import assert from "node:assert/strict";
import { buildSeasonUpsideBook } from "./season-upside.mjs";

const rosterPositions = ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "BN", "BN"];
const players = {
  "1": { position: "QB" },
  "2": { position: "RB" },
  "3": { position: "RB" },
  "4": { position: "WR" },
  "5": { position: "WR" },
  "6": { position: "WR" },
  "7": { position: "TE" },
  "8": { position: "RB" }, // bench stud
  "9": { position: "WR" },
};

function row(rid, points, players_points) {
  return { roster_id: rid, points, players_points };
}

const weeks = [
  {
    week: 1,
    rows: [
      row(1, 100, { "1": 20, "2": 15, "3": 10, "4": 12, "5": 11, "6": 10, "7": 8, "8": 25, "9": 5 }),
      row(2, 110, { "1": 22, "2": 18, "3": 14, "4": 13, "5": 12, "6": 11, "7": 9, "8": 8, "9": 7 }),
    ],
  },
  {
    week: 2,
    rows: [
      row(1, 80, { "1": 18, "2": 10, "3": 8, "4": 9, "5": 8, "6": 7, "7": 6, "8": 30, "9": 4 }),
      row(2, 95, { "1": 20, "2": 16, "3": 12, "4": 11, "5": 10, "6": 9, "7": 8, "8": 7, "9": 6 }),
    ],
  },
];

const book = buildSeasonUpsideBook({
  weeks,
  rosterPositions,
  players,
  ownerByRoster: { 1: "u1", 2: "u2" },
  nameByUser: { u1: "Alpha", u2: "Beta" },
  season: 2026,
  week: 2,
  leagueId: "test",
  asOf: "2026-12-10",
});

assert.equal(book.v, 1);
assert.equal(book.n, 2);
assert.equal(book.n_weeks, 2);
assert.equal(book.seats.length, 2);

const alpha = book.seats.find((s) => s.name === "Alpha");
assert.ok(alpha);
assert.ok(alpha.possible.high > alpha.started.high
  || alpha.possible.avg >= alpha.started.avg);
assert.equal(alpha.weeks.length, 2);
assert.ok(alpha.weeks.every((w) => w.possible >= w.started));
assert.ok(String(alpha.metric).includes("·"));
assert.ok(String(alpha.sub).includes("started"));

// Ranked by possible ceiling.
assert.equal(book.seats[0].rank, 1);
assert.ok(book.seats[0].possible.high >= book.seats[1].possible.high);

console.log(JSON.stringify({ ok: true, top: book.seats[0].name, metric: book.seats[0].metric }, null, 2));
