#!/usr/bin/env node
/**
 * Roster changes book for League Data.
 *
 *   node build-roster-changes.mjs [league_id]
 *
 * Week 1 starters vs current starters + same-week Sleeper projections
 * → ui/roster-changes.json
 */
import {
  CUCKLE_LEAGUE_ID,
  LEAGUE_ID,
  loadNflPlayers,
  nflNameHints,
  readJson,
  readUi,
  setLeagueId,
  sleeperGet,
  writeUi,
} from "./lib.mjs";
import { buildRosterChangesBook } from "./lib/roster-changes.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID || CUCKLE_LEAGUE_ID);

async function matchups(leagueId, week) {
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      const rows = await sleeperGet(`/league/${leagueId}/matchups/${week}`);
      return Array.isArray(rows) ? rows : [];
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw lastErr || new Error(`matchups/${week} failed`);
}

function hasPlayers(rows) {
  return (rows || []).some((m) => m && Array.isArray(m.players) && m.players.length);
}

function ptsKeyFromLeague(live) {
  const rec = live && live.scoring_settings && Number(live.scoring_settings.rec);
  if (rec === 1) return "pts_ppr";
  if (rec === 0.5) return "pts_half_ppr";
  return "pts_std";
}

async function fetchWeekProjections(season, week, ptsKey) {
  const positions = ["QB", "RB", "WR", "TE", "K", "DEF"];
  const qs = positions.map((p) => "position[]=" + p).join("&");
  const url = "https://api.sleeper.app/projections/nfl/" + season + "/" + week
    + "?season_type=regular&" + qs;
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url);
      const projs = res.ok ? await res.json() : [];
      const projBy = Object.create(null);
      for (const p of projs || []) {
        if (!p || p.player_id == null) continue;
        const st = p.stats || {};
        projBy[String(p.player_id)] = Number(
          st[ptsKey] || st.pts_ppr || st.pts_half_ppr || st.pts_std || 0
        );
      }
      return projBy;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw lastErr || new Error(`projections/${week} failed`);
}

const pf = readUi("projected-finish.json", null) || {};
const leagues = readJson("leagues.json", []) || [];
const live = leagues.find((L) => String(L.league_id) === String(LEAGUE_ID)) || null;

const season = pf.season
  || (live && live.season)
  || new Date().getUTCFullYear();

let endWeek = Number(pf.official_week);
if (!Number.isFinite(endWeek) || endWeek < 1) {
  endWeek = Number(pf.week);
}
if (!Number.isFinite(endWeek) || endWeek < 1) {
  const settings = (live && live.settings) || {};
  endWeek = Number(settings.last_scored_leg) || Number(settings.leg) || 1;
}
endWeek = Math.max(1, Math.floor(endWeek));

// Prefer the next remaining week for "current" projections; else end week.
let projWeek = null;
if (Array.isArray(pf.remaining_weeks) && pf.remaining_weeks.length) {
  projWeek = Number(pf.remaining_weeks[0]);
}
if (!Number.isFinite(projWeek) || projWeek < 1) {
  projWeek = Number(pf.week) || endWeek;
}
projWeek = Math.max(1, Math.floor(projWeek));

const members = readJson("members.json", []) || readUi("members.json", []) || [];
const seats = readJson("seats.json", []) || [];
const rostersNow = readJson("rosters_now.json", []) || [];

const nameHints = [];
const calc = readUi("calculator.json", null) || {};
if (Array.isArray(calc.players)) {
  for (const p of calc.players) {
    if (p && p.sleeper_id != null && p.name) {
      nameHints.push({ sleeper_id: String(p.sleeper_id), name: String(p.name) });
    }
  }
}
const pipeline = readUi("pipeline.json", null);
if (pipeline && Array.isArray(pipeline.players)) {
  for (const p of pipeline.players) {
    if (p && p.player_id != null && p.name) {
      nameHints.push({ sleeper_id: String(p.player_id), name: String(p.name) });
    }
  }
}

const nflPlayers = await loadNflPlayers();
nameHints.push(...nflNameHints(nflPlayers));

const w1 = await matchups(LEAGUE_ID, 1);
if (!hasPlayers(w1)) {
  console.error("Week 1 matchups missing players");
  process.exit(1);
}

let nowRows = [];
let endSource = "matchups";
let usedEndWeek = endWeek;
if (endWeek <= 1) {
  nowRows = w1;
  usedEndWeek = 1;
} else {
  for (let w = endWeek; w >= 1; w--) {
    const rows = w === 1 ? w1 : await matchups(LEAGUE_ID, w);
    if (hasPlayers(rows)) {
      nowRows = rows;
      usedEndWeek = w;
      break;
    }
  }
  if (!hasPlayers(nowRows)) {
    nowRows = [];
    endSource = "rosters_now";
  }
}

const ptsKey = ptsKeyFromLeague(live);
let projBy = Object.create(null);
try {
  projBy = await fetchWeekProjections(season, projWeek, ptsKey);
} catch (err) {
  console.warn("projection fetch failed:", err && err.message ? err.message : err);
  projBy = Object.create(null);
}

const asOf = pf.as_of || new Date().toISOString().slice(0, 10);

const book = buildRosterChangesBook({
  leagueId: LEAGUE_ID,
  asOf,
  season,
  startWeek: 1,
  endWeek: usedEndWeek,
  endSource,
  projWeek,
  projBy,
  w1Matchups: w1,
  nowMatchups: endSource === "matchups" ? nowRows : [],
  rostersNow,
  members,
  seats,
  nflPlayers,
  nameHints,
});

writeUi("roster-changes.json", book);

console.log(JSON.stringify({
  ok: true,
  v: book.v,
  season: book.season,
  start_week: book.start_week,
  end_week: book.end_week,
  proj_week: book.proj_week,
  end_source: book.end_source,
  n: book.n,
  top3: (book.seats || []).slice(0, 3).map((s) => ({
    rank: s.rank,
    name: s.name,
    w1_proj: s.w1_proj,
    now_proj: s.now_proj,
    proj_delta: s.proj_delta,
    churn: s.churn,
  })),
}, null, 2));
