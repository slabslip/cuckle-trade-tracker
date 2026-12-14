#!/usr/bin/env node
/**
 * Where does a rookie-TE TD bet have an edge?
 *
 *   node scripts/analyze-rookie-te-edge.mjs [season]
 *
 * Builds every TE game this season from Sleeper weekly stats, measures how
 * often a TE scores (anytime / first TD of the game) by snap-share bucket,
 * and walk-forwards a rule that only bets when a TE's expected share puts the
 * bet above break-even at the posted price.
 */
import fs from "node:fs";
import { DATA, loadNflPlayers, sleeperGet } from "../lib.mjs";

const SEASON = process.argv[2] || "2026";
const players = await loadNflPlayers();
const sched = (await (await fetch(`https://api.sleeper.app/schedule/nfl/regular/${SEASON}`)).json())
  .filter((g) => g.status === "complete");
const weeks = [...new Set(sched.map((g) => g.week))].sort((a, b) => a - b);

const rows = [];
for (const w of weeks) {
  const st = (await sleeperGet(`/stats/nfl/regular/${SEASON}/${w}`)) || {};
  for (const [pid, s] of Object.entries(st)) {
    const p = players[pid];
    if (!p || p.position !== "TE" || !(Number(s.off_snp) > 0) || !(Number(s.tm_off_snp) > 0)) continue;
    rows.push({
      pid, name: p.full_name, rookie: p.years_exp === 0, week: w,
      share: s.off_snp / s.tm_off_snp,
      tgt: Number(s.rec_tgt) || 0, rz: Number(s.rec_rz_tgt) || 0,
      any: Number(s.anytime_tds) > 0 ? 1 : 0, first: Number(s.first_td) > 0 ? 1 : 0,
    });
  }
}

const BUCKETS = [[0, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 1.01]];
const bucketOf = (x) => BUCKETS.findIndex(([lo, hi]) => x >= lo && x < hi);
const rate = (rs, k) => (rs.length ? rs.reduce((a, r) => a + r[k], 0) / rs.length : 0);
const fairMult = (p) => (p > 0 ? (1 - p) / p : Infinity);

const buckets = BUCKETS.map(([lo, hi], i) => {
  const all = rows.filter((r) => bucketOf(r.share) === i);
  const rk = all.filter((r) => r.rookie);
  return {
    range: `${lo * 100}-${Math.min(hi, 1) * 100}%`,
    all: { games: all.length, any: rate(all, "any"), first: rate(all, "first"), tgt: rate(all, "tgt") },
    rookies: { games: rk.length, any: rate(rk, "any"), first: rate(rk, "first") },
  };
});
for (const b of buckets) {
  b.all.fair_any_mult = fairMult(b.all.any);
  b.all.fair_first_mult = fairMult(b.all.first);
}

const priorRate = (upToWeek, bucket, k) => {
  const rs = rows.filter((r) => r.week < upToWeek && bucketOf(r.share) === bucket);
  return rs.length >= 30 ? rate(rs, k) : null;
};

const ANY_STAKE = 40, FIRST_STAKE = 29;
const walk = (anyMult, firstMult, edge, minWeek = 4) => {
  const out = { bets: 0, anyHits: 0, firstHits: 0, net: 0, wagered: 0, kellyNet: 0 };
  for (const r of rows.filter((x) => x.rookie && x.week >= minWeek)) {
    const prev = rows.filter((x) => x.pid === r.pid && x.week < r.week).slice(-3);
    if (prev.length < 1) continue;
    const exp = prev.reduce((a, x) => a + x.share, 0) / prev.length;
    const b = bucketOf(exp);
    const pAny = priorRate(r.week, b, "any");
    const pFirst = priorRate(r.week, b, "first");
    if (pAny == null) continue;
    const evAny = pAny * (anyMult + 1);
    const evFirst = pFirst * (firstMult + 1);
    let bet = 0;
    if (evAny >= 1 + edge) {
      out.net += r.any ? ANY_STAKE * anyMult : -ANY_STAKE; out.wagered += ANY_STAKE; out.anyHits += r.any; bet = 1;
    }
    if (evFirst >= 1 + edge) {
      out.net += r.first ? FIRST_STAKE * firstMult : -FIRST_STAKE; out.wagered += FIRST_STAKE; out.firstHits += r.first; bet = 1;
    }
    out.bets += bet;
  }
  return out;
};

const grid = [];
for (const anyMult of [3, 4, 5, 6, 8]) {
  for (const firstMult of [15, 22, 30, 40]) {
    grid.push({ anyMult, firstMult, ...walk(anyMult, firstMult, 0), roi: null });
  }
}
for (const g of grid) g.roi = g.wagered ? g.net / g.wagered : 0;

const perPlayer = Object.values(
  rows.filter((r) => r.rookie).reduce((a, r) => {
    const o = (a[r.pid] ||= { name: r.name, games: 0, share: 0, tgt: 0, rz: 0, any: 0, first: 0 });
    o.games++; o.share += r.share; o.tgt += r.tgt; o.rz += r.rz; o.any += r.any; o.first += r.first;
    return a;
  }, {}),
).map((o) => ({ ...o, share: o.share / o.games, any_rate: o.any / o.games }))
  .filter((o) => o.games >= 5).sort((a, b) => b.share - a.share);

const result = { season: SEASON, te_games: rows.length, rookie_te_games: rows.filter((r) => r.rookie).length, buckets, perPlayer, grid };
fs.mkdirSync(`${DATA}/research`, { recursive: true });
fs.writeFileSync(`${DATA}/research/rookie-te-edge.json`, JSON.stringify(result) + "\n");
console.log(JSON.stringify(result, null, 1));
