/**
 * Sleeper-style "clinches with" scenarios for the Playoff odds tile, each with
 * the odds that it actually happens this week.
 *
 * Only built when exactly one regular-season week is left. A scenario is a
 * conjunction of small conditions (win, another team's loss, outscore / stay
 * ahead of a team in total points). It is listed only when it GUARANTEES the
 * goal (top-N finish) under every other result — verified exactly, treating
 * every total-points comparison as free so the claim is never optimistic.
 * Odds come from simulating this week's scores (live score + remaining mean).
 */
import { mulberry32, sampleNormal } from "./projected-finish-mc.mjs";
import { remainingSd, slateProjSd } from "./live-matchup-progress.mjs";

const SIMS = 40000;
const MAX_ATOMS = 4;
const MAX_ROWS = 8;

function standingWins(s) {
  return (Number(s.wins) || 0) + 0.5 * (Number(s.ties) || 0);
}

function popcount(x) {
  let c = 0;
  while (x) { x &= x - 1; c += 1; }
  return c;
}

function pairKey(a, b, week) {
  const lo = Math.min(Number(a), Number(b));
  const hi = Math.max(Number(a), Number(b));
  return week + ":" + lo + ":" + hi;
}

function scoreSamplers(book, games) {
  const live = new Map();
  for (const p of book.live_pairs || []) live.set(pairKey(p.a, p.b, p.week), p);
  const slate = new Map();
  for (const p of book.pair_projections || []) slate.set(pairKey(p.a, p.b, p.week), p);
  const out = [];
  for (const g of games) {
    const k = pairKey(g.a, g.b, g.week);
    const lp = live.get(k);
    const sp = slate.get(k);
    if (lp) {
      const sideA = Number(lp.a) === g.a;
      const la = Number(sideA ? lp.live_a : lp.live_b) || 0;
      const lb = Number(sideA ? lp.live_b : lp.live_a) || 0;
      const ra = Number(sideA ? lp.rem_mu_a : lp.rem_mu_b) || 0;
      const rb = Number(sideA ? lp.rem_mu_b : lp.rem_mu_a) || 0;
      out.push((rng) => [
        la + (ra > 0 ? sampleNormal(ra, remainingSd(ra), rng) : 0),
        lb + (rb > 0 ? sampleNormal(rb, remainingSd(rb), rng) : 0),
      ]);
    } else if (sp) {
      const sideA = Number(sp.a) === g.a;
      const ma = Number(sideA ? sp.mu_a : sp.mu_b) || 0;
      const mb = Number(sideA ? sp.mu_b : sp.mu_a) || 0;
      out.push((rng) => [
        sampleNormal(ma, slateProjSd(ma), rng),
        sampleNormal(mb, slateProjSd(mb), rng),
      ]);
    } else {
      return null;
    }
  }
  return out;
}

function fmtMargin(x) {
  return (Math.round(x * 100) / 100 + 0.01).toFixed(2);
}

/**
 * @returns {{ enumerated: boolean }} and writes seat.scenarios on each seat.
 */
