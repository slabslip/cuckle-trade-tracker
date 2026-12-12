/**
 * Mid-week / in-flight matchup progress for Monte Carlo.
 *
 * When NFL week > Sleeper last_scored_leg, do not treat live points as final
 * W/L for every game. Lock matchups whose starters have already played; keep
 * the rest in the sim as live_points + yet-to-play projection residual.
 *
 * Upcoming (unscored) weeks: score the set starter slate, but only count
 * players still on that roster — a mid-week trade that leaves a ghost starter
 * on the old team zeros that slot until the manager resets the lineup.
 */

import { resolveLineup, summarizeLineup } from "./lineup-availability.mjs";

/** @param {object|null|undefined} statsRow — Sleeper /stats/nfl week row */
export function starterHasPlayed(statsRow, livePts) {
  const gp = Number(statsRow?.stats?.gp || statsRow?.stats?.gms_active || 0);
  if (gp >= 1) return true;
  // Points on the board without a stats row still count as played (a negative
  // game is still a game).
  return (Number(livePts) || 0) !== 0;
}

/**
 * Expected points still coming for a roster's set starters.
 * Starters with gp/live points are locked at their current matchup total.
 */
export function starterRemainingMu(row, statsByPid, projByPid, ctx) {
  if (ctx) {
    const lines = resolveLineup(row, {
      ...ctx, statsByPid, projByPid, requireOwned: true,
    });
    const sum = summarizeLineup(lines);
    return {
      rem_mu: sum.rem_mu,
      pending: sum.pending,
      subs: sum.subs,
      out_no_sub: sum.out_no_sub,
    };
  }
  let rem = 0;
  const pending = [];
  const starters = row?.starters || [];
  const pp = row?.players_points || {};
  for (const id of starters) {
    const key = String(id);
    const livePts = Number(pp[key]);
    const st = statsByPid?.[key] || statsByPid?.[id] || null;
    if (starterHasPlayed(st, livePts)) continue;
    const pr = Math.max(0, Number(projByPid?.[key] ?? projByPid?.[id]) || 0);
    rem += pr;
    pending.push({ player_id: key, proj: Math.round(pr * 100) / 100 });
  }
  return { rem_mu: Math.round(rem * 100) / 100, pending };
}

/** Residual SD for yet-to-play mass (fantasy scoring noise). */
export function remainingSd(remMu) {
  const mu = Math.max(0, Number(remMu) || 0);
  if (mu <= 0) return 0;
  return Math.round(Math.max(6, mu * 0.22) * 10) / 10;
}

/** SD around a full-week slate projection (pre-kickoff H2H). */
export function slateProjSd(mu) {
  const m = Math.max(0, Number(mu) || 0);
  if (m <= 0) return 18;
  return Math.round(Math.max(18, m * 0.22) * 10) / 10;
}

/**
 * Project a roster's set starters for an upcoming week.
 * Players no longer on the roster (traded away / dropped) contribute 0 —
 * Sleeper often leaves the old id in the starter slot until the manager acts.
 */
export function scoreSetStartersOwned(row, ownedSet, projByPid, ctx) {
  if (ctx) {
    const lines = resolveLineup(row, {
      ...ctx, ownedSet, projByPid, requireOwned: true,
    });
    const sum = summarizeLineup(lines);
    return {
      mu: sum.mu,
      holes: sum.holes,
      subs: sum.subs,
      out_no_sub: sum.out_no_sub,
      detail: lines.map((l) => ({
        player_id: l.player_id, owned: !l.hole, proj: Math.round(l.expected * 100) / 100,
      })),
    };
  }
  let mu = 0;
  let holes = 0;
  const detail = [];
  const owned = ownedSet instanceof Set ? ownedSet : new Set(ownedSet || []);
  for (const id of row?.starters || []) {
    const key = String(id);
    if (!key || key === "0" || !owned.has(key)) {
      holes += 1;
      detail.push({ player_id: key || "0", owned: false, proj: 0 });
      continue;
    }
    const pr = Math.max(0, Number(projByPid?.[key] ?? projByPid?.[id]) || 0);
    mu += pr;
    detail.push({
      player_id: key,
      owned: true,
      proj: Math.round(pr * 100) / 100,
    });
  }
  return {
    mu: Math.round(mu * 100) / 100,
    holes,
    detail,
  };
}

