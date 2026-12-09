import {
  buildRosterChangesBook,
  diffRosterSets,
  ROSTER_CHANGES_BOOK_V,
} from "./roster-changes.mjs";

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assert");
}

{
  const d = diffRosterSets(["1", "2", "3"], ["2", "3", "4"], {
    "1": { first_name: "A", last_name: "Gone", position: "RB" },
    "2": { first_name: "B", last_name: "Keep", position: "WR" },
    "3": { first_name: "C", last_name: "Stay", position: "QB" },
    "4": { first_name: "D", last_name: "New", position: "TE" },
  });
  assert(d.kept_n === 2 && d.gone_n === 1 && d.added_n === 1 && d.churn === 2, "diff counts");
  assert(d.gone[0].name === "A Gone", "gone name");
  assert(d.added[0].name === "D New", "added name");
}

{
  const book = buildRosterChangesBook({
    leagueId: "1",
    season: "2026",
    startWeek: 1,
    endWeek: 13,
    w1Matchups: [
      { roster_id: 1, players: ["10", "11", "12"] },
      { roster_id: 2, players: ["20", "21"] },
    ],
    nowMatchups: [
      { roster_id: 1, players: ["11", "12", "13"] },
      { roster_id: 2, players: ["20", "21"] },
    ],
    members: [
      { user_id: "u1", name: "Alpha" },
      { user_id: "u2", name: "Beta" },
    ],
    seats: [
      { season: "2026", roster_id: 1, owner_id: "u1" },
      { season: "2026", roster_id: 2, owner_id: "u2" },
    ],
    nflPlayers: {
      "10": { first_name: "Out", last_name: "One", position: "RB" },
      "11": { first_name: "Keep", last_name: "Two", position: "WR" },
      "12": { first_name: "Keep", last_name: "Three", position: "QB" },
      "13": { first_name: "In", last_name: "Four", position: "TE" },
      "20": { first_name: "Same", last_name: "A", position: "RB" },
      "21": { first_name: "Same", last_name: "B", position: "WR" },
    },
  });
  assert(book.v === ROSTER_CHANGES_BOOK_V, "v");
  assert(book.n === 2, "n");
  assert(book.seats[0].name === "Alpha", "most churn first");
  assert(book.seats[0].churn === 2, "alpha churn");
  assert(book.seats[1].churn === 0, "beta stable");
}

console.log("ok: roster-changes lib");
