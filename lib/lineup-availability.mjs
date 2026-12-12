/**
 * Lineup availability for in-week projections: NFL game state per team, who is
 * unavailable (Out / IR / bye / no team), and which healthy bench player a
 * manager would realistically slot in before kickoff.
 */

const NON_LINEUP_SLOTS = new Set(["BN", "IR", "TAXI", "RESERVE"]);

const SLOT_ELIGIBLE = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  K: ["K"],
  DEF: ["DEF"],
  FLEX: ["RB", "WR", "TE"],
  REC_FLEX: ["WR", "TE"],
  WRRB_FLEX: ["WR", "RB"],
  WRRB_WRT: ["WR", "RB", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

const OUT_STATUSES = new Set(["Out", "IR", "PUP", "Sus", "NA", "COV", "DNR"]);

/** Starting slots in Sleeper order (bench / IR / taxi stripped). */
export function lineupSlots(rosterPositions) {
  return (rosterPositions || []).filter((p) => !NON_LINEUP_SLOTS.has(String(p)));
}

export function slotAccepts(slot, position) {
  const pos = String(position || "").toUpperCase();
  const ok = SLOT_ELIGIBLE[String(slot)];
  return Array.isArray(ok) ? ok.includes(pos) : false;
}

export function playerPosition(player) {
  if (!player) return "";
  return String(
    player.position || (player.fantasy_positions && player.fantasy_positions[0]) || "",
  ).toUpperCase();
}

/**
 * Team → NFL game status for one week. Teams absent from a week that has
 * games are on bye. Returns null when the schedule is unknown.
 * @param {Array<{week:number,status:string,home:string,away:string}>} games
 */
export function gameStateByTeam(games, week) {
  const rows = (games || []).filter((g) => Number(g && g.week) === Number(week));
  if (!rows.length) return null;
  const by = Object.create(null);
  for (const g of rows) {
    const status = String(g.status || "pre_game");
    if (g.home) by[g.home] = status;
    if (g.away) by[g.away] = status;
  }
  return by;
}

/** complete | in_progress | pre_game | bye | unknown */
export function teamGameState(gameByTeam, player) {
  if (!gameByTeam) return "unknown";
  const team = player && player.team;
  if (!team) return "bye";
  const s = gameByTeam[team];
  if (!s) return "bye";
  if (s === "complete") return "complete";
  if (s === "in_progress") return "in_progress";
  return "pre_game";
}

export function playerUnavailable(player) {
  if (!player) return false;
  if (player.injury_status && OUT_STATUSES.has(String(player.injury_status))) return true;
  return false;
}

/**
 * Resolve one roster's set lineup into expected points for the week.
 * - Played / finished games lock at live points.
 * - In-progress games: live points + whatever projection is still unscored.
 * - Unavailable starters (Out, IR, bye, no team) that have not played are
 *   replaced by the best healthy, unplayed bench player the slot accepts.
 * - Starters no longer on the roster (traded away) stay zero until the manager
 *   resets the lineup.
 *
 * @param {object} row — Sleeper matchup row { starters, players, players_points }
 * @param {object} ctx — { slots, players, gameByTeam, ownedSet, projByPid, statsByPid,
 *   requireOwned, stashByRid } — stashByRid: roster_id → Set of IR/taxi ids that
 *   cannot be slotted as bench replacements
 */
export function resolveLineup(row, ctx) {
  const starters = (row && row.starters) || [];
  const pp = (row && row.players_points) || {};
  const slots = ctx.slots || [];
  const players = ctx.players || {};
  const projBy = ctx.projByPid || {};
  const statsBy = ctx.statsByPid || {};
  const owned = ctx.ownedSet instanceof Set
    ? ctx.ownedSet
    : new Set(((row && row.players) || []).map(String));
  const requireOwned = ctx.requireOwned !== false;

  const projOf = (id) => Math.max(0, Number(projBy[id] ?? projBy[String(id)]) || 0);
  const liveOf = (id) => {
    const n = Number(pp[String(id)]);
    return Number.isFinite(n) ? n : 0;
  };
  const hasStats = (id) => {
    const st = statsBy[String(id)];
    return Number(st?.stats?.gp || st?.stats?.gms_active || 0) >= 1;
  };

  const lines = starters.map((raw, i) => {
    const id = String(raw);
    const slot = slots[i] || "FLEX";
    const empty = !id || id === "0";
    const player = empty ? null : (players[id] || null);
    let state = "hole";
    let played = false;
    if (!empty) {
      const g = teamGameState(ctx.gameByTeam, player);
      if (g === "complete") { state = "done"; played = true; }
      else if (g === "in_progress") { state = "live"; played = true; }
      else if (g === "pre_game") state = "pending";
      else if (g === "bye") state = "bye";
      else if (hasStats(id) || liveOf(id) !== 0) { state = "done"; played = true; }
      else state = "pending";
    }
    // Traded-away starters that have not played score for nobody until reset.
    const ghost = !empty && requireOwned && !owned.has(id) && !played;
    if (ghost) state = "hole";
    return {
      slot, player_id: empty ? "0" : id, state, hole: empty || ghost,
      live: empty || ghost ? 0 : liveOf(id),
      proj: empty || ghost ? 0 : projOf(id),
      sub_for: null,
    };
  });

  const inStarters = new Set(lines.map((l) => l.player_id));
  const bench = [];
  const stash = (ctx.stashByRid && row && ctx.stashByRid[row.roster_id]) || null;
  for (const raw of owned) {
    const id = String(raw);
    if (!id || id === "0" || inStarters.has(id)) continue;
    if (stash && stash.has(id)) continue;
    const p = players[id];
    if (!p || playerUnavailable(p)) continue;
    const g = teamGameState(ctx.gameByTeam, p);
    if (g === "bye" || g === "complete" || g === "in_progress") continue;
    const pr = projOf(id);
    if (!(pr > 0)) continue;
    bench.push({ id, pos: playerPosition(p), proj: pr });
  }
  bench.sort((a, b) => b.proj - a.proj);

  const needs = [];
  lines.forEach((l, i) => {
    if (l.hole) return;
    if (l.state !== "pending" && l.state !== "bye") return;
    const p = players[l.player_id];
    if (l.state === "bye" || playerUnavailable(p)) needs.push(i);
  });
  // Tightest slots first so a flex does not steal the only RB.
  needs.sort((a, b) => (SLOT_ELIGIBLE[lines[a].slot]?.length || 9)
    - (SLOT_ELIGIBLE[lines[b].slot]?.length || 9));
  const used = new Set();
  for (const i of needs) {
    const l = lines[i];
    const pick = bench.find((b) => !used.has(b.id) && slotAccepts(l.slot, b.pos));
    if (!pick) {
      l.proj = 0;
      l.state = "none";
      continue;
    }
    used.add(pick.id);
    l.sub_for = l.player_id;
    l.player_id = pick.id;
    l.proj = pick.proj;
    l.live = 0;
    l.state = "pending";
  }

  for (const l of lines) {
    if (l.hole || l.state === "none" || l.state === "bye") {
      l.rem = 0;
      l.expected = l.live;
    } else if (l.state === "done") {
      l.rem = 0;
      l.expected = l.live;
    } else if (l.state === "live") {
      l.rem = Math.max(0, l.proj - l.live);
      l.expected = l.live + l.rem;
    } else {
      l.rem = l.proj;
      l.expected = l.live + l.rem;
    }
  }
  return lines;
}

export function summarizeLineup(lines) {
  let rem = 0;
  let expected = 0;
  let holes = 0;
  const subs = [];
  const pending = [];
  const outNoSub = [];
  for (const l of lines) {
    rem += l.rem;
    expected += l.expected;
    if (l.hole) holes += 1;
    if (l.sub_for) subs.push({ out: l.sub_for, in: l.player_id, proj: Math.round(l.proj * 100) / 100 });
    if (l.state === "none") outNoSub.push(l.player_id);
    if ((l.state === "pending" || l.state === "live") && l.rem > 0) {
      pending.push({ player_id: l.player_id, proj: Math.round(l.rem * 100) / 100 });
    }
  }
  return {
    rem_mu: Math.round(rem * 100) / 100,
    mu: Math.round(expected * 100) / 100,
    holes,
    subs,
    out_no_sub: outNoSub,
    pending,
  };
}
