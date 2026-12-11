#!/usr/bin/env node
/**
 * Season records book for League Data.
 *
 *   node build-season-records.mjs [league_id]
 *
 * sleeper_season_standings.json → ui/season-records.json
 */
import {
  CUCKLE_LEAGUE_ID,
  LEAGUE_ID,
  readJson,
  readUi,
  setLeagueId,
  writeUi,
} from "./lib.mjs";
import { buildSeasonRecordsBook } from "./lib/season-records.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID || CUCKLE_LEAGUE_ID);

const standings = readJson("sleeper_season_standings.json", []) || [];
const members = readJson("members.json", []) || readUi("members.json", []) || [];
const nameByUser = Object.create(null);
for (const m of members) {
  if (m && m.user_id && m.name) nameByUser[String(m.user_id)] = String(m.name);
}

let asOf = "";
for (const pack of standings) {
  if (!pack || pack.status !== "complete") continue;
  const s = String(pack.season || "");
  if (s > asOf) asOf = s;
}
if (!asOf) asOf = new Date().toISOString().slice(0, 10);

const book = buildSeasonRecordsBook({
  leagueId: LEAGUE_ID,
  asOf,
  standings,
  nameByUser,
});

writeUi("season-records.json", book);

console.log(JSON.stringify({
  ok: true,
  v: book.v,
  n: book.n,
  n_seasons: book.n_seasons,
  top: (book.seats || []).slice(0, 5).map((s) => ({
    rank: s.rank,
    name: s.name,
    best: s.best,
    worst: s.worst,
    metric: s.metric,
  })),
}, null, 2));
