#!/usr/bin/env node
/**
 * In-season projected finish book for Cuckle (and any live Sleeper league).
 * Writes data/ui/projected-finish.json — feeds Draft picks Early/Mid/Late +
 * the Projected finish League Data door.
 *
 * Remaining-week MC means blend in each roster's best projected lineup
 * (OUT/IR sit, bench fills) so future odds reflect swaps managers will make.
 *
 *   node build-projected-finish.mjs [league_id]
 */
import { attachPlayoffPaths } from "./lib/playoff-paths.mjs";
import { attachPlayoffScenarios } from "./lib/playoff-scenarios.mjs";
import { existsSync, readFileSync } from "node:fs";
import {
  DATA,
  LEAGUE_ID,
  readJson,
  readUi,
  setLeagueId,
  sleeperGet,
  writeUi,
} from "./lib.mjs";
import {
  projectFinishBook,
  scoreFormLeague,
  scoreHeatLeague,
  scoreTrendLeague,
  summarizeFormByRoster,
  summarizeHeatByRoster,
  summarizeScoringTrend,
} from "./lib/projected-finish.mjs";
import {
  DEFAULT_MC_SIMS,
  attachMonteCarloToBook,
  playoffLocksFromBracket,
} from "./lib/projected-finish-mc.mjs";
import {
  applyInFlightWeekResults,
  buildLivePairStates,
  buildSlatePairProjections,
} from "./lib/live-matchup-progress.mjs";
import { optimalProjectedLineup } from "./lib/best-ball-lineup.mjs";
import { gameStateByTeam, lineupSlots } from "./lib/lineup-availability.mjs";
import { resolveTrumanFourOfSix } from "./lib/finish-scenario.mjs";

setLeagueId(process.argv[2] || process.env.LEAGUE_ID);

function nameMap() {
  const aliases = readJson("aliases.overrides.json", {}) || {};
  const members = readUi("members.json", []) || [];
  const map = { ...aliases };
  for (const m of members) {
    if (m && m.user_id && m.name) map[String(m.user_id)] = m.name;
  }
  return map;
}

function arcByUser() {
  const book = readUi("season-arcs.json", null);
  const map = Object.create(null);
  for (const s of (book && book.seats) || []) {
    if (!s || s.user_id == null) continue;
    map[String(s.user_id)] = {
      avg_climb: Number(s.avg_climb) || 0,
      slow_burn_rate: Number(s.slow_burn_rate) || 0,
      fast_fade_rate: Number(s.fast_fade_rate) || 0,
      n: Number(s.n) || 0,
    };
  }
  return map;
}

async function remainingPairs(leagueId, lastScored, playoffStart) {
  const pairs = [];
  const weeks = [];
  const start = (Number(lastScored) || 0) + 1;
  const end = (Number(playoffStart) || 15) - 1;
  for (let w = start; w <= end; w++) {
    const rows = (await sleeperGet(`/league/${leagueId}/matchups/${w}`)) || [];
    const by = new Map();
    for (const row of rows) {
      if (row.matchup_id == null) continue;
      if (!by.has(row.matchup_id)) by.set(row.matchup_id, []);
      by.get(row.matchup_id).push(Number(row.roster_id));
    }
    let weekPairs = 0;
    for (const group of by.values()) {
      if (group.length < 2) continue;
      pairs.push([group[0], group[1], w]);
      weekPairs += 1;
    }
    if (weekPairs) weeks.push(w);
  }
  return { pairs, weeks };
}

function ptsKeyFromLeague(live) {
  const rec = live && live.scoring_settings && Number(live.scoring_settings.rec);
  if (rec === 1) return "pts_ppr";
  if (rec === 0.5) return "pts_half_ppr";
  return "pts_std";
}

const projCache = new Map();

/** One Sleeper projection pull per week per run so live, slate, and form agree. */
async function fetchWeekProjections(season, week, ptsKey) {
  const cacheKey = `${season}|${week}|${ptsKey}`;
  if (projCache.has(cacheKey)) return projCache.get(cacheKey);
  const positions = ["QB", "RB", "WR", "TE", "K", "DEF"];
  const qs = positions.map((p) => "position[]=" + p).join("&");
  const url = "https://api.sleeper.app/projections/nfl/" + season + "/" + week
    + "?season_type=regular&" + qs;
  const projs = await fetch(url).then((r) => (r.ok ? r.json() : []));
  const projBy = Object.create(null);
  for (const p of projs || []) {
    const st = p.stats || {};
    const own = Number(st[ptsKey]);
    projBy[p.player_id] = Number.isFinite(own) && st[ptsKey] != null
      ? own
      : Number(st.pts_ppr || st.pts_half_ppr || st.pts_std || 0);
  }
  projCache.set(cacheKey, projBy);
  return projBy;
}