export function attachPlayoffScenarios(book, opts = {}) {
  const seats = book.seats || [];
  const lastRegularWeek = opts.lastRegularWeek;
  const makeCutoff = opts.makeCutoff || 6;
  const byeCutoff = opts.byeCutoff || 2;
  for (const s of seats) delete s.scenarios;

  const games = [];
  const weeks = new Set();
  const seen = new Set();
  for (const s of seats) {
    for (const r of s.remaining || []) {
      const week = Number(r.week);
      if (Number.isFinite(lastRegularWeek) && week > lastRegularWeek) continue;
      weeks.add(week);
      const a = Math.min(Number(s.roster_id), Number(r.opp_roster_id));
      const b = Math.max(Number(s.roster_id), Number(r.opp_roster_id));
      const k = pairKey(a, b, week);
      if (seen.has(k)) continue;
      seen.add(k);
      games.push({ a, b, week });
    }
  }
  if (weeks.size !== 1 || !games.length || games.length > 8) return { enumerated: false };
  games.sort((x, y) => x.a - y.a);
  const gameN = games.length;
  const samplers = scoreSamplers(book, games);
  if (!samplers) return { enumerated: false };

  const rids = seats.map((s) => Number(s.roster_id));
  const idxOf = new Map(rids.map((r, i) => [r, i]));
  const nameOf = (rid) => seats[idxOf.get(Number(rid))].name;
  const baseWins = rids.map((r, i) => standingWins(seats[i]));
  const basePf = seats.map((s) => Number(s.pf) || 0);
  const nTeams = rids.length;

  // Simulated week: game-result mask + week score per team.
  const rng = mulberry32(20261214);
  const simG = new Int32Array(SIMS);
  const simScore = new Float64Array(SIMS * nTeams);
  for (let i = 0; i < SIMS; i++) {
    let mask = 0;
    for (let gi = 0; gi < gameN; gi++) {
      const [sa, sb] = samplers[gi](rng);
      simScore[i * nTeams + idxOf.get(games[gi].a)] = sa;
      simScore[i * nTeams + idxOf.get(games[gi].b)] = sb;
      if (sa >= sb) mask |= 1 << gi;
    }
    simG[i] = mask;
  }

  for (const s of seats) {
    const me = idxOf.get(Number(s.roster_id));
    const need = s.need || {};
    let goal = null;
    let cutoff = 0;
    if (need.make && need.make.status === "alive") { goal = "playoffs"; cutoff = makeCutoff; }
    else if (need.make && need.make.status === "clinched" && need.bye && need.bye.status === "alive") {
      goal = "bye"; cutoff = byeCutoff;
    }
    if (!goal) continue;

    const ownGame = games.findIndex((g) => g.a === Number(s.roster_id) || g.b === Number(s.roster_id));

    // Per game-mask: teams tied with me on wins, and spare room above me.
    const tiedMask = new Int32Array(1 << gameN);
    const slack = new Int32Array(1 << gameN);
    for (let m = 0; m < (1 << gameN); m++) {
      const w = baseWins.slice();
      for (let gi = 0; gi < gameN; gi++) {
        w[idxOf.get((m >> gi) & 1 ? games[gi].a : games[gi].b)] += 1;
      }
      let above = 0;
      let tied = 0;
      for (let t = 0; t < nTeams; t++) {
        if (t === me) continue;
        if (w[t] > w[me]) above += 1;
        else if (w[t] === w[me]) tied |= 1 << t;
      }
      tiedMask[m] = tied;
      slack[m] = cutoff - 1 - above;
    }

    // Atom pool: game results and points-ahead comparisons.
    const atoms = [];
    for (let gi = 0; gi < gameN; gi++) {
      for (const aWins of [true, false]) {
        const g = games[gi];
        const winner = aWins ? g.a : g.b;
        const loser = aWins ? g.b : g.a;
        if (gi === ownGame) {
          if (winner !== Number(s.roster_id)) continue;
          atoms.push({ kind: "win", game: gi, aWins, text: "Win", order: 0 });
        } else {
          atoms.push({ kind: "loss", game: gi, aWins, text: nameOf(loser) + " loss", order: 1 });
        }
      }
    }
    for (let t = 0; t < nTeams; t++) {
      if (t === me) continue;
      const lead = basePf[me] - basePf[t];
      atoms.push({
        kind: "pts",
        team: t,
        lead,
        text: lead > 0
          ? "Stay ahead of " + nameOf(rids[t]) + " in total points (lead: " + lead.toFixed(2) + ")"
          : "Outscore " + nameOf(rids[t]) + " by " + fmtMargin(-lead) + "+ this week",
        order: 2,
      });
    }

    const valid = [];
    const holds = (set) => {
      let gMask = 0;
      let gVal = 0;
      let ahead = 0;
      for (const a of set) {
        if (a.kind === "pts") ahead |= 1 << a.team;
        else { gMask |= 1 << a.game; if (a.aWins) gVal |= 1 << a.game; }
      }
      for (let m = 0; m < (1 << gameN); m++) {
        if ((m & gMask) !== gVal) continue;
        const free = tiedMask[m] & ~ahead;
        if (popcount(free) > slack[m]) return null;
      }
      return { gMask, gVal, ahead };
    };
    const isSubset = (sub, set) => sub.every((a) => set.includes(a));
    const search = (start, cur) => {
      if (cur.length) {
        if (valid.some((v) => isSubset(v.set, cur))) return;
        const h = holds(cur);
        if (h) {
          valid.push({ set: cur.slice(), ...h });
          return;
        }
      }
      if (cur.length >= MAX_ATOMS) return;
      for (let i = start; i < atoms.length; i++) {
        const a = atoms[i];
        if (a.kind !== "pts" && cur.some((c) => c.kind !== "pts" && c.game === a.game)) continue;
        cur.push(a);
        search(i + 1, cur);
        cur.pop();
      }
    };
    search(0, []);
    for (let i = valid.length - 1; i >= 0; i--) {
      if (valid.some((o, j) => j !== i && o.set.length < valid[i].set.length && isSubset(o.set, valid[i].set))) {
        valid.splice(i, 1);
      }
    }

    const rows = [];
    for (const v of valid) {
      let hit = 0;
      for (let i = 0; i < SIMS; i++) {
        if ((simG[i] & v.gMask) !== v.gVal) continue;
        let ok = true;
        for (let t = 0; t < nTeams && ok; t++) {
          if (!((v.ahead >> t) & 1)) continue;
          if (basePf[me] + simScore[i * nTeams + me] <= basePf[t] + simScore[i * nTeams + t]) ok = false;
        }
        if (ok) hit += 1;
      }
      const p = hit / SIMS;
      rows.push({
        p: Math.round(p * 10000) / 10000,
        atoms: v.set
          .slice()
          .sort((x, y) => x.order - y.order)
          .map((a) => ({ k: a.kind, t: a.text })),
      });
    }
    rows.sort((x, y) => y.p - x.p || x.atoms.length - y.atoms.length);
    s.scenarios = { goal, rows: rows.slice(0, MAX_ROWS), sims: SIMS };
  }
  return { enumerated: true };
}
