/**
 * Plain-English "what has to happen" lines for the Playoff odds tile.
 * Exact enumeration of every remaining regular-season result (wins/losses only);
 * ties on wins that straddle the cutoff are decided by total points, which is
 * unknowable until the games end, so they are reported separately as "maybe".
 */

const MAX_GAMES = 10;
const MAX_LITERALS = 4;

function standingWins(seat) {
  return (Number(seat.wins) || 0) + 0.5 * (Number(seat.ties) || 0);
}

export function collectGames(seats, lastRegularWeek) {
  const byKey = new Map();
  for (const s of seats) {
    for (const r of s.remaining || []) {
      const week = Number(r.week);
      if (Number.isFinite(lastRegularWeek) && week > lastRegularWeek) continue;
      const a = Number(s.roster_id);
      const b = Number(r.opp_roster_id);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const key = week + ":" + lo + ":" + hi;
      if (!byKey.has(key)) byKey.set(key, { week, a: lo, b: hi });
    }
  }
  return [...byKey.values()].sort((x, y) => x.week - y.week || x.a - y.a || x.b - y.b);
}

/**
 * For one assignment (bit i set → game i won by `a`), classify a seat:
 * 1 = in regardless of points tiebreaks, 0 = out, 2 = decided by points tiebreak.
 */
function classify(rid, baseWins, games, mask, cutoff, order) {
  const wins = { ...baseWins };
  for (let i = 0; i < games.length; i++) {
    const g = games[i];
    const winner = (mask >> i) & 1 ? g.a : g.b;
    wins[winner] += 1;
  }
  const w = wins[rid];
  let above = 0;
  let tied = 0;
  for (const other of order) {
    if (other === rid) continue;
    const ow = wins[other];
    if (ow > w) above += 1;
    else if (ow === w) tied += 1;
  }
  if (above + tied + 1 <= cutoff) return 1;
  if (above >= cutoff) return 0;
  return 2;
}

function literalText(lit, games, nameOf) {
  const g = games[lit.game];
  const winner = lit.aWins ? g.a : g.b;
  const loser = lit.aWins ? g.b : g.a;
  return nameOf(winner) + " beats " + nameOf(loser);
}

function joinList(parts) {
  if (parts.length <= 1) return parts[0] || "";
  if (parts.length === 2) return parts[0] + " and " + parts[1];
  return parts.slice(0, -1).join(", ") + ", and " + parts[parts.length - 1];
}

/**
 * Greedy prime-implicant cover over game-result literals for the set of
 * assignments `inSet` (a Set of masks) inside the full space of `n` games.
 */
function coverImplicants(inSet, n, rid, games) {
  const total = 1 << n;
  const uncovered = new Set(inSet);
  const found = [];
  const ownIdx = new Set();
  games.forEach((g, i) => {
    if (g.a === rid || g.b === rid) ownIdx.add(i);
  });

  const idxs = [...Array(n).keys()];
  const combos = (arr, k, start = 0, cur = [], out = []) => {
    if (cur.length === k) {
      out.push(cur.slice());
      return out;
    }
    for (let i = start; i < arr.length; i++) {
      cur.push(arr[i]);
      combos(arr, k, i + 1, cur, out);
      cur.pop();
    }
    return out;
  };

  for (let k = 0; k <= Math.min(MAX_LITERALS, n) && uncovered.size; k++) {
    const cands = [];
    for (const idxSet of combos(idxs, k)) {
      let fixedMask = 0;
      for (const i of idxSet) fixedMask |= 1 << i;
      const patterns = 1 << k;
      for (let p = 0; p < patterns; p++) {
        let bits = 0;
        for (let j = 0; j < k; j++) if ((p >> j) & 1) bits |= 1 << idxSet[j];
        let ok = true;
        let hits = 0;
        for (let m = 0; m < total; m++) {
          if ((m & fixedMask) !== bits) continue;
          if (!inSet.has(m)) { ok = false; break; }
          if (uncovered.has(m)) hits += 1;
        }
        if (ok && hits > 0) {
          const own = idxSet.filter((i) => ownIdx.has(i)).length;
          cands.push({ idxSet, bits, hits, own });
        }
      }
    }
    cands.sort((x, y) => y.hits - x.hits || y.own - x.own);
    for (const c of cands) {
      let fixedMask = 0;
      for (const i of c.idxSet) fixedMask |= 1 << i;
      let newly = 0;
      for (const m of uncovered) if ((m & fixedMask) === c.bits) newly += 1;
      if (!newly) continue;
      for (const m of [...uncovered]) if ((m & fixedMask) === c.bits) uncovered.delete(m);
      found.push({
        lits: c.idxSet.map((i) => ({ game: i, aWins: !!((c.bits >> i) & 1) })),
      });
      if (!uncovered.size) break;
    }
  }
  return { found, leftover: uncovered.size };
}

