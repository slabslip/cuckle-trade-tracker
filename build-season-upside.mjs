#!/usr/bin/env node
/**
 * Season Upside / Baseline / Downside book for League Data.
 *
 *   node build-season-upside.mjs [league_id]
 *
 * Fetches scored-week matchups, computes optimal (starters+bench) vs started
 * high / avg / low per seat → ui/season-upside.json
 */
import { existsSync, readFileSync } from "node:fs";
import {
  CUCKLE_LEAGUE_ID,
  DATA,
  LEAGUE_ID,
  readJson,
  readUi,
  setLeagueId,
  sleeperGet,
  writeUi,
} from "./lib.mjs";
import { buildSeasonUpsideBook } from "./lib/season-upside.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID || CUCKLE_LEAGUE_ID);

function loadPlayers() {
  const path = `${DATA}/players.nfl.json`;
  if (!existsSync(path)) {
    throw new Error("missing data/players.nfl.json — run node ensure-players.mjs first");
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

function nameMap() {
  const aliases = readJson("aliases.overrides.json", {}) || {};
  const members = readUi("members.json", []) || [];
  const map = { ...aliases };
  for (const m of members) {
    if (m && m.user_id && m.name) map[String(m.user_id)] = m.name;
  }
  return map;
}

async function matchupsFor(leagueId, week) {
  let lastErr = null;
  for (let i = 0; i < 4; i++) {
    try {
      const rows = await sleeperGet(`/league/${leagueId}/matchups/${week}`);
      return Array.isArray(rows) ? rows : [];
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 350 * (i + 1)));
    }
  }
  throw lastErr || new Error(`matchups ${leagueId} w${week}`);
}

function matchupsHavePoints(matchups) {
  return (matchups || []).some((m) => Number(m && m.points) > 0);
}

async function main() {
  const leagueId = LEAGUE_ID;
  const live = await sleeperGet(`/league/${leagueId}`);
  if (!live) throw new Error(`league ${leagueId} missing`);
  const season = Number(live.season) || live.season;
  const lastOfficial = Number(live.settings?.last_scored_leg) || 0;
  const rosterPositions = live.roster_positions || [];
  const asOf = new Date().toISOString().slice(0, 10);

  if (!lastOfficial) {
    writeUi("season-upside.json", {
      v: 1,
      as_of: asOf,
      league_id: String(leagueId),
      season,
      week: 0,
      n_weeks: 0,
      n: 0,
      seats: [],
      note: "No scored weeks yet.",
    });
    console.log("season-upside: no scored weeks");
    return;
  }

  const state = await sleeperGet("/state/nfl");
  const nflWeek = Number(state && state.week) || 0;
  let bankWeek = Math.max(lastOfficial, nflWeek > 0 ? nflWeek : lastOfficial);
  let liveRows = null;
  if (bankWeek > lastOfficial) {
    liveRows = await matchupsFor(leagueId, bankWeek);
    if (!matchupsHavePoints(liveRows)) {
      bankWeek = lastOfficial;
      liveRows = null;
    }
  }

  const [rosters, users, players] = await Promise.all([
    sleeperGet(`/league/${leagueId}/rosters`),
    sleeperGet(`/league/${leagueId}/users`),
    Promise.resolve(loadPlayers()),
  ]);

  const nameByUser = nameMap();
  for (const u of users || []) {
    const id = String(u.user_id);
    if (!nameByUser[id]) {
      nameByUser[id] = (u.metadata && u.metadata.team_name) || u.display_name || id;
    }
  }
  const ownerByRoster = {};
  for (const r of rosters || []) {
    const rid = Number(r.roster_id);
    if (!Number.isFinite(rid)) continue;
    if (r.owner_id != null) ownerByRoster[rid] = String(r.owner_id);
  }

  const weeks = [];
  for (let w = 1; w <= bankWeek; w++) {
    const rows = (liveRows && w === bankWeek)
      ? liveRows
      : await matchupsFor(leagueId, w);
    if (!matchupsHavePoints(rows)) continue;
    // Need players_points to compute possible; skip bare totals.
    const withPts = (rows || []).some(
      (m) => m && m.players_points && Object.keys(m.players_points).length
    );
    if (!withPts) continue;
    weeks.push({ week: w, rows, live: w > lastOfficial });
  }

  const book = buildSeasonUpsideBook({
    weeks,
    rosterPositions,
    players,
    ownerByRoster,
    nameByUser,
    season,
    week: bankWeek,
    leagueId,
    asOf,
  });

  writeUi("season-upside.json", book);

  console.log(JSON.stringify({
    ok: true,
    v: book.v,
    season: book.season,
    week: book.week,
    n_weeks: book.n_weeks,
    n: book.n,
    top3: (book.seats || []).slice(0, 3).map((s) => ({
      rank: s.rank,
      name: s.name,
      possible: s.possible,
      started: s.started,
    })),
  }, null, 2));
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
