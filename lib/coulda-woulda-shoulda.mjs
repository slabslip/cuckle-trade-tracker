/**
 * Coulda woulda shoulda — for any drafted player, who went 2 picks
 * ahead and 2 picks behind in that same draft.
 */

export const COULDA_WOULDA_SHOULDA_BOOK_V = 1;
export const COULDA_WINDOW = 2;

function clean(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function seatName(map, userId) {
  const uid = userId == null ? "" : String(userId);
  if (!uid) return "—";
  return clean(map && map[uid]) || uid;
}

function nameFromHints(hints, playerId, fallback) {
  const pid = String(playerId || "");
  if (!pid) return clean(fallback) || "—";
  for (const h of hints || []) {
    if (!h) continue;
    const id = String(h.sleeper_id || h.player_id || h.id || "");
    if (id === pid && h.name) return clean(h.name);
  }
  return clean(fallback) || ("Player " + pid);
}

function neighborRow(pick, nameByUser, nameHints) {
  if (!pick) return null;
  return {
    pick_no: Number(pick.pick_no) || null,
    round: Number(pick.round) || null,
    player_id: pick.player_id != null ? String(pick.player_id) : null,
    name: nameFromHints(nameHints, pick.player_id, pick.label),
    by: seatName(nameByUser, pick.drafted_by_user_id),
    by_user_id: pick.drafted_by_user_id != null ? String(pick.drafted_by_user_id) : null,
  };
}

/**
 * @param {object} opts
 * @param {Array} opts.draftPicks
 * @param {Array} opts.members
 * @param {Array} [opts.nameHints]
 * @param {string} [opts.leagueId]
 * @param {string} [opts.asOf]
 * @param {number} [opts.window]
 */
export function buildCouldaWouldaShouldaBook(opts) {
  const window = Math.max(1, Number(opts.window) || COULDA_WINDOW);
  const draftPicks = Array.isArray(opts.draftPicks) ? opts.draftPicks : [];
  const nameHints = Array.isArray(opts.nameHints) ? opts.nameHints : [];
  const nameByUser = Object.create(null);
  for (const m of opts.members || []) {
    if (!m || m.user_id == null) continue;
    const nm = clean(m.canonical_name || m.name || m.display_name || m.username);
    if (nm) nameByUser[String(m.user_id)] = nm;
  }

  const bySeason = Object.create(null);
  for (const p of draftPicks) {
    if (!p || p.player_id == null || p.pick_no == null) continue;
    const season = String(p.season || "");
    if (!season) continue;
    if (!bySeason[season]) bySeason[season] = [];
    bySeason[season].push(p);
  }
  for (const season of Object.keys(bySeason)) {
    bySeason[season].sort((a, b) =>
      (Number(a.pick_no) || 0) - (Number(b.pick_no) || 0)
      || String(a.player_id).localeCompare(String(b.player_id)));
  }

  const byPlayer = Object.create(null);
  for (const season of Object.keys(bySeason).sort()) {
    const rows = bySeason[season];
    const byPick = Object.create(null);
    for (const p of rows) byPick[Number(p.pick_no)] = p;
    for (const p of rows) {
      const pid = String(p.player_id);
      const pickNo = Number(p.pick_no);
      if (!Number.isFinite(pickNo)) continue;
      const ahead = [];
      const behind = [];
      for (let d = window; d >= 1; d -= 1) {
        const prev = byPick[pickNo - d];
        if (prev) ahead.push(neighborRow(prev, nameByUser, nameHints));
      }
      for (let d = 1; d <= window; d += 1) {
        const next = byPick[pickNo + d];
        if (next) behind.push(neighborRow(next, nameByUser, nameHints));
      }
      if (!byPlayer[pid]) {
        byPlayer[pid] = {
          key: pid,
          player_id: pid,
          name: nameFromHints(nameHints, pid, p.label),
          seasons: [],
        };
      } else if (p.label && byPlayer[pid].name.startsWith("Player ")) {
        byPlayer[pid].name = nameFromHints(nameHints, pid, p.label);
      }
      byPlayer[pid].seasons.push({
        season,
        pick_no: pickNo,
        round: Number(p.round) || null,
        by: seatName(nameByUser, p.drafted_by_user_id),
        by_user_id: p.drafted_by_user_id != null ? String(p.drafted_by_user_id) : null,
        ahead: ahead.filter(Boolean),
        behind: behind.filter(Boolean),
      });
    }
  }

  const players = Object.values(byPlayer)
    .map((p) => {
      p.seasons.sort((a, b) => String(b.season).localeCompare(String(a.season))
        || (Number(a.pick_no) || 0) - (Number(b.pick_no) || 0));
      p.n_drafts = p.seasons.length;
      p.latest_season = p.seasons[0] ? p.seasons[0].season : null;
      p.latest_pick = p.seasons[0] ? p.seasons[0].pick_no : null;
      return p;
    })
    .sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""))
      || String(a.player_id).localeCompare(String(b.player_id)));

  return {
    v: COULDA_WOULDA_SHOULDA_BOOK_V,
    as_of: opts.asOf || new Date().toISOString().slice(0, 10),
    league_id: opts.leagueId != null ? String(opts.leagueId) : null,
    window,
    rule: {
      ahead: window,
      behind: window,
      note: "Search a drafted player. Ahead = earlier picks (pick_no − N). Behind = later picks (pick_no + N).",
    },
    players,
    n_players: players.length,
  };
}