/**
 * Upcoming-week H2H means from set lineups + current ownership.
 * @returns {Array<object>} pair rows with mu_a/mu_b for MC
 */
export function buildSlatePairProjections(matchups, rosters, projByPid, week, ctx) {
  const owned = Object.create(null);
  for (const r of rosters || []) {
    const rid = Number(r.roster_id);
    if (!Number.isFinite(rid)) continue;
    owned[rid] = new Set((r.players || []).map(String).filter((id) => id && id !== "0"));
  }
  const byM = new Map();
  for (const row of matchups || []) {
    if (row == null || row.matchup_id == null) continue;
    if (!byM.has(row.matchup_id)) byM.set(row.matchup_id, []);
    byM.get(row.matchup_id).push(row);
  }
  const out = [];
  for (const [, group] of byM) {
    if (group.length < 2) continue;
    const a = group[0];
    const b = group[1];
    const ra = Number(a.roster_id);
    const rb = Number(b.roster_id);
    if (!Number.isFinite(ra) || !Number.isFinite(rb)) continue;
    const sa = scoreSetStartersOwned(a, owned[ra] || new Set(), projByPid, ctx);
    const sb = scoreSetStartersOwned(b, owned[rb] || new Set(), projByPid, ctx);
    out.push({
      a: ra,
      b: rb,
      week: Number(week) || null,
      mu_a: sa.mu,
      mu_b: sb.mu,
      sd_a: slateProjSd(sa.mu),
      sd_b: slateProjSd(sb.mu),
      holes_a: sa.holes,
      holes_b: sb.holes,
      ...(ctx ? { subs_a: sa.subs, subs_b: sb.subs } : {}),
      source: "set_starters_owned",
    });
  }
  return out.sort((x, y) => (x.a - y.a) || (x.b - y.b));
}

/**
 * Pair live matchups into MC-ready states.
 * @returns {Array<object>}
 */
export function buildLivePairStates(matchups, statsByPid, projByPid, week, ctx) {
  const byM = new Map();
  for (const row of matchups || []) {
    if (row == null || row.matchup_id == null) continue;
    if (!byM.has(row.matchup_id)) byM.set(row.matchup_id, []);
    byM.get(row.matchup_id).push(row);
  }
  const out = [];
  for (const [, group] of byM) {
    if (group.length < 2) continue;
    const a = group[0];
    const b = group[1];
    const ra = starterRemainingMu(a, statsByPid, projByPid, ctx);
    const rb = starterRemainingMu(b, statsByPid, projByPid, ctx);
    const liveA = Number(a.points) || 0;
    const liveB = Number(b.points) || 0;
    const locked = ra.rem_mu < 0.5 && rb.rem_mu < 0.5;
    out.push({
      a: Number(a.roster_id),
      b: Number(b.roster_id),
      week: Number(week) || null,
      live_a: liveA,
      live_b: liveB,
      rem_mu_a: ra.rem_mu,
      rem_mu_b: rb.rem_mu,
      rem_sd_a: remainingSd(ra.rem_mu),
      rem_sd_b: remainingSd(rb.rem_mu),
      pending_a: ra.pending,
      pending_b: rb.pending,
      ...(ctx ? { subs_a: ra.subs, subs_b: rb.subs } : {}),
      locked,
    });
  }
  return out.sort((x, y) => (x.a - y.a) || (x.b - y.b));
}

/**
 * Index live pair states for MC lookup: week|lo|hi → state.
 */
