#!/usr/bin/env node
/**
 * Early-detection scout for TD-prone rookie TEs.
 *
 *   node scripts/scout-rookie-te-early.mjs [season] [anytimeMultiple] [edge]
 *
 * Expected TDs per game come from red-zone and other targets weighted by how
 * often TEs league-wide score from each (TEs only, weeks before the game being
 * scored). A rookie is flagged once his usage through the prior week implies an
 * anytime-TD price above break-even at the posted multiple.
 */
import fs from "node:fs";
import { DATA, loadNflPlayers, sleeperGet } from "../lib.mjs";

const SEASON = process.argv[2] || "2026";
const ANY_MULT = Number(process.argv[3]) || 5;
const EDGE = process.argv[4] === undefined ? 0.1 : Number(process.argv[4]);
const STAKE = 40;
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
      pid, name: p.full_name, rookie: p.years_exp === 0, week: w, share: s.off_snp / s.tm_off_snp,
      tgt: Number(s.rec_tgt) || 0, rz: Number(s.rec_rz_tgt) || 0,
      td: Number(s.rec_td) || 0, any: Number(s.anytime_tds) > 0 ? 1 : 0, first: Number(s.first_td) > 0 ? 1 : 0,
    });
  }
}

const tdRates = (upTo) => {
  const rs = rows.filter((r) => r.week < upTo);
  const rz = rs.reduce((a, r) => a + r.rz, 0);
  const tgt = rs.reduce((a, r) => a + r.tgt, 0);
  const td = rs.reduce((a, r) => a + r.td, 0);
  const rzTd = rs.filter((r) => r.rz > 0).reduce((a, r) => a + Math.min(r.td, r.rz), 0);
  const perRz = rz ? Math.min(0.6, rzTd / rz) : 0;
  const perOther = tgt - rz > 0 ? Math.max(0, td - rzTd) / (tgt - rz) : 0;
  return { perRz, perOther };
};

const predict = (r) => {
  const prev = rows.filter((x) => x.pid === r.pid && x.week < r.week);
  if (prev.length < 3) return null;
  const { perRz, perOther } = tdRates(r.week);
  const g = prev.length;
  const rz = prev.reduce((a, x) => a + x.rz, 0) / g;
  const tgt = prev.reduce((a, x) => a + x.tgt, 0) / g;
  const xtd = rz * perRz + Math.max(0, tgt - rz) * perOther;
  return { p: 1 - Math.exp(-xtd), xtd, rz, tgt, games: g };
};

const flags = [];
let net = 0, wagered = 0, hits = 0, n = 0, expectedHits = 0;
const byPlayer = {};
for (const r of rows.filter((x) => x.rookie && x.week >= 4).sort((a, b) => a.week - b.week)) {
  const pr = predict(r);
  if (!pr) continue;
  const flagged = pr.p * (ANY_MULT + 1) >= 1 + EDGE;
  if (!flagged) continue;
  n++; wagered += STAKE; hits += r.any; expectedHits += pr.p;
  net += r.any ? STAKE * ANY_MULT : -STAKE;
  const o = (byPlayer[r.name] ||= { name: r.name, firstFlagWeek: r.week, bets: 0, hits: 0, net: 0 });
  o.bets++; o.hits += r.any; o.net += r.any ? STAKE * ANY_MULT : -STAKE;
  flags.push({ week: r.week, name: r.name, p: pr.p, rz: pr.rz, tgt: pr.tgt, hit: r.any });
}

const focus = ["Marlin Klein", "Josh Cuevas", "Eli Raridon"].map((name) => {
  const rs = rows.filter((r) => r.name === name).sort((a, b) => a.week - b.week);
  const timeline = rs.map((r) => ({ week: r.week, share: +r.share.toFixed(2), tgt: r.tgt, rz: r.rz, any: r.any, first: r.first }));
  const allGames = rs.length;
  return {
    name, games: allGames, any: rs.reduce((a, r) => a + r.any, 0), first: rs.reduce((a, r) => a + r.first, 0),
    flat_net_22_5: rs.reduce((a, r) => a + (r.first ? 29 * 22 : -29) + (r.any ? 40 * 5 : -40), 0),
    timeline,
  };
});

const nextWeek = Math.max(...weeks) + 1;
const watchlist = [...new Set(rows.filter((r) => r.rookie).map((r) => r.pid))]
  .map((pid) => {
    const last = rows.filter((r) => r.pid === pid).sort((a, b) => b.week - a.week)[0];
    const pr = predict({ pid, week: nextWeek });
    if (!pr) return null;
    const recent = rows.filter((r) => r.pid === pid).sort((a, b) => b.week - a.week).slice(0, 3);
    return {
      name: last.name, p_any: pr.p, min_plus_odds: Math.round(((1 + EDGE) / pr.p - 1) * 100),
      rz_per_game: pr.rz, tgt_per_game: pr.tgt, recent_share: recent.reduce((a, r) => a + r.share, 0) / recent.length,
    };
  })
  .filter(Boolean)
  .sort((a, b) => b.p_any - a.p_any);

const out = {
  season: SEASON, anytime_multiple: ANY_MULT, edge: EDGE,
  rule: { bets: n, hits, expected_hits: expectedHits, wagered, net },
  players: Object.values(byPlayer), focus, watchlist,
};
fs.mkdirSync(`${DATA}/research`, { recursive: true });
fs.writeFileSync(`${DATA}/research/rookie-te-early-scout.json`, JSON.stringify({ ...out, flags }) + "\n");
console.log(JSON.stringify(out, null, 1));
