/**
 * Roster changes — Week 1 roster vs the latest finished week (or now).
 *
 * Diffs Sleeper matchup `players` sets per seat. Ranked by churn
 * (gone + added). Kept / out / in lists carry player names for the detail.
 */

export const ROSTER_CHANGES_BOOK_V = 1;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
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

function resolvePlayer(pid, nflPlayers, nameHints) {
  const id = pidOf(pid);
  const hint = nameHints && nameHints.get(id);
  const name = cleanName(hint) || nameFromNfl(nflPlayers, id) || `Player ${id}`;
  const pos = posFromNfl(nflPlayers, id) || null;
  return { player_id: id, name, pos };
}

function sortPlayers(rows) {
  return (rows || []).slice().sort((a, b) => {
    const pa = String(a.pos || "ZZ");
    const pb = String(b.pos || "ZZ");
    if (pa !== pb) return pa.localeCompare(pb);
    return String(a.name || "").localeCompare(String(b.name || ""))
      || String(a.player_id || "").localeCompare(String(b.player_id || ""));
  });
}

function seatName(uid, nameById, fallback) {
  return cleanName(nameById.get(String(uid)) || fallback || "") || "Seat";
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
    if (b.has(id)) kept.push(resolvePlayer(id, nflPlayers, nameHints));
    else gone.push(resolvePlayer(id, nflPlayers, nameHints));
  }
  for (const id of b) {
    if (!a.has(id)) added.push(resolvePlayer(id, nflPlayers, nameHints));
  }
  return {
    kept: sortPlayers(kept),
    gone: sortPlayers(gone),
    added: sortPlayers(added),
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
  const churn = num(seat && seat.churn) || 0;
  const kept = num(seat && seat.kept_n) || 0;
  const gone = num(seat && seat.gone_n) || 0;
  const added = num(seat && seat.added_n) || 0;
  if (!churn) {
    return `${name} still runs the same ${kept || seat?.w1_n || "—"} from Week 1.`;
  }
  return `${name} turned over ${churn} roster spots since Week 1 — ${gone} out, ${added} in · ${kept} still here.`;
}

/**
 * @param {object} opts
 * @param {Array} opts.w1Matchups - Sleeper matchups for week 1
 * @param {Array} opts.nowMatchups - Sleeper matchups for end week (or [])
 * @param {Array} [opts.rostersNow] - fallback when nowMatchups empty
 * @param {number} opts.startWeek
 * @param {number} opts.endWeek
 * @param {string} [opts.endSource] - matchups | rosters_now
 * @param {string|number} [opts.season]
 * @param {Array} [opts.members]
 * @param {Array} [opts.seats] - raw seats for owner map
 * @param {object} [opts.nflPlayers]
 * @param {Array} [opts.nameHints] - { sleeper_id, name }
 */
export function buildRosterChangesBook(opts = {}) {
  const {
    leagueId = null,
    asOf = new Date().toISOString().slice(0, 10),
    season = null,
    startWeek = 1,
    endWeek = null,
    endSource = "matchups",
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
    // Prefer current-season seat rows when present.
    if (season != null && s.season != null && String(s.season) !== String(season)) continue;
    if (s.owner_id != null) ownerByRoster.set(Number(s.roster_id), String(s.owner_id));
  }
  for (const r of rostersNow || []) {
    if (!r || r.roster_id == null || r.owner_id == null) continue;
    if (season != null && r.season != null && String(r.season) !== String(season)) continue;
    ownerByRoster.set(Number(r.roster_id), String(r.owner_id));
  }

  const w1ByRid = new Map();
  for (const m of w1Matchups || []) {
    if (!m || m.roster_id == null) continue;
    w1ByRid.set(Number(m.roster_id), playerSet(m.players));
  }

  const nowByRid = new Map();
  let usedEndSource = endSource;
  if (Array.isArray(nowMatchups) && nowMatchups.length) {
    for (const m of nowMatchups || []) {
      if (!m || m.roster_id == null) continue;
      nowByRid.set(Number(m.roster_id), playerSet(m.players));
    }
    usedEndSource = "matchups";
  } else {
    for (const r of rostersNow || []) {
      if (!r || r.roster_id == null) continue;
      if (season != null && r.season != null && String(r.season) !== String(season)) continue;
      // Active roster only — match matchup.players (no taxi).
      nowByRid.set(Number(r.roster_id), playerSet(r.players));
    }
    usedEndSource = "rosters_now";
  }

  const rids = new Set([...w1ByRid.keys(), ...nowByRid.keys()]);
  const rows = [];
  for (const rid of rids) {
    const w1 = w1ByRid.get(rid) || new Set();
    const now = nowByRid.get(rid) || new Set();
    if (!w1.size && !now.size) continue;
    const uid = ownerByRoster.get(rid) || null;
    const diff = diffRosterSets([...w1], [...now], nflPlayers, hintMap);
    const name = seatName(uid, nameById, uid ? null : `Roster ${rid}`);
    const seat = {
      key: uid || String(rid),
      user_id: uid,
      roster_id: rid,
      name,
      ...diff,
      start_week: num(startWeek) || 1,
      end_week: num(endWeek),
      end_source: usedEndSource,
      retention: diff.w1_n > 0
        ? Math.round((diff.kept_n / diff.w1_n) * 1000) / 1000
        : null,
    };
    seat.thesis = buildThesis(seat);
    seat.metric = `${diff.churn} moves`;
    seat.sub = `${diff.gone_n} out · ${diff.added_n} in · ${diff.kept_n} kept`;
    rows.push(seat);
  }

  rows.sort((a, b) => {
    if ((b.churn || 0) !== (a.churn || 0)) return (b.churn || 0) - (a.churn || 0);
    if ((b.gone_n || 0) !== (a.gone_n || 0)) return (b.gone_n || 0) - (a.gone_n || 0);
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
    end_source: usedEndSource,
    n: rows.length,
    rule: {
      note: "Week 1 matchup players vs latest finished week (matchup players, else rosters_now). Ranked by churn (out + in).",
      start: "matchups/1 players",
      end: usedEndSource === "matchups"
        ? `matchups/${num(endWeek)} players`
        : "rosters_now.players (no taxi)",
    },
    seats: rows,
  };
}
