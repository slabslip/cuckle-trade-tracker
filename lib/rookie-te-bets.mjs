/**
 * Rookie TE touchdown board — what price to look for before betting.
 *
 * Expected TDs per game come from a TE's average targets and red-zone targets,
 * priced by how often TEs league-wide score from each this season. A rookie
 * needs MIN_GAMES of snaps before he gets a price. The listed price is the
 * American odds where the bet breaks even plus a cushion (EDGE).
 */

export const ROOKIE_TE_BETS_V = 1;
export const MIN_GAMES = 3;
export const EDGE = 0.1;
export const WORTH_A_LOOK_ANYTIME = 700;
export const LONG_ODDS_ANYTIME = 1500;

const PER_RZ_CAP = 0.6;

/** One row per TE game with snaps: { pid, name, team, rookie, week, share, tgt, rz, td, any, first }. */
export function leagueTdRates(rows) {
  const tgt = rows.reduce((a, r) => a + r.tgt, 0);
  const rz = rows.reduce((a, r) => a + r.rz, 0);
  const td = rows.reduce((a, r) => a + r.td, 0);
  const rzTd = rows.filter((r) => r.rz > 0).reduce((a, r) => a + Math.min(r.td, r.rz), 0);
  const anyGames = rows.reduce((a, r) => a + r.any, 0);
  const firstGames = rows.reduce((a, r) => a + r.first, 0);
  return {
    perRz: rz ? Math.min(PER_RZ_CAP, rzTd / rz) : 0,
    perOther: tgt - rz > 0 ? Math.max(0, td - rzTd) / (tgt - rz) : 0,
    firstShare: anyGames ? firstGames / anyGames : 0,
  };
}

/** Smallest American price (as a positive number) that clears break-even by `edge`. */
export function minPlusOdds(p, edge = EDGE) {
  if (!(p > 0)) return null;
  const need = (1 + edge) / p - 1;
  if (!Number.isFinite(need) || need < 0) return 100;
  const step = need >= 1000 ? 100 : 10;
  return Math.max(100, Math.ceil(Math.round(need * 100 / step * 1e6) / 1e6) * step);
}

export function tierFor(minAny, priced = true) {
  if (!priced) return "early";
  if (minAny == null) return "pass";
  if (minAny <= WORTH_A_LOOK_ANYTIME) return "look";
  if (minAny <= LONG_ODDS_ANYTIME) return "long";
  return "pass";
}

export function nextGameByTeam(schedule) {
  const out = new Map();
  const open = (schedule || [])
    .filter((g) => g && g.status !== "complete")
    .sort((a, b) => (a.week - b.week) || String(a.date).localeCompare(String(b.date)));
  for (const g of open) {
    for (const [team, opp, home] of [[g.home, g.away, true], [g.away, g.home, false]]) {
      if (!out.has(team)) {
        out.set(team, { week: g.week, date: g.date, opp, home, live: g.status === "in_progress" });
      }
    }
  }
  return out;
}

export function buildRookieTeBets({ rows, schedule, season, asOf, edge = EDGE, minGames = MIN_GAMES }) {
  const rates = leagueTdRates(rows);
  const next = nextGameByTeam(schedule);
  const byPid = new Map();
  for (const r of rows) {
    if (!r.rookie) continue;
    if (!byPid.has(r.pid)) byPid.set(r.pid, []);
    byPid.get(r.pid).push(r);
  }
  const tes = [];
  for (const [pid, games] of byPid) {
    games.sort((a, b) => a.week - b.week);
    const n = games.length;
    const avg = (k) => games.reduce((a, g) => a + g[k], 0) / n;
    const recent = games.slice(-3);
    const last = games[n - 1];
    let pAny = null;
    let pFirst = null;
    if (n >= minGames) {
      const rz = avg("rz");
      const tgt = avg("tgt");
      const xtd = rz * rates.perRz + Math.max(0, tgt - rz) * rates.perOther;
      pAny = 1 - Math.exp(-xtd);
      pFirst = pAny * rates.firstShare;
    }
    const minAny = pAny == null ? null : minPlusOdds(pAny, edge);
    const minFirst = pFirst == null ? null : minPlusOdds(pFirst, edge);
    const g = next.get(last.team) || null;
    tes.push({
      pid,
      name: last.name,
      team: last.team,
      next: g,
      games: n,
      snap_share: recent.reduce((a, x) => a + x.share, 0) / recent.length,
      tgt_pg: avg("tgt"),
      rz_pg: avg("rz"),
      tds: games.reduce((a, x) => a + x.any, 0),
      first_tds: games.reduce((a, x) => a + x.first, 0),
      p_any: pAny,
      p_first: pFirst,
      min_any: minAny,
      min_first: minFirst,
      tier: tierFor(minAny, n >= minGames),
    });
  }
  const rank = { look: 0, long: 1, pass: 2, early: 3 };
  tes.sort((a, b) => (rank[a.tier] - rank[b.tier])
    || ((b.p_any || 0) - (a.p_any || 0))
    || (b.snap_share - a.snap_share)
    || a.name.localeCompare(b.name));
  const nextWeek = Math.min(...[...next.values()].map((g) => g.week), Infinity);
  return {
    v: ROOKIE_TE_BETS_V,
    season: String(season),
    as_of: asOf,
    next_week: Number.isFinite(nextWeek) ? nextWeek : null,
    edge,
    min_games: minGames,
    rates,
    tes,
  };
}
