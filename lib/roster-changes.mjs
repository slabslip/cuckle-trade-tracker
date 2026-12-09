/**
 * Roster changes — Week 1 starters vs current week starters, side by side.
 *
 * Both lineups scored with the same Sleeper projection week so the totals
 * are an apples-to-apples "who would project more right now" compare.
 * Seats still rank by roster churn (out + in) for the list.
 */

export const ROSTER_CHANGES_BOOK_V = 2;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function money(v) {
  const n = num(v);
  if (n == null) return null;
  return Math.round(n * 10) / 10;
}

function cleanName(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function pidOf(id) {
  return String(id || "").replace(/^player:/, "").trim();
}

function playerSet(ids) {
  const out = new Set();
  for (const id of ids || []) {
    const pid = pidOf(id);
    if (pid && pid !== "0") out.add(pid);
  }
  return out;
}

function starterList(ids) {
  const out = [];
  const seen = new Set();
  for (const id of ids || []) {
    const pid = pidOf(id);
    if (!pid || pid === "0" || seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
  }
  return out;
}

function nameFromNfl(nflPlayers, pid) {
  const p = nflPlayers && nflPlayers[pid];
  if (!p || typeof p !== "object") return "";
  return cleanName(
    [p.first_name, p.last_name].filter(Boolean).join(" ")
    || p.full_name
    || ""
  );
}

function posFromNfl(nflPlayers, pid) {
  const p = nflPlayers && nflPlayers[pid];
  if (!p || typeof p !== "object") return "";
  return cleanName(p.position || p.fantasy_positions?.[0] || "");
}

function resolvePlayer(pid, nflPlayers, nameHints, projBy) {
  const id = pidOf(pid);
  const hint = nameHints && nameHints.get(id);
  const name = cleanName(hint) || nameFromNfl(nflPlayers, id) || `Player ${id}`;
  const pos = posFromNfl(nflPlayers, id) || null;
  const projRaw = projBy && Object.prototype.hasOwnProperty.call(projBy, id)
    ? num(projBy[id])
    : null;
  return {
    player_id: id,
    name,
    pos,
    proj: projRaw == null ? null : money(projRaw),
  };
}

function lineupRows(ids, nflPlayers, nameHints, projBy) {
  return starterList(ids).map((id) => resolvePlayer(id, nflPlayers, nameHints, projBy));
}

function lineupTotal(rows) {
  let sum = 0;
  let any = false;
  for (const p of rows || []) {
    if (p && p.proj != null) {
      sum += Number(p.proj);
      any = true;
    }
  }
  return any ? money(sum) : null;
}

function sortDiffPlayers(rows) {
  return (rows || []).slice().sort((a, b) => {
    const pa = String(a.pos || "ZZ");
    const pb = String(b.pos || "ZZ");
    if (pa !== pb) return pa.localeCompare(pb);
    return String(a.name || "").localeCompare(String(b.name || ""))
      || String(a.player_id || "").localeCompare(String(b.player_id || ""));
  });
}

/**
 * Diff two player-id sets into kept / gone / added rows.
 */
export function diffRosterSets(w1, now, nflPlayers = {}, nameHints = new Map()) {
  const a = playerSet(w1);
  const b = playerSet(now);
  const kept = [];
  const gone = [];
  const added = [];
  for (const id of a) {
    if (b.has(id)) kept.push(resolvePlayer(id, nflPlayers, nameHints, null));
    else gone.push(resolvePlayer(id, nflPlayers, nameHints, null));
  }
  for (const id of b) {
    if (!a.has(id)) added.push(resolvePlayer(id, nflPlayers, nameHints, null));
  }
  return {
    kept: sortDiffPlayers(kept),
    gone: sortDiffPlayers(gone),
    added: sortDiffPlayers(added),
    w1_n: a.size,
    now_n: b.size,
    kept_n: kept.length,
    gone_n: gone.length,
    added_n: added.length,
    churn: gone.length + added.length,
  };
}

export function buildThesis(seat) {
  const name = cleanName(seat && seat.name) || "Seat";
  const w1 = seat && seat.w1_proj;
  const now = seat && seat.now_proj;
  const delta = (w1 != null && now != null) ? money(now - w1) : null;
  const week = seat && seat.proj_week;
  const weekLab = week != null ? `W${week} proj` : "proj";
  if (w1 != null && now != null) {
    const arrow = delta > 0 ? `+${delta}` : String(delta);
    return `${name}: Week 1 lineup ${w1} → now ${now} (${weekLab} ${arrow}).`;
  }
  const churn = num(seat && seat.churn) || 0;
  if (!churn) return `${name} still runs the Week 1 group.`;
  return `${name} turned over ${churn} roster spots since Week 1.`;
}

function seatName(uid, nameById, fallback) {
  return cleanName(nameById.get(String(uid)) || fallback || "") || "Seat";
}

function fmtProjPair(w1, now) {
  const a = w1 != null ? String(w1) : "—";
  const b = now != null ? String(now) : "—";
  return `${a} → ${b}`;
}

/**
 * @param {object} opts
 * @param {object} [opts.projBy] - player_id → projected points for projWeek
 * @param {number} [opts.projWeek]
 */
export function buildRosterChangesBook(opts = {}) {
  const {
    leagueId = null,
    asOf = new Date().toISOString().slice(0, 10),
    season = null,
    startWeek = 1,
    endWeek = null,
    endSource = "matchups",
    projWeek = null,
    projBy = null,
    w1Matchups = [],
    nowMatchups = [],
    rostersNow = [],
    members = [],
    seats = [],
    nflPlayers = {},
    nameHints = [],
  } = opts;

  const nameById = new Map();
  for (const m of members || []) {
    if (!m || m.user_id == null) continue;
    const nm = cleanName(m.name || m.canonical_name || m.display_name || "");
    if (nm) nameById.set(String(m.user_id), nm);
  }

  const hintMap = new Map();
  for (const h of nameHints || []) {
    if (!h || h.sleeper_id == null) continue;
    const nm = cleanName(h.name || "");
    if (nm) hintMap.set(String(h.sleeper_id), nm);
  }

  const ownerByRoster = new Map();
  for (const s of seats || []) {
    if (!s || s.roster_id == null) continue;
    if (season != null && s.season != null && String(s.season) !== String(season)) continue;
    if (s.owner_id != null) ownerByRoster.set(Number(s.roster_id), String(s.owner_id));
  }
  for (const r of rostersNow || []) {
    if (!r || r.roster_id == null || r.owner_id == null) continue;
    if (season != null && r.season != null && String(r.season) !== String(season)) continue;
    ownerByRoster.set(Number(r.roster_id), String(r.owner_id));
  }

  const w1PlayersByRid = new Map();
  const w1StartersByRid = new Map();
  for (const m of w1Matchups || []) {
    if (!m || m.roster_id == null) continue;
    const rid = Number(m.roster_id);
    w1PlayersByRid.set(rid, playerSet(m.players));
    w1StartersByRid.set(rid, starterList(m.starters && m.starters.length ? m.starters : m.players));
  }

  const nowPlayersByRid = new Map();
  const nowStartersByRid = new Map();
  let usedEndSource = endSource;
  if (Array.isArray(nowMatchups) && nowMatchups.length) {
    for (const m of nowMatchups || []) {
      if (!m || m.roster_id == null) continue;
      const rid = Number(m.roster_id);
      nowPlayersByRid.set(rid, playerSet(m.players));
      nowStartersByRid.set(rid, starterList(m.starters && m.starters.length ? m.starters : m.players));
    }
    usedEndSource = "matchups";
  } else {
    for (const r of rostersNow || []) {
      if (!r || r.roster_id == null) continue;
      if (season != null && r.season != null && String(r.season) !== String(season)) continue;
      const rid = Number(r.roster_id);
      nowPlayersByRid.set(rid, playerSet(r.players));
      nowStartersByRid.set(rid, starterList(r.starters && r.starters.length ? r.starters : r.players));
    }
    usedEndSource = "rosters_now";
  }

  const rids = new Set([
    ...w1PlayersByRid.keys(),
    ...nowPlayersByRid.keys(),
    ...w1StartersByRid.keys(),
    ...nowStartersByRid.keys(),
  ]);
  const rows = [];
  const usedProjWeek = num(projWeek);

  for (const rid of rids) {
    const w1Players = w1PlayersByRid.get(rid) || new Set();
    const nowPlayers = nowPlayersByRid.get(rid) || new Set();
    const w1StarterIds = w1StartersByRid.get(rid) || [];
    const nowStarterIds = nowStartersByRid.get(rid) || [];
    if (!w1Players.size && !nowPlayers.size && !w1StarterIds.length && !nowStarterIds.length) {
      continue;
    }
    const uid = ownerByRoster.get(rid) || null;
    const diff = diffRosterSets([...w1Players], [...nowPlayers], nflPlayers, hintMap);
    const w1_starters = lineupRows(w1StarterIds, nflPlayers, hintMap, projBy);
    const now_starters = lineupRows(nowStarterIds, nflPlayers, hintMap, projBy);
    const w1_proj = lineupTotal(w1_starters);
    const now_proj = lineupTotal(now_starters);
    const proj_delta = (w1_proj != null && now_proj != null)
      ? money(now_proj - w1_proj)
      : null;
    const name = seatName(uid, nameById, uid ? null : `Roster ${rid}`);
    const seat = {
      key: uid || String(rid),
      user_id: uid,
      roster_id: rid,
      name,
      ...diff,
      w1_starters,
      now_starters,
      w1_proj,
      now_proj,
      proj_delta,
      proj_week: usedProjWeek,
      start_week: num(startWeek) || 1,
      end_week: num(endWeek),
      end_source: usedEndSource,
      retention: diff.w1_n > 0
        ? Math.round((diff.kept_n / diff.w1_n) * 1000) / 1000
        : null,
    };
    seat.thesis = buildThesis(seat);
    seat.metric = fmtProjPair(w1_proj, now_proj);
    seat.sub = (usedProjWeek != null ? (`W${usedProjWeek} proj`) : "proj")
      + (seat.proj_delta != null
        ? (` · ${seat.proj_delta > 0 ? "+" : ""}${seat.proj_delta}`)
        : "")
      + (diff.churn ? (` · ${diff.churn} moves`) : " · stable")
      + " · tap for lineups";
    rows.push(seat);
  }

  rows.sort((a, b) => {
    if ((b.churn || 0) !== (a.churn || 0)) return (b.churn || 0) - (a.churn || 0);
    const da = Math.abs(num(a.proj_delta) || 0);
    const db = Math.abs(num(b.proj_delta) || 0);
    if (db !== da) return db - da;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
  rows.forEach((s, i) => { s.rank = i + 1; });

  return {
    v: ROSTER_CHANGES_BOOK_V,
    league_id: leagueId != null ? String(leagueId) : null,
    as_of: asOf,
    season: season != null ? String(season) : null,
    start_week: num(startWeek) || 1,
    end_week: num(endWeek),
    proj_week: usedProjWeek,
    end_source: usedEndSource,
    n: rows.length,
    rule: {
      note: "Week 1 starters vs current starters, both scored with the same Sleeper projection week. List ranked by roster churn.",
      start: "matchups/1 starters",
      end: usedEndSource === "matchups"
        ? `matchups/${num(endWeek)} starters`
        : "rosters_now.starters",
      proj: usedProjWeek != null
        ? `Sleeper projections week ${usedProjWeek} on both lineups`
        : "no projection week",
    },
    seats: rows,
  };
}
