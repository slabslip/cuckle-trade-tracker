#!/usr/bin/env node
/**
 * Black day book for League Data.
 *
 *   node build-black-day.mjs [league_id]
 *
 * trades.json + trade_tape.json → ui/black-day.json
 */
import {
  CUCKLE_LEAGUE_ID,
  LEAGUE_ID,
  readJson,
  setLeagueId,
  writeUi,
} from "./lib.mjs";
import { buildBlackDayBook } from "./lib/black-day.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID || CUCKLE_LEAGUE_ID);

const trades = readJson("trades.json", []) || [];
const tape = readJson("trade_tape.json", []) || [];

let asOf = "";
for (const t of trades) {
  if (t && t.date && String(t.date) > asOf) asOf = String(t.date);
}
if (!asOf) asOf = new Date().toISOString().slice(0, 10);

const book = buildBlackDayBook({
  leagueId: LEAGUE_ID,
  asOf,
  trades,
  tape,
});

writeUi("black-day.json", book);

console.log(JSON.stringify({
  ok: true,
  v: book.v,
  n: book.n,
  n_days: book.n_days,
  peak: book.peak,
  top: (book.days || []).slice(0, 5).map((d) => ({
    rank: d.rank,
    title: d.title,
    date: d.date,
    n: d.n,
  })),
}, null, 2));