function pathLines(rid, baseWins, games, cutoff, order, nameOf, place) {
  const n = games.length;
  const total = 1 << n;
  const inSet = new Set();
  const maybeSet = new Set();
  let outCount = 0;
  for (let m = 0; m < total; m++) {
    const c = classify(rid, baseWins, games, m, cutoff, order);
    if (c === 1) inSet.add(m);
    else if (c === 2) maybeSet.add(m);
    else outCount += 1;
  }
  if (inSet.size === total) return { status: "clinched", lines: [] };
  if (outCount === total) return { status: "out", lines: [] };
  if (inSet.size === 0 && maybeSet.size === 0) return { status: "out", lines: [] };

  const lines = [];
  const render = (found) => found.map((f) => {
    const own = f.lits.filter((l) => {
      const g = games[l.game];
      return g.a === rid || g.b === rid;
    });
    const rest = f.lits.filter((l) => !own.includes(l));
    const parts = [...own, ...rest].map((l) => literalText(l, games, nameOf));
    return parts.length ? joinList(parts) : "Nothing else needed.";
  });

  if (inSet.size) {
    const { found } = coverImplicants(inSet, n, rid, games);
    const texts = render(found);
    texts.forEach((t) => lines.push({ kind: "path", text: t }));
  }
  if (maybeSet.size) {
    const union = new Set([...inSet, ...maybeSet]);
    const withMaybe = coverImplicants(union, n, rid, games);
    const baseTexts = new Set(lines.map((l) => l.text));
    const mt = render(withMaybe.found).filter((t) => !baseTexts.has(t));
    if (!inSet.size && mt.length) {
      mt.slice(0, 2).forEach((t) => lines.push({ kind: "maybe", text: t }));
    } else if (maybeSet.size) {
      lines.push({
        kind: "tiebreak",
        text: "Other results leave you tied for the last spot, and total points break the tie.",
      });
    }
  }
  return { status: "alive", lines, place };
}

/**
 * @param {Array} seats projected-finish seats
 * @param {{ lastRegularWeek?: number, makeCutoff?: number, byeCutoff?: number }} opts
 */
export function attachPlayoffPaths(seats, opts = {}) {
  const makeCutoff = opts.makeCutoff || 6;
  const byeCutoff = opts.byeCutoff || 2;
  const games = collectGames(seats, opts.lastRegularWeek);
  const nameOf = (rid) => {
    const s = seats.find((x) => Number(x.roster_id) === Number(rid));
    return s ? s.name : "Team " + rid;
  };
  const baseWins = {};
  for (const s of seats) baseWins[Number(s.roster_id)] = standingWins(s);
  const order = seats.map((s) => Number(s.roster_id));

  if (games.length > MAX_GAMES) {
    for (const s of seats) delete s.need;
    return { enumerated: false, games: games.length };
  }

  for (const s of seats) {
    const rid = Number(s.roster_id);
    const make = pathLines(rid, baseWins, games, makeCutoff, order, nameOf, null);
    const bye = pathLines(rid, baseWins, games, byeCutoff, order, nameOf, null);
    s.need = {
      games_left: (s.remaining || []).filter(
        (r) => !Number.isFinite(opts.lastRegularWeek) || Number(r.week) <= opts.lastRegularWeek,
      ).length,
      make: { status: make.status, lines: make.lines },
      bye: { status: bye.status, lines: bye.lines },
    };
  }
  return { enumerated: true, games: games.length };
}
