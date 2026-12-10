/**
 * Season Upside / Baseline / Downside.
 *
 * Per seat, across scored weeks:
 *   possible = optimal lineup from the full roster that week (starters + sitting)
 *   started  = points the manager actually started
 * For each: high (upside), avg (baseline), low (downside).
 */
import { optimalLineupFromPoints } from "./best-ball-lineup.mjs";

export const SEASON_UPSIDE_BOOK_V = 1;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function cleanName(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function posMapFromPlayers(players) {
  const by = Object.create(null);
  const src = players && typeof players === "object" ? players : {};
  for (const [id, row] of Object.entries(src)) {
    if (!row || typeof row !== "object") continue;
    const pos = row.position || row.fantasy_positions?.[0] || row.pos;
    if (pos) by[String(id)] = String(pos).toUpperCase();
  }
  return by;
}

function summarize(values) {
  const rows = (values || []).filter((v) => v && Number.isFinite(Number(v.pts)));
  if (!rows.length) {
    return { high: null, high_week: null, avg: null, low: null, low_week: null, n: 0 };
  }
  let high = rows[0];
  let low = rows[0];
  let sum = 0;
  for (const r of rows) {
    const pts = Number(r.pts);
    sum += pts;
    if (pts > Number(high.pts)) high = r;
    if (pts < Number(low.pts)) low = r;
  }
  return {
    high: round2(high.pts),
    high_week: Number(high.week) || null,
    avg: round2(sum / rows.length),
    low: round2(low.pts),
    low_week: Number(low.week) || null,
    n: rows.length,
  };
}

function fmtTriple(block) {
  if (!block || block.high == null) return "—";
  return `${block.high} · ${block.avg} · ${block.low}`;
}

export function buildThesis(seat) {
  const name = cleanName(seat && seat.name) || "Seat";
  const p = seat && seat.possible;
  const s = seat && seat.started;
  if (!p || p.high == null || !s || s.high == null) {
    return `${name} — no scored weeks on the book yet.`;
  }
  const leftAvg = (p.avg != null && s.avg != null)
    ? round2(p.avg - s.avg)
    : null;
  const bits = [
    `possible ceiling ${p.high}` + (p.high_week != null ? ` (W${p.high_week})` : ""),
    `started ceiling ${s.high}` + (s.high_week != null ? ` (W${s.high_week})` : ""),
  ];
  if (leftAvg != null) {
    bits.push(leftAvg >= 0
      ? `~${leftAvg} left on the bench each week`
      : "set lineup beat the optimizer mean");
  }
  return bits.join(" · ");
}

/**
 * @param {object} opts
 * @param {Array<{week:number, rows:object[]}>} opts.weeks
 * @param {string[]} opts.rosterPositions
 * @param {object} opts.players
 * @param {Record<string|number, string>} opts.ownerByRoster
 * @param {Record<string, string>} opts.nameByUser
 * @param {number|string} opts.season
 * @param {number} opts.week — last scored week on the book
 * @param {string} [opts.leagueId]
 * @param {string} [opts.asOf]
 * @param {string} [opts.rule]
 */
export function buildSeasonUpsideBook(opts) {
  const rosterPositions = opts.rosterPositions || [];
  const posById = posMapFromPlayers(opts.players);
  const ownerByRoster = opts.ownerByRoster || {};
  const nameByUser = opts.nameByUser || {};
  const byRid = Object.create(null);

  function seat(rid) {
    const key = String(rid);
    if (!byRid[key]) {
      const uid = ownerByRoster[rid] || ownerByRoster[key] || null;
      byRid[key] = {
        roster_id: Number(rid),
        user_id: uid != null ? String(uid) : null,
        name: (uid && nameByUser[String(uid)]) || `roster ${rid}`,
        weeks: [],
        possibleVals: [],
        startedVals: [],
      };
    }
    return byRid[key];
  }

  let weekCount = 0;
  for (const pack of opts.weeks || []) {
    const week = Number(pack.week) || 0;
    const rows = pack.rows || [];
    if (!week || !rows.length) continue;
    let used = 0;
    for (const row of rows) {
      const rid = Number(row.roster_id);
      if (!Number.isFinite(rid)) continue;
      const started = Number(row.points);
      if (!Number.isFinite(started) || started <= 0) continue;
      const pp = row.players_points || {};
      const opt = optimalLineupFromPoints(pp, posById, rosterPositions);
      // Ceiling of the bag that week — never below what they actually scored.
      const possible = round2(Math.max(opt.points, started));
      const left = round2(Math.max(0, possible - started));
      const s = seat(rid);
      s.weeks.push({
        week,
        started: round2(started),
        possible,
        left,
      });
      s.possibleVals.push({ week, pts: possible });
      s.startedVals.push({ week, pts: round2(started) });
      used += 1;
    }
    if (used >= 2) weekCount += 1;
  }

  const seats = Object.values(byRid).map((raw) => {
    const possible = summarize(raw.possibleVals);
    const started = summarize(raw.startedVals);
    const out = {
      key: raw.user_id || String(raw.roster_id),
      user_id: raw.user_id,
      roster_id: raw.roster_id,
      name: cleanName(raw.name),
      n_weeks: possible.n || started.n || 0,
      possible,
      started,
      weeks: raw.weeks.slice().sort((a, b) => (a.week || 0) - (b.week || 0)),
      metric: fmtTriple(possible),
      sub: "possible high · avg · low · started " + fmtTriple(started),
      rank: 0,
      thesis: "",
    };
    out.thesis = buildThesis(out);
    return out;
  });

  seats.sort((a, b) => {
    const ha = Number(a.possible && a.possible.high);
    const hb = Number(b.possible && b.possible.high);
    if (Number.isFinite(hb) && Number.isFinite(ha) && hb !== ha) return hb - ha;
    const aa = Number(a.possible && a.possible.avg);
    const ba = Number(b.possible && b.possible.avg);
    if (Number.isFinite(ba) && Number.isFinite(aa) && ba !== aa) return ba - aa;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  seats.forEach((s, i) => { s.rank = i + 1; });

  return {
    v: SEASON_UPSIDE_BOOK_V,
    as_of: opts.asOf || new Date().toISOString().slice(0, 10),
    league_id: opts.leagueId != null ? String(opts.leagueId) : null,
    season: opts.season,
    week: Number(opts.week) || weekCount,
    n_weeks: weekCount,
    n: seats.length,
    rule: opts.rule || (
      "Per seat: highest / average / lowest weekly points. "
      + "Possible = optimal lineup from the full roster that week (starters + sitting). "
      + "Started = the set lineup. Ranked by possible upside (ceiling)."
    ),
    seats,
  };
}
