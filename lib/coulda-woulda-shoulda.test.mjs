#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  COULDA_WINDOW,
  buildCouldaWouldaShouldaBook,
} from "./coulda-woulda-shoulda.mjs";

assert.equal(COULDA_WINDOW, 2);

const book = buildCouldaWouldaShouldaBook({
  leagueId: "test",
  asOf: "2026-01-01",
  members: [
    { user_id: "u1", name: "Alpha" },
    { user_id: "u2", name: "Bravo" },
    { user_id: "u3", name: "Charlie" },
    { user_id: "u4", name: "Delta" },
    { user_id: "u5", name: "Echo" },
  ],
  draftPicks: [
    { season: "2024", pick_no: 1, round: 1, player_id: "a", label: "Aaa", drafted_by_user_id: "u1" },
    { season: "2024", pick_no: 2, round: 1, player_id: "b", label: "Bbb", drafted_by_user_id: "u2" },
    { season: "2024", pick_no: 3, round: 1, player_id: "c", label: "Ccc", drafted_by_user_id: "u3" },
    { season: "2024", pick_no: 4, round: 1, player_id: "d", label: "Ddd", drafted_by_user_id: "u4" },
    { season: "2024", pick_no: 5, round: 1, player_id: "e", label: "Eee", drafted_by_user_id: "u5" },
    { season: "2025", pick_no: 1, round: 1, player_id: "c", label: "Ccc", drafted_by_user_id: "u1" },
    { season: "2025", pick_no: 2, round: 1, player_id: "x", label: "Xxx", drafted_by_user_id: "u2" },
  ],
});

assert.equal(book.v, 1);
assert.equal(book.window, 2);
const ccc = book.players.find((p) => p.player_id === "c");
assert.ok(ccc);
assert.equal(ccc.n_drafts, 2);
assert.equal(ccc.seasons[0].season, "2025");
assert.equal(ccc.seasons[0].ahead.length, 0); // pick 1
assert.equal(ccc.seasons[0].behind[0].name, "Xxx");

const s2024 = ccc.seasons.find((s) => s.season === "2024");
assert.equal(s2024.pick_no, 3);
assert.deepEqual(s2024.ahead.map((n) => n.name), ["Aaa", "Bbb"]);
assert.deepEqual(s2024.behind.map((n) => n.name), ["Ddd", "Eee"]);
assert.equal(s2024.ahead[0].pick_no, 1);
assert.equal(s2024.ahead[1].pick_no, 2);
assert.equal(s2024.behind[0].pick_no, 4);
assert.equal(s2024.behind[1].pick_no, 5);

const aaa = book.players.find((p) => p.player_id === "a");
assert.equal(aaa.seasons[0].ahead.length, 0);
assert.equal(aaa.seasons[0].behind.length, 2);

console.log("coulda-woulda-shoulda.test.mjs ok", {
  players: book.n_players,
  ccc_ahead: s2024.ahead.map((n) => n.name),
  ccc_behind: s2024.behind.map((n) => n.name),
});
