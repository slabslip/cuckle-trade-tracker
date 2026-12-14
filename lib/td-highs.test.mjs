import assert from "node:assert/strict";
import { buildTdHighsBook, tdsForStarters } from "./td-highs.mjs";

const stats = {
  qb: { pass_td: 3, rush_td: 1 },
  wr: { rec_td: 2 },
  rb: { rush_td: 1, rec_td: 1 },
  ret: { kr_td: 1 },
  bench: { rec_td: 5 },
  nobody: {},
};
const players = {
  qb: { full_name: "Q B", position: "QB" },
  wr: { first_name: "W", last_name: "R", position: "WR" },
};
const t = tdsForStarters(["qb", "wr", "rb", "ret", "nobody", "0", "missing"], stats, players);
assert.equal(t.td, 3 + 1 + 2 + 2 + 1);
assert.equal(t.pass_td, 3);
assert.equal(t.rush_td, 2);
assert.equal(t.rec_td, 3);
assert.equal(t.other_td, 1);
assert.deepEqual(t.scorers.map((s) => s.player_id), ["qb", "rb", "wr", "ret"]);
assert.equal(t.scorers[0].name, "Q B");
assert.equal(t.scorers[2].name, "W R");
assert.equal(t.scorers[1].name, "rb"); // no catalog entry
assert.ok(!t.scorers.some((s) => s.player_id === "bench"));

const mk = (season, week, name, td, points) => ({
  season, week, name, user_id: name, td, points,
  pass_td: td, rush_td: 0, rec_td: 0, other_td: 0, scorers: [],
});
const book = buildTdHighsBook({
  leagueId: "x",
  asOf: "2026-12-14",
  topN: 3,
  rows: [
    mk("2025", 1, "A", 9, 100),
    mk("2026", 2, "B", 12, 90),
    mk("2024", 3, "C", 12, 150),
    mk("2023", 4, "D", 4, 50),
  ],
});
assert.equal(book.n_team_weeks, 4);
assert.equal(book.n_seasons, 4);
assert.equal(book.games.length, 3);
assert.deepEqual(book.games.map((g) => g.name), ["C", "B", "A"]); // tie on 12 -> points
assert.equal(book.games[0].rank, 1);
assert.equal(book.games[0].metric, "12");
assert.ok(book.games[0].sub.includes("2024 W3"));

console.log(JSON.stringify({ ok: true, top: book.games.map((g) => [g.rank, g.name, g.td]) }));
