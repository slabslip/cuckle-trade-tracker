#!/usr/bin/env node
/**
 * TD highs book for League Data.
 *
 *   node build-td-highs.mjs [league_id]
 *
 * Sleeper matchups + weekly NFL stats across every season → ui/td-highs.json.
 * Counts touchdowns by started players only (see lib/td-highs.mjs).
 */
import { existsSync, readFileSync } from "node:fs";
import {
  isSleeperLeagueId,
  leagueRawDir,
  loadNflPlayers,
  setLeagueId,
  sleeperGet,
  writeUi,
  LEAGUE_ID,
} from "./lib.mjs";
import { buildTdHighsBook, tdsForStarters } from "./lib/td-highs.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID);

function loadRaw(name, fallback) {
  const p = `${leagueRawDir()}/${name}`;
  if (!existsSync(p)) return fallback;
  return JSON.parse(readFileSync(p, "utf8"));
}

async function retry(label, fn) {
  let lastErr = null;
  for (let i = 0; i < 4; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr || new Error(label);
}

const leagues = loadRaw("leagues.json", []) || [];
const seatsRaw = loadRaw("seats.json", []) || [];
const members = loadRaw("members.json", []) || [];
const standings = loadRaw("sleeper_season_standings.json", []) || [];
const weekly = loadRaw("weekly_scores.json", null);

const nameByUser = new Map();
for (const block of standings) {
  for (const row of block.rows || []) {
    if (row && row.user_id && row.name) nameByUser.set(String(row.user_id), String(row.name));
  }
}
{
  const uiPath = `${leagueRawDir()}/../ui/members.json`;
  if (existsSync(uiPath)) {
    try {
      for (const m of JSON.parse(readFileSync(uiPath, "utf8")) || []) {
        if (m && m.user_id && m.name) nameByUser.set(String(m.user_id), String(m.name));
      }
    } catch (_) { /* keep */ }
  }
}
for (const m of members) {
  if (!m || !m.user_id) continue;
  const uid = String(m.user_id);
  if (nameByUser.has(uid)) continue;
  const nm = m.name || m.canonical_name || m.display_name;
  if (nm) nameByUser.set(uid, String(nm));
}

const playoffStartBySeason = new Map();
for (const block of (weekly && weekly.seasons) || []) {
  if (block && block.season != null && block.playoff_week_start != null) {
    playoffStartBySeason.set(String(block.season), Number(block.playoff_week_start) || 14);
  }
}

const state = await sleeperGet("/state/nfl");
const liveSeason = state && String(state.season);
const liveWeek = Number(state && state.week);
const players = await loadNflPlayers();

const rows = [];
let weeksFetched = 0;

for (const lg of leagues) {
  const leagueId = String(lg.league_id);
  if (lg.provider === "espn" || !isSleeperLeagueId(leagueId)) continue;
  const season = String(lg.season);
  let last = 18;
  if (liveSeason && season === liveSeason && Number.isFinite(liveWeek)) {
    last = Math.max(0, liveWeek);
  }
  const rosterToUser = new Map();
  for (const s of seatsRaw) {
    if (!s || String(s.league_id) !== leagueId) continue;
    const uid = String(s.owner_id || "");
    if (uid) rosterToUser.set(String(s.roster_id), uid);
  }
  const playoffStart = playoffStartBySeason.get(season) || 14;
  for (let week = 1; week <= last; week++) {
    const matchups = await retry(`matchups ${leagueId} w${week}`,
      () => sleeperGet(`/league/${leagueId}/matchups/${week}`));
    if (!Array.isArray(matchups) || !matchups.some((m) => (Number(m.points) || 0) > 0)) continue;
    const stats = await retry(`stats ${season} w${week}`,
      () => sleeperGet(`/stats/nfl/regular/${season}/${week}`));
    weeksFetched += 1;
    if (!stats) continue;
    const live = !!liveSeason && season === liveSeason && week === liveWeek;
    for (const m of matchups) {
      const uid = rosterToUser.get(String(m.roster_id)) || null;
      const t = tdsForStarters(m.starters, stats, players);
      rows.push({
        season,
        week,
        phase: week >= playoffStart ? "playoff" : "regular",
        roster_id: m.roster_id,
        user_id: uid,
        name: (uid && nameByUser.get(uid)) || `Roster ${m.roster_id}`,
        points: Number(m.points) || 0,
        live,
        ...t,
      });
    }
  }
}

const book = buildTdHighsBook({
  rows,
  leagueId: LEAGUE_ID,
  asOf: new Date().toISOString().slice(0, 10),
});

writeUi("td-highs.json", book);

console.log(JSON.stringify({
  ok: true,
  v: book.v,
  n_team_weeks: book.n_team_weeks,
  weeks_fetched: weeksFetched,
  top: book.games.slice(0, 5).map((g) => ({
    rank: g.rank, name: g.name, season: g.season, week: g.week, td: g.td,
  })),
}, null, 2));
