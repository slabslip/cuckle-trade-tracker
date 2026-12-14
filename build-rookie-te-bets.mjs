#!/usr/bin/env node
/**
 * Rookie TE touchdown board for Home.
 *
 *   node build-rookie-te-bets.mjs [league_id]
 *
 * Sleeper weekly NFL stats + schedule → ui/rookie-te-bets.json: each rookie TE
 * with the American price to look for before betting anytime / first TD.
 * Refreshed weekly by .github/workflows/rookie-te-weekly.yml.
 */
import { loadNflPlayers, setLeagueId, sleeperGet, writeUi, LEAGUE_ID } from "./lib.mjs";
import { buildRookieTeBets } from "./lib/rookie-te-bets.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID);

const state = await sleeperGet("/state/nfl");
const season = String(process.env.ROOKIE_TE_SEASON || (state && state.season) || new Date().getUTCFullYear());
const players = await loadNflPlayers();

const res = await fetch(`https://api.sleeper.app/schedule/nfl/regular/${season}`);
const schedule = res.ok ? await res.json() : [];
if (!Array.isArray(schedule)) throw new Error("schedule did not return an array");

const doneKey = new Set();
for (const g of schedule) {
  if (g.status !== "complete") continue;
  doneKey.add(`${g.week}:${g.home}`);
  doneKey.add(`${g.week}:${g.away}`);
}
const weeks = [...new Set(schedule.filter((g) => g.status === "complete").map((g) => g.week))]
  .sort((a, b) => a - b);

const rows = [];
for (const week of weeks) {
  const stats = (await sleeperGet(`/stats/nfl/regular/${season}/${week}`)) || {};
  for (const [pid, s] of Object.entries(stats)) {
    const p = players[pid];
    if (!p || p.position !== "TE" || !p.team) continue;
    if (!doneKey.has(`${week}:${p.team}`)) continue;
    const snaps = Number(s.off_snp) || 0;
    const team = Number(s.tm_off_snp) || 0;
    if (snaps <= 0 || team <= 0) continue;
    rows.push({
      pid,
      name: p.full_name || `${p.first_name || ""} ${p.last_name || ""}`.trim(),
      team: p.team,
      rookie: p.years_exp === 0,
      week,
      share: snaps / team,
      tgt: Number(s.rec_tgt) || 0,
      rz: Number(s.rec_rz_tgt) || 0,
      td: Number(s.rec_td) || 0,
      any: Number(s.anytime_tds) > 0 ? 1 : 0,
      first: Number(s.first_td) > 0 ? 1 : 0,
    });
  }
}

const book = buildRookieTeBets({
  rows,
  schedule,
  season,
  asOf: new Date().toISOString().slice(0, 10),
});

writeUi("rookie-te-bets.json", book);
console.log(JSON.stringify({
  ok: true,
  league: LEAGUE_ID,
  season,
  weeks: weeks.length,
  tes: book.tes.length,
  priced: book.tes.filter((t) => t.min_any != null).length,
  next_week: book.next_week,
}));
