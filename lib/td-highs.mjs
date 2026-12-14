/**
 * TD highs — most touchdowns by one team's started players in a single week.
 *
 * A touchdown is any scored TD stat on a started player that week: passing,
 * rushing, receiving, plus return / defensive / special-teams TDs. Bench
 * players never count.
 */

export const TD_HIGHS_BOOK_V = 1;
export const TD_HIGHS_TOP_N = 20;

export const TD_STAT_KEYS = {
  pass: ["pass_td"],
  rush: ["rush_td"],
  rec: ["rec_td"],
  other: [
    "st_td", "pr_td", "kr_td", "def_td", "def_st_td", "def_pr_td",
    "def_kr_td", "fum_rec_td",
  ],
};

function num(stats, key) {
  return Number(stats && stats[key]) || 0;
}

function cleanName(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

/**
 * @param {string[]} starters  matchup.starters
 * @param {Record<string, object>} stats  Sleeper weekly stats keyed by player id
 * @param {Record<string, any>} [players]  optional Sleeper player catalog for names
 */
export function tdsForStarters(starters, stats, players) {
  const out = { pass_td: 0, rush_td: 0, rec_td: 0, other_td: 0, td: 0, scorers: [] };
  for (const pid of starters || []) {
    if (!pid || String(pid) === "0") continue;
    const st = stats && stats[pid];
    if (!st) continue;
    const mine = { pass: 0, rush: 0, rec: 0, other: 0 };
    for (const [bucket, keys] of Object.entries(TD_STAT_KEYS)) {
      for (const k of keys) mine[bucket] += num(st, k);
    }
    const n = mine.pass + mine.rush + mine.rec + mine.other;
    out.pass_td += mine.pass;
    out.rush_td += mine.rush;
    out.rec_td += mine.rec;
    out.other_td += mine.other;
    out.td += n;
    if (n > 0) {
      const p = players && players[pid];
      const name = p
        ? cleanName(p.full_name || `${p.first_name || ""} ${p.last_name || ""}`)
        : "";
      out.scorers.push({
        player_id: String(pid),
        name: name || String(pid),
        pos: (p && p.position) || null,
        td: n,
        pass_td: mine.pass,
        rush_td: mine.rush,
        rec_td: mine.rec,
        other_td: mine.other,
      });
    }
  }
  out.scorers.sort((a, b) => b.td - a.td || a.name.localeCompare(b.name));
  return out;
}

function cmpRows(a, b) {
  if (b.td !== a.td) return b.td - a.td;
  if (b.points !== a.points) return b.points - a.points;
  if (a.season !== b.season) return String(b.season).localeCompare(String(a.season));
  return b.week - a.week;
}

export function tdLine(r) {
  const parts = [];
  if (r.pass_td) parts.push(r.pass_td + " pass");
  if (r.rush_td) parts.push(r.rush_td + " rush");
  if (r.rec_td) parts.push(r.rec_td + " rec");
  if (r.other_td) parts.push(r.other_td + " other");
  return parts.join(" · ");
}

export function buildThesis(r) {
  const phase = r.phase === "playoff" ? "playoff week" : "week";
  return `${r.name} · ${r.td} TDs in ${phase} ${r.week} of ${r.season}`
    + (r.live ? " (live)" : "") + ".";
}

/**
 * @param {object} opts
 * @param {Array<object>} opts.rows  one row per team-week: {season, week, phase, user_id, name,
 *   td, pass_td, rush_td, rec_td, other_td, points, scorers, live?}
 */
export function buildTdHighsBook(opts) {
  const topN = opts.topN || TD_HIGHS_TOP_N;
  const rows = (opts.rows || []).slice().sort(cmpRows);
  const games = rows.slice(0, topN).map((r, i) => {
    const out = {
      key: `${r.season}-w${r.week}-${r.user_id || r.roster_id}`,
      rank: i + 1,
      season: String(r.season),
      week: Number(r.week),
      phase: r.phase === "playoff" ? "playoff" : "regular",
      user_id: r.user_id != null ? String(r.user_id) : null,
      name: r.name,
      td: r.td,
      pass_td: r.pass_td,
      rush_td: r.rush_td,
      rec_td: r.rec_td,
      other_td: r.other_td,
      points: Math.round((Number(r.points) || 0) * 100) / 100,
      live: !!r.live,
      scorers: r.scorers || [],
      metric: String(r.td),
      sub: "",
      thesis: "",
    };
    out.sub = `${out.season} W${out.week}`
      + (out.phase === "playoff" ? " · playoff" : " · RS")
      + (out.live ? " · live" : "")
      + " · " + tdLine(out) + " · tap for scorers";
    out.thesis = buildThesis(out);
    return out;
  });
  return {
    v: TD_HIGHS_BOOK_V,
    as_of: opts.asOf || new Date().toISOString().slice(0, 10),
    league_id: opts.leagueId != null ? String(opts.leagueId) : null,
    n_team_weeks: rows.length,
    n_seasons: new Set(rows.map((r) => String(r.season))).size,
    rule: "Touchdowns by started players only: passing, rushing, receiving, "
      + "plus return and defensive TDs. Playoff weeks count. Ties break on points.",
    games,
  };
}