async function loadNflSchedule(season) {
  try {
    const url = `https://api.sleeper.app/schedule/nfl/regular/${season}`;
    const rows = await fetch(url).then((r) => (r.ok ? r.json() : []));
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function loadPlayers() {
  const path = `${DATA}/players.nfl.json`;
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8"));
}

function posByIdFromPlayers(players) {
  const by = Object.create(null);
  for (const [id, row] of Object.entries(players || {})) {
    if (!row || typeof row !== "object") continue;
    const pos = row.position || row.fantasy_positions?.[0] || row.pos;
    if (pos) by[String(id)] = String(pos).toUpperCase();
  }
  return by;
}

/**
 * Average best-projected-lineup points across remaining RS weeks per roster.
 * OUT/IR/PUP are dropped so bench replacements fill the slots.
 */
async function futureOptProjMuByRoster(opts) {
  const {
    season, weeks, ptsKey, rosters, rosterPositions, players,
  } = opts;
  const out = Object.create(null);
  if (!weeks || !weeks.length) return out;
  const posById = posByIdFromPlayers(players);
  const sums = Object.create(null);
  const counts = Object.create(null);
  for (const w of weeks) {
    let projBy = {};
    try {
      projBy = await fetchWeekProjections(season, w, ptsKey);
    } catch {
      continue;
    }
    for (const r of rosters || []) {
      const rid = Number(r.roster_id);
      if (!Number.isFinite(rid)) continue;
      const ids = (r.players || []).map(String).filter((id) => id && id !== "0");
      if (!ids.length) continue;
      const pts = optimalProjectedLineup(
        ids,
        projBy,
        posById,
        rosterPositions,
        players,
      ).points;
      if (!(pts > 0)) continue;
      sums[rid] = (sums[rid] || 0) + pts;
      counts[rid] = (counts[rid] || 0) + 1;
    }
  }
  for (const rid of Object.keys(sums)) {
    out[Number(rid)] = Math.round((sums[rid] / counts[rid]) * 100) / 100;
  }
  return out;
}

/**
 * Starter actual vs Sleeper weekly projection for each scored week.
 * Feeds form into remaining P(win) so persistent over/under-performers move.
 */
async function scoredFormByRoster(leagueId, season, lastScored, ptsKey) {
  const end = Number(lastScored) || 0;
  if (end < 1) return {};
  const weekDeltas = Object.create(null);
  for (let w = 1; w <= end; w++) {
    const [rows, projBy] = await Promise.all([
      sleeperGet(`/league/${leagueId}/matchups/${w}`),
      fetchWeekProjections(season, w, ptsKey),
    ]);
    for (const row of rows || []) {
      const rid = Number(row.roster_id);
      if (!Number.isFinite(rid)) continue;
      const actual = Number(row.points);
      if (!Number.isFinite(actual) || actual <= 0) continue;
      const starters = row.starters || [];
      let proj = 0;
      for (const id of starters) proj += Number(projBy[id]) || 0;
      if (proj < 30) continue;
      const key = String(rid);
      if (!weekDeltas[key]) weekDeltas[key] = [];
      weekDeltas[key].push({
        week: w,
        actual: Math.round(actual * 10) / 10,
        proj: Math.round(proj * 10) / 10,
        delta: Math.round((actual - proj) * 10) / 10,
      });
    }
  }
  return scoreFormLeague(summarizeFormByRoster(weekDeltas));
}

/**
 * Live league-relative scoring trend from the weekly tape (early weeks soft).
 * roster_id keyed for projectFinishBook.
 */
function scoringTrendByRoster(season, lastScored, ownerByRoster) {
  const tape = readJson("weekly_scores.json", null);
  const scores = (tape && tape.scores) || [];
  const end = Number(lastScored) || 0;
  const byRid = Object.create(null);
  for (const row of scores) {
    if (!row || String(row.season) !== String(season)) continue;
    if (row.phase && row.phase !== "regular") continue;
    const w = Number(row.week) || 0;
    if (w < 1 || (end > 0 && w > end)) continue;
    const pts = Number(row.points);
    if (!Number.isFinite(pts) || pts <= 0) continue;
    let rid = Number(row.roster_id);
    if (!Number.isFinite(rid) && row.user_id != null) {
      // Fallback: map user_id → roster_id from live owners.
      for (const [r, uid] of Object.entries(ownerByRoster || {})) {
        if (String(uid) === String(row.user_id)) { rid = Number(r); break; }
      }
    }
    if (!Number.isFinite(rid)) continue;
    const key = String(rid);
    if (!byRid[key]) byRid[key] = [];
    byRid[key].push({ week: w, points: pts });
  }
  return scoreTrendLeague(summarizeScoringTrend(byRid));
}

function fptsOf(settings) {
  const s = settings || {};
  return {
    pf: (s.fpts || 0) + (s.fpts_decimal || 0) / 100,
    pa: (s.fpts_against || 0) + (s.fpts_against_decimal || 0) / 100,
  };
}

function matchupsHavePoints(matchups) {
  return (matchups || []).some((m) => Number(m && m.points) !== 0
    && Number.isFinite(Number(m && m.points)));
}

async function loadWeekStatsByPid(season, week) {
  const url = `https://api.sleeper.app/stats/nfl/${season}/${week}?season_type=regular`;
  const rows = await fetch(url).then((r) => (r.ok ? r.json() : []));
  const by = Object.create(null);
  for (const row of rows || []) {
    if (row && row.player_id != null) by[String(row.player_id)] = row;
  }
  return by;
}

async function loadWeekProjByPid(season, week, ptsKey) {
  return fetchWeekProjections(season, week, ptsKey);
}

function pairKey(week, a, b) {
  const lo = Math.min(Number(a), Number(b));
  const hi = Math.max(Number(a), Number(b));
  return `${Number(week) || ""}|${lo}|${hi}`;
}

async function main() {
  const leagueId = LEAGUE_ID;
  const live = (await sleeperGet(`/league/${leagueId}`)) || null;
  if (!live) throw new Error(`league ${leagueId} missing`);
  const today = new Date().toISOString().slice(0, 10);
  if (live.status === "complete") {
    writeUi("projected-finish.json", {
      v: 1,
      as_of: today,
      league_id: String(leagueId),
      season: Number(live.season) || null,
      week: null,
      status: "complete",
      seats: [],
      note: "Season complete — use Manager avg finish / year boards.",
    });
    console.log("projected-finish: season complete, empty book");
    return;
  }

  const settings = live.settings || {};
  const lastOfficial = Number(settings.last_scored_leg) || Number(settings.leg) || 0;
  const playoffStart = Number(settings.playoff_week_start) || 15;
  const teams = Number(live.total_rosters) || Number(settings.num_teams) || 10;
  const season = Number(live.season) || live.season;

  // In-flight NFL week: lock finished games, keep live games in the MC with
  // current points + yet-to-play projection residual (do not pretend the whole
  // slate is final just because some matchups have points).
  const state = await sleeperGet("/state/nfl");
  const nflWeek = Number(state && state.week) || 0;
  let bankWeek = lastOfficial;
  let liveMatchups = null;
  let livePairStates = [];
  let livePairsForMc = [];
  // Sleeper's scored leg can lag the NFL week (e.g. Tuesday after MNF, when the
  // NFL week has advanced but the finished week is not banked yet). Walk the
  // unscored regular-season weeks and bank the first one that has points.
  const lastRsWeek = Math.max(lastOfficial, playoffStart - 1);
  for (let w = lastOfficial + 1; w <= Math.min(nflWeek, lastRsWeek); w++) {
    const rows = await sleeperGet(`/league/${leagueId}/matchups/${w}`);
    if (matchupsHavePoints(rows)) {
      bankWeek = w;
      liveMatchups = rows;
      break;
    }
  }

  const [rosters0, users] = await Promise.all([
    sleeperGet(`/league/${leagueId}/rosters`),
    sleeperGet(`/league/${leagueId}/users`),
  ]);

  let rosters = rosters0 || [];
  let livePtsByRid = null;
  const ptsKey = ptsKeyFromLeague(live);
  const nflPlayers = loadPlayers();
  const nflSchedule = await loadNflSchedule(season);
  const slots = lineupSlots(live.roster_positions || []);
  const stashByRid = Object.create(null);
  for (const r of rosters0 || []) {
    stashByRid[Number(r.roster_id)] = new Set(
      [...(r.reserve || []), ...(r.taxi || [])].map(String),
    );
  }
  const lineupCtx = (w) => ({
    slots,
    players: nflPlayers,
    gameByTeam: gameStateByTeam(nflSchedule, w),
    stashByRid,
  });
  if (bankWeek > lastOfficial && liveMatchups) {
    const [statsByPid, projByPid] = await Promise.all([
      loadWeekStatsByPid(season, bankWeek),
      loadWeekProjByPid(season, bankWeek, ptsKey),
    ]);
    livePairStates = buildLivePairStates(
      liveMatchups,
      statsByPid,
      projByPid,
      bankWeek,
      lineupCtx(bankWeek),
    );
    livePairsForMc = livePairStates.filter((s) => !s.locked);
    const applied = applyInFlightWeekResults(
      rosters0,
      liveMatchups,
      livePairStates,
    );
    rosters = applied.rosters;
    livePtsByRid = applied.livePtsByRid;
  }

  // Remaining slate starts after last official week. Locked in-flight games are
  // already folded into W/L; unlocked ones stay here with livePairsForMc.
  const remBaseWeek = bankWeek > lastOfficial ? lastOfficial : bankWeek;
  const [remRaw, formByRoster] = await Promise.all([
    remainingPairs(leagueId, remBaseWeek, playoffStart),
    scoredFormByRoster(
      leagueId,
      season,
      livePairsForMc.length ? lastOfficial : bankWeek,
      ptsKey,
    ),
  ]);
  const lockedKeys = new Set(
    livePairStates.filter((s) => s.locked).map((s) => pairKey(s.week, s.a, s.b)),
  );
  const rem = {
    pairs: (remRaw.pairs || []).filter((p) => {
      const w = p.length >= 3 ? Number(p[2]) : null;
      if (w !== bankWeek || bankWeek <= lastOfficial) return true;
      return !lockedKeys.has(pairKey(w, p[0], p[1]));
    }),
    weeks: [],
  };
  {
    const weekSet = new Set();
    for (const p of rem.pairs) {
      if (p.length >= 3 && Number(p[2])) weekSet.add(Number(p[2]));
    }
    rem.weeks = [...weekSet].sort((a, b) => a - b);
  }

  const ownerByRoster = {};
  for (const r of rosters || []) {
    ownerByRoster[Number(r.roster_id)] = r.owner_id;
  }
  const nameByUser = nameMap();
  // Fill gaps from Sleeper display names when aliases miss.
  for (const u of users || []) {
    const id = String(u.user_id);
    if (!nameByUser[id]) {
      nameByUser[id] = (u.metadata && u.metadata.team_name) || u.display_name || id;
    }
  }

  // Trend: tape through lastOfficial, then fold banked live week points.
  let trendByRoster = scoringTrendByRoster(season, lastOfficial, ownerByRoster);
  if (livePtsByRid) {
    const tape = readJson("weekly_scores.json", null);
    const merged = Object.create(null);
    for (const row of (tape && tape.scores) || []) {
      if (!row || String(row.season) !== String(season)) continue;
      if (row.phase && row.phase !== "regular") continue;
      const w = Number(row.week) || 0;
      if (w < 1 || w > lastOfficial) continue;
      const rid = Number(row.roster_id);
      if (!Number.isFinite(rid)) continue;
      if (!merged[rid]) merged[rid] = [];
      merged[rid].push({ week: w, points: Number(row.points) || 0 });
    }
    for (const [rid, pts] of Object.entries(livePtsByRid)) {
      const r = Number(rid);
      if (!merged[r]) merged[r] = [];
      merged[r].push({ week: bankWeek, points: Number(pts) || 0 });
    }
    trendByRoster = scoreTrendLeague(summarizeScoringTrend(
      Object.fromEntries(Object.entries(merged).map(([k, rows]) => [
        k,
        rows.sort((a, b) => a.week - b.week),
      ])),
    ));
  }

  const tradesRaw = readJson("trades.json", []) || [];
  const movesRaw = readJson("moves.json", []) || [];
  const heatByRoster = scoreHeatLeague(summarizeHeatByRoster({
    trades: Array.isArray(tradesRaw) ? tradesRaw : Object.values(tradesRaw),
    moves: Array.isArray(movesRaw) ? movesRaw : Object.values(movesRaw),
    ownerByRoster,
    season,
    week: bankWeek,
    window: 3,
  }));

  const raceIntent = readUi("race-intent.json", null)
    || readJson("race-intent.json", null);

  const wantScenario = String(process.env.FINISH_SCENARIO || "truman_4of6").trim();
  const scenario = (wantScenario === "truman_4of6" || wantScenario === "1")
    ? resolveTrumanFourOfSix({
      ownerByRoster,
      nameByUser,
      schedule: (rem.pairs || []).map((p) => ({ week: p[2], a: p[0], b: p[1] })),
    })
    : null;

  const book = projectFinishBook({
    rosters: rosters || [],
    ownerByRoster,
    nameByUser,
    remainingPairs: rem.pairs,
    teams,
    season,
    week: bankWeek,
    playoffWeekStart: playoffStart,
    arcByUser: arcByUser(),
    formByRoster,
    trendByRoster,
    heatByRoster,
    raceIntent,
    scenario,
  });

  // Monte Carlo remaining RS + playoffs — blend mean place into proj_finish
  // (multi-season calib: MC MAE beats the point book especially after W6).
  const players = nflPlayers;
  const projMuByRoster = await futureOptProjMuByRoster({
    season,
    weeks: rem.weeks,
    ptsKey,
    rosters,
    rosterPositions: live.roster_positions || [],
    players,
  });

  // Upcoming H2H slate means from set starters still owned (post-trade ghosts → 0).
  const pairProjections = [];
  for (const w of rem.weeks || []) {
    try {
      const [rows, projBy] = await Promise.all([
        sleeperGet(`/league/${leagueId}/matchups/${w}`),
        fetchWeekProjections(season, w, ptsKey),
      ]);
      pairProjections.push(...buildSlatePairProjections(rows, rosters, projBy, w, lineupCtx(w)));
    } catch {
      // Keep season-mu fallback for that week.
    }
  }

  const mcSeats = Object.create(null);
  for (const r of rosters || []) {
    const rid = Number(r.roster_id);
    const st = r.settings || {};
    const { pf, pa } = fptsOf(st);
    const trend = trendByRoster[String(rid)] || {};
    const weekPts = Array.isArray(trend._week_pts)
      ? trend._week_pts
      : null;
    mcSeats[rid] = {
      wins: Number(st.wins) || 0,
      losses: Number(st.losses) || 0,
      ties: Number(st.ties) || 0,
      pf,
      pa,
      weekPts: weekPts || [],
      proj_mu: projMuByRoster[rid] || null,
    };
  }
  // Prefer raw tape points when trend helper did not stash them.
  const tape = readJson("weekly_scores.json", null);
  if (tape && Array.isArray(tape.scores)) {
    const byRid = Object.create(null);
    for (const row of tape.scores) {
      if (!row || String(row.season) !== String(season)) continue;
      if (row.phase && row.phase !== "regular") continue;
      const w = Number(row.week) || 0;
      if (w < 1 || w > lastOfficial) continue;
      const rid = Number(row.roster_id);
      if (!mcSeats[rid]) continue;
      if (!byRid[rid]) byRid[rid] = [];
      byRid[rid].push({ week: w, points: Number(row.points) || 0 });
    }
    if (livePtsByRid) {
      for (const [rid, pts] of Object.entries(livePtsByRid)) {
        const r = Number(rid);
        if (!mcSeats[r]) continue;
        if (!byRid[r]) byRid[r] = [];
        byRid[r].push({ week: bankWeek, points: Number(pts) || 0 });
      }
    }
    for (const rid of Object.keys(byRid)) {
      mcSeats[rid].weekPts = byRid[rid]
        .sort((a, b) => a.week - b.week)
        .map((x) => x.points);
    }
  }

  // Regular season can be over while the playoff bracket is still open.
  // Remaining RS pairs go to zero then, and odds still have to feed the tiles.
  const regularSeasonDone = Number(lastOfficial) >= Number(playoffStart) - 1;
  let playoffLocks = null;
  if (regularSeasonDone) {
    try {
      const [winners, losers] = await Promise.all([
        sleeperGet(`/league/${leagueId}/winners_bracket`),
        sleeperGet(`/league/${leagueId}/losers_bracket`),
      ]);
      playoffLocks = playoffLocksFromBracket([].concat(winners || [], losers || []));
    } catch (err) {
      console.warn("playoff bracket locks skipped:", err && err.message ? err.message : err);
      playoffLocks = null;
    }
  }
  if (bankWeek >= 1 && (rem.pairs.length || livePairsForMc.length || regularSeasonDone)) {
    attachMonteCarloToBook(book, {
      seats: mcSeats,
      remainingPairs: rem.pairs,
      livePairs: livePairsForMc,
      pairProjections,
      week: bankWeek,
      playoffWeekStart: playoffStart,
      nSims: DEFAULT_MC_SIMS,
      scenario,
      playoffLocks,
    });
  }

  book.as_of = today;
  book.league_id = String(leagueId);
  book.status = live.status || "in_season";
  book.official_week = lastOfficial;
  book.remaining_weeks = rem.weeks;
  book.remaining_week_count = rem.weeks.length;
  book.remaining_games = rem.pairs.length;
  if (bankWeek > lastOfficial) {
    const liveN = livePairsForMc.length;
    const lockedN = livePairStates.length - liveN;
    book.in_flight = true;
    book.live_pairs = livePairsForMc.map((s) => ({
      a: s.a,
      b: s.b,
      week: s.week,
      live_a: s.live_a,
      live_b: s.live_b,
      rem_mu_a: s.rem_mu_a,
      rem_mu_b: s.rem_mu_b,
      subs_a: s.subs_a || [],
      subs_b: s.subs_b || [],
      locked: false,
    }));
    book.live_locked_n = lockedN;
    book.live_open_n = liveN;
    book.note = `W${bankWeek} in flight (official last_scored_leg=${lastOfficial}): `
      + `${lockedN} matchup${lockedN === 1 ? "" : "s"} locked from live points, `
      + `${liveN} still open with current score + yet-to-play projection residual.`
      + " Race intent v6. Remaining weeks blend best projected lineups (OUT/IR → bench).";
    if (book.mc && typeof book.mc === "object") {
      book.mc.in_flight = true;
      book.mc.live_open_n = liveN;
      book.mc.live_locked_n = lockedN;
    }
  } else {
    book.in_flight = false;
    book.note = (book.note ? book.note + " " : "")
      + `Official through W${bankWeek}.`
      + " Remaining weeks use set-lineup projections (owned starters only;"
      + " traded-away ghost slots = 0) and blend best projected lineups (OUT/IR → bench).";
  }
  if (pairProjections.length) {
    book.pair_projections = pairProjections.map((p) => ({
      a: p.a,
      b: p.b,
      week: p.week,
      mu_a: p.mu_a,
      mu_b: p.mu_b,
      holes_a: p.holes_a,
      holes_b: p.holes_b,
      source: p.source,
    }));
    if (book.mc && typeof book.mc === "object") {
      book.mc.pair_projections_n = pairProjections.length;
      book.mc.slate_owned_starters = true;
    }
  }
  if (scenario && scenario.note) {
    book.note = (book.note ? book.note + " " : "") + scenario.note;
    book.scenario = {
      id: scenario.id,
      note: scenario.note,
      rest_record: scenario.rest_record,
      final_from_4_4: scenario.final_from_4_4,
      forced: scenario.forced,
    };
    console.log("  scenario:", scenario.final_from_4_4, scenario.note);
  }
  if (book.rule && typeof book.rule === "object") {
    book.rule.future_lineup = "optimalProjectedLineup blended into MC mu";
    book.rule.slate_h2h = "set starters still owned (ghost/traded slots zero)";
    if (scenario) book.rule.scenario = scenario.note || scenario.id;
  }
  for (const s of book.seats || []) {
    const mu = projMuByRoster[Number(s.roster_id)];
    if (mu != null) s.proj_opt_mu = mu;
  }

  attachPlayoffPaths(book.seats || [], { lastRegularWeek: playoffStart - 1 });
  attachPlayoffScenarios(book, { lastRegularWeek: playoffStart - 1 });

  writeUi("projected-finish.json", book);
  console.log(
    "projected-finish",
    book.season,
    "w" + book.week,
    bankWeek > lastOfficial
      ? `(in-flight; official ${lastOfficial}; locked ${book.live_locked_n || 0}; open ${book.live_open_n || 0})`
      : "",
    book.seats.length + " seats",
    rem.weeks.length + " weeks left",
    "mc",
    book.mc ? book.mc.n_sims + "@blend" + book.mc.blend_weight : "off",
    "→",
    book.seats.slice(0, 3).map((s) => s.name + " #" + s.proj_finish).join(", "),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
