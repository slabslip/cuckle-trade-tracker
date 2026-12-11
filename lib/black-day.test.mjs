import assert from "node:assert/strict";
import { blackTitle, buildBlackDayBook, prettyDate, weekdayForDate } from "./black-day.mjs";

assert.equal(weekdayForDate("2024-11-27"), "Wednesday");
assert.equal(blackTitle("2024-11-27"), "Black Wednesday");
assert.equal(prettyDate("2024-11-27"), "Nov 27, 2024");

const book = buildBlackDayBook({
  leagueId: "test",
  asOf: "2026-12-11",
  topN: 3,
  trades: [
    { transaction_id: "a", date: "2024-11-27", created: 3, season: "2024", week: 12, user_ids: ["1", "2"] },
    { transaction_id: "b", date: "2024-11-27", created: 2, season: "2024", week: 12, user_ids: ["3", "4"] },
    { transaction_id: "c", date: "2024-11-27", created: 1, season: "2024", week: 12, user_ids: ["5", "6"] },
    { transaction_id: "d", date: "2025-05-13", created: 9, season: "2025", week: 1, user_ids: ["1", "3"] },
    { transaction_id: "e", date: "2025-05-13", created: 8, season: "2025", week: 1, user_ids: ["2", "4"] },
    { transaction_id: "f", date: "2026-10-02", created: 7, season: "2026", week: 4, user_ids: ["1", "2"] },
  ],
  tape: [
    {
      transaction_id: "a",
      date: "2024-11-27",
      season: "2024",
      week: 12,
      sides: {
        Alpha: { in: ["Player A"], out: ["Pick 1"] },
        Beta: { in: ["Pick 1"], out: ["Player A"] },
      },
    },
  ],
});

assert.equal(book.v, 1);
assert.equal(book.n, 3);
assert.equal(book.peak.title, "Black Wednesday");
assert.equal(book.peak.n, 3);
assert.equal(book.days[0].title, "Black Wednesday");
assert.equal(book.days[0].trades.length, 3);
assert.equal(book.days[0].trades[0].headline, "Alpha ↔ Beta");
assert.ok(book.days[0].trades[0].sides.Alpha);
assert.equal(book.days[1].title, "Black Tuesday");
assert.equal(book.days[1].n, 2);

console.log(JSON.stringify({
  ok: true,
  peak: book.peak,
  top: book.days.map((d) => ({ title: d.title, n: d.n })),
}, null, 2));