export function indexLivePairStates(states) {
  const map = Object.create(null);
  for (const s of states || []) {
    const lo = Math.min(Number(s.a), Number(s.b));
    const hi = Math.max(Number(s.a), Number(s.b));
    const w = s.week != null ? Number(s.week) : "";
    map[`${w}|${lo}|${hi}`] = s;
  }
  return map;
}

export function lookupLivePair(index, a, b, week) {
  if (!index) return null;
  const lo = Math.min(Number(a), Number(b));
  const hi = Math.max(Number(a), Number(b));
  const w = week != null ? Number(week) : "";
  return index[`${w}|${lo}|${hi}`] || index[`|${lo}|${hi}`] || null;
}

/**
 * Apply in-flight week to official rosters:
 * - Only locked matchups (no yet-to-play left) add PF/PA, W/L, and week points;
 *   open ones are simulated as live score + yet-to-play residual
 */
export function applyInFlightWeekResults(rosters, matchups, liveStates) {
  const byRid = Object.fromEntries(
    (rosters || []).map((r) => [Number(r.roster_id), structuredClone(r)]),
  );
  const stateByPair = indexLivePairStates(liveStates || []);
  const byM = new Map();
  for (const row of matchups || []) {
    if (row == null || row.matchup_id == null) continue;
    if (!byM.has(row.matchup_id)) byM.set(row.matchup_id, []);
    byM.get(row.matchup_id).push(row);
  }
  const livePtsByRid = Object.create(null);
  const week = liveStates && liveStates[0] ? liveStates[0].week : null;

  function fptsOf(settings) {
    const s = settings || {};
    const pf = (Number(s.fpts) || 0) + (Number(s.fpts_decimal) || 0) / 100;
    const pa = (Number(s.fpts_against) || 0)
      + (Number(s.fpts_against_decimal) || 0) / 100;
    return { pf, pa };
  }

  function writeFpts(settings, pf, pa) {
    settings.fpts = Math.floor(pf);
    settings.fpts_decimal = Math.round((pf - Math.floor(pf)) * 100);
    settings.fpts_against = Math.floor(pa);
    settings.fpts_against_decimal = Math.round((pa - Math.floor(pa)) * 100);
  }

  for (const [, group] of byM) {
    if (group.length < 2) continue;
    const a = group[0];
    const b = group[1];
    const ap = Number(a.points) || 0;
    const bp = Number(b.points) || 0;
    const st = lookupLivePair(stateByPair, a.roster_id, b.roster_id, week);
    const locked = st ? st.locked : (ap > 0 || bp > 0);
    // Partial-week scores are not a finished game: keep them out of form,
    // trend and league score history until the matchup is locked.
    if (locked) {
      livePtsByRid[Number(a.roster_id)] = ap;
      livePtsByRid[Number(b.roster_id)] = bp;
    }
    const A = byRid[Number(a.roster_id)];
    const B = byRid[Number(b.roster_id)];
    if (!A || !B) continue;
    const as = A.settings || (A.settings = {});
    const bs = B.settings || (B.settings = {});
    // Open matchups stay out of PF/PA: the sim adds their full-week score.
    if (!locked) continue;
    const aBase = fptsOf(as);
    const bBase = fptsOf(bs);
    writeFpts(as, aBase.pf + ap, aBase.pa + bp);
    writeFpts(bs, bBase.pf + bp, bBase.pa + ap);
    if (ap > bp) {
      as.wins = (as.wins || 0) + 1;
      bs.losses = (bs.losses || 0) + 1;
    } else if (bp > ap) {
      bs.wins = (bs.wins || 0) + 1;
      as.losses = (as.losses || 0) + 1;
    } else {
      as.ties = (as.ties || 0) + 1;
      bs.ties = (bs.ties || 0) + 1;
    }
  }

  return { rosters: Object.values(byRid), livePtsByRid };
}
