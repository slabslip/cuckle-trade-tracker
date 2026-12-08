#!/usr/bin/env node
/**
 * Coulda woulda shoulda book for League Data.
 *
 *   node build-coulda-woulda-shoulda.mjs [league_id]
 */
import {
  LEAGUE_ID,
  loadNflPlayers,
  nflNameHints,
  readJson,
  readUi,
  setLeagueId,
  writeUi,
} from "./lib.mjs";
import { buildCouldaWouldaShouldaBook } from "./lib/coulda-woulda-shoulda.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID);

const members = readJson("members.json", []) || readUi("members.json", []) || [];
const draftPicks = readJson("draft_picks.json", []) || [];
const calc = readUi("calculator.json", null) || {};
const nameHints = Array.isArray(calc.players) ? calc.players.slice() : [];
for (const d of draftPicks) {
  if (d && d.player_id != null && d.label) {
    nameHints.push({ sleeper_id: String(d.player_id), name: String(d.label) });
  }
}
const nflPlayers = await loadNflPlayers();
nameHints.push(...nflNameHints(nflPlayers));

const asOf = (() => {
  let d = "";
  for (const p of draftPicks) {
    if (p && p.as_of && String(p.as_of) > d) d = String(p.as_of);
  }
  return d || new Date().toISOString().slice(0, 10);
})();

const book = buildCouldaWouldaShouldaBook({
  leagueId: LEAGUE_ID,
  asOf,
  members,
  draftPicks,
  nameHints,
});

writeUi("coulda-woulda-shoulda.json", book);
console.log(
  "coulda-woulda-shoulda",
  book.n_players + " players",
  "window ±" + book.window,
  "→",
  (book.players[0] && book.players[0].name) || "—",
);
