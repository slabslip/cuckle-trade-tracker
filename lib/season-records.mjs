/**
 * Season records — each seat's best and worst completed-season W-L-T.
 *
 * Source: sleeper_season_standings.json (complete seasons only).
 */

export const SEASON_RECORDS_BOOK_V = 1;

export function wlLine(wins, losses, ties) {
  const w = Number(wins) || 0;
  const l = Number(losses) || 0;
  const t = Number(ties) || 0;
  if (t) return `${w}-${l}-${t}`;
  return `${w}-${l}`;
}

export function winPct(wins, losses, ties) {
  const w = Number(wins) || 0;
  const l = Number(losses) || 0;
  const t = Number(ties) || 0;
  const gp = w + l + t;
  if (!gp) return 0;
  return (w + 0.5 * t) / gp;
}

function round3(n) {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

function cleanName(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function seasonRow(season, row) {
  const wins = Number(row.wins) || 0;
  const losses = Number(row.losses) || 0;
  const ties = Number(row.ties) || 0;
  return {
    season: String(season),
    wins,
    losses,
    ties,
    fpts: row.fpts != null ? Number(row.fpts) : null,
    place: row.place != null ? Number(row.place) : null,
    record: wlLine(wins, losses, ties),
    win_pct: round3(winPct(wins, losses, ties)),
  };
}

function cmpBest(a, b) {
  if (b.win_pct !== a.win_pct) return b.win_pct - a.win_pct;
  if (b.wins !== a.wins) return b.wins - a.wins;
  const af = a.fpts == null ? -Infinity : a.fpts;
  const bf = b.fpts == null ? -Infinity : b.fpts;
  if (bf !== af) return bf - af;
  return String(b.season).localeCompare(String(a.season));
}

function cmpWorst(a, b) {
  if (a.win_pct !== b.win_pct) return a.win_pct - b.win_pct;
  if (a.wins !== b.wins) return a.wins - b.wins;
  const af = a.fpts == null ? Infinity : a.fpts;
  const bf = b.fpts == null ? Infinity : b.fpts;
  if (af !== bf) return af - bf;
  return String(b.season).localeCompare(String(a.season));
}

export function buildThesis(seat) {
  const name = cleanName(seat && seat.name) || "Seat";
  const best = seat && seat.best;
  const worst = seat && seat.worst;
  if (!best || !worst) return `${name} — no completed seasons on the book.`;
  if (best.season === worst.season && best.record === worst.record) {
    return `${name} · only ${best.record} (${best.season}) on the book.`;
  }
  return `${name} · best ${best.record} in ${best.season}`
    + ` · worst ${worst.record} in ${worst.season}.`;
}

/**
 * @param {object} opts
 * @param {Array<{season:string|number, status?:string, rows:object[]}>} opts.standings
 * @param {Record<string,string>} [opts.nameByUser]
 * @param {string} [opts.leagueId]
 * @param {string} [opts.asOf]
 */
export function buildSeasonRecordsBook(opts) {
  const nameByUser = opts.nameByUser || {};
  const byUser = Object.create(null);

  for (const pack of opts.standings || []) {
    if (!pack || pack.status && String(pack.status) !== "complete") continue;
    const season = pack.season;
    if (season == null) continue;
    for (const row of pack.rows || []) {
      if (!row || row.user_id == null) continue;
      const uid = String(row.user_id);
      if (!byUser[uid]) {
        byUser[uid] = {
          user_id: uid,
          name: cleanName(nameByUser[uid] || row.name || uid),
          seasons: [],
        };
      }
      // Prefer a fresher display name when present.
      if (row.name) byUser[uid].name = cleanName(row.name);
      byUser[uid].seasons.push(seasonRow(season, row));
    }
  }

  const seats = Object.values(byUser).map((raw) => {
    const seasons = raw.seasons.slice().sort((a, b) =>
      String(b.season).localeCompare(String(a.season)));
    const best = seasons.slice().sort(cmpBest)[0] || null;
    const worst = seasons.slice().sort(cmpWorst)[0] || null;
    const out = {
      key: raw.user_id,
      user_id: raw.user_id,
      name: raw.name,
      n_seasons: seasons.length,
      best,
      worst,
      seasons,
      metric: (best ? best.record : "—") + " · " + (worst ? worst.record : "—"),
      sub: (best
        ? ("best " + best.season)
        : "best —")
        + (worst ? (" · worst " + worst.season) : " · worst —")
        + " · tap for years",
      rank: 0,
      thesis: "",
    };
    out.thesis = buildThesis(out);
    return out;
  });

  seats.sort((a, b) => {
    const ab = a.best || { win_pct: -1, wins: -1, fpts: -1, season: "" };
    const bb = b.best || { win_pct: -1, wins: -1, fpts: -1, season: "" };
    const c = cmpBest(ab, bb);
    if (c) return c;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  seats.forEach((s, i) => { s.rank = i + 1; });

  return {
    v: SEASON_RECORDS_BOOK_V,
    as_of: opts.asOf || new Date().toISOString().slice(0, 10),
    league_id: opts.leagueId != null ? String(opts.leagueId) : null,
    n: seats.length,
    n_seasons: (() => {
      const set = new Set();
      for (const s of seats) for (const y of s.seasons) set.add(String(y.season));
      return set.size;
    })(),
    rule: "Completed seasons only. Best / worst by win% "
      + "(ties count half), then wins, then PF. "
      + "Metric is best · worst. Tap a seat for every year.",
    seats,
  };
}
