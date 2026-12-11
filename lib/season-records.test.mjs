import assert from "node:assert/strict";
import { buildSeasonRecordsBook, wlLine, winPct } from "./season-records.mjs";

assert.equal(wlLine(11, 3, 0), "11-3");
assert.equal(wlLine(10, 3, 1), "10-3-1");
assert.ok(Math.abs(winPct(11, 3, 0) - 11 / 14) < 1e-9);

const book = buildSeasonRecordsBook({
  leagueId: "test",
  asOf: "2026-12-11",
  standings: [
    {
      season: "2024",
      status: "complete",
      rows: [
        { user_id: "u1", name: "Alpha", wins: 12, losses: 2, ties: 0, fpts: 2000, place: 1 },
        { user_id: "u2", name: "Beta", wins: 8, losses: 6, ties: 0, fpts: 1800, place: 5 },
      ],
    },
    {
      season: "2023",
      status: "complete",
      rows: [
        { user_id: "u1", name: "Alpha", wins: 4, losses: 10, ties: 0, fpts: 1500, place: 9 },
        { user_id: "u2", name: "Beta", wins: 10, losses: 4, ties: 0, fpts: 1900, place: 2 },
      ],
    },
    {
      season: "2026",
      status: "in_season",
      rows: [
        { user_id: "u1", name: "Alpha", wins: 14, losses: 0, ties: 0, fpts: 9999, place: 1 },
      ],
    },
  ],
});

assert.equal(book.n, 2);
const alpha = book.seats.find((s) => s.name === "Alpha");
assert.ok(alpha);
assert.equal(alpha.best.record, "12-2");
assert.equal(alpha.best.season, "2024");
assert.equal(alpha.worst.record, "4-10");
assert.equal(alpha.worst.season, "2023");
assert.equal(alpha.n_seasons, 2); // in_season skipped
assert.ok(String(alpha.metric).includes("12-2"));
assert.ok(String(alpha.metric).includes("4-10"));
assert.equal(book.seats[0].name, "Alpha"); // ranked by best

console.log(JSON.stringify({
  ok: true,
  top: book.seats.map((s) => ({ name: s.name, metric: s.metric })),
}, null, 2));
