#!/usr/bin/env node
/**
 * Backtest: bet STAKE on each team's rookie TE to score the first TD of every game.
 *
 *   node scripts/backtest-rookie-te-first-td.mjs [season] [stake] [multiple] [anytimeStake] [anytimeMultiple] [minSnapShare] [unlockSnapShare]
 *
 * One bet per team per completed game. A win pays stake * multiple profit
 * (multiple 10 = +1000). Sleeper weekly stats carry first_td for the player
 * who scored the game's first touchdown. A team's rookie TE is the rookie
 * (years_exp 0) TE on its roster with the most targets this season (offensive snaps break ties). Teams whose
 * rookie TEs never took an offensive snap are skipped.
 */
import fs from "node:fs";
import { DATA, loadNflPlayers, sleeperGet } from "../lib.mjs";

const SEASON = process.argv[2] || "2026";
const STAKE = Number(process.argv[3]) || 29;
const MULT = Number(process.argv[4]) || 10;
const ANY_STAKE = Number(process.argv[5]) || 40;
const ANY_MULT = Number(process.argv[6]) || 4;
const MIN_SNAP = process.argv[7] === undefined ? 0 : Number(process.argv[7]);
const UNLOCK = Number(process.argv[8]) || 0;
const ROLLING = Boolean(process.env.UNLOCK_ROLLING);

const players = await loadNflPlayers();
const sched = (await (await fetch(`https://api.sleeper.app/schedule/nfl/regular/${SEASON}`)).json())
  .filter((g) => g.status === "complete");
const weeks = [...new Set(sched.map((g) => g.week))].sort((a, b) => a - b);

const stats = {};
for (const w of weeks) stats[w] = (await sleeperGet(`/stats/nfl/regular/${SEASON}/${w}`)) || {};

const tgt = {};
const snaps = {};
for (const w of weeks) {
  for (const [pid, st] of Object.entries(stats[w])) {
    tgt[pid] = (tgt[pid] || 0) + (Number(st.rec_tgt) || 0);
    snaps[pid] = (snaps[pid] || 0) + (Number(st.off_snp) || 0);
  }
}

const rookies = Object.entries(players)
  .filter(([, p]) => p.position === "TE" && p.years_exp === 0 && p.team)
  .filter(([pid]) => process.env.ALL_ROOKIE_TES || snaps[pid] > 0)
  .map(([pid, p]) => ({ pid, name: p.full_name, team: p.team, tgt: tgt[pid] || 0, snaps: snaps[pid] || 0 }));
const byTeam = {};
for (const r of rookies) {
  const cur = byTeam[r.team];
  if (!cur || r.tgt > cur.tgt || (r.tgt === cur.tgt && r.snaps > cur.snaps)) byTeam[r.team] = r;
}

const firstTdBy = {};
for (const w of weeks) {
  for (const [pid, st] of Object.entries(stats[w])) {
    if (Number(st.first_td) > 0 && players[pid] && players[pid].team) {
      (firstTdBy[w] ||= []).push({ pid, team: players[pid].team });
    }
  }
}

const bets = [];
const unlocked = {};
const lastShare = {};
const shareOf = (st) => (Number(st.tm_off_snp) > 0 ? (Number(st.off_snp) || 0) / Number(st.tm_off_snp) : 0);
for (const g of [...sched].sort((a, b) => a.week - b.week)) {
  for (const team of [g.home, g.away]) {
    const te = byTeam[team];
    if (!te) continue;
    const st = stats[g.week][te.pid] || {};
    const played = Number(st.gp) > 0 || Number(st.gms_active) > 0;
    const first = (firstTdBy[g.week] || []).find((f) => f.team === g.home || f.team === g.away);
    const won = (firstTdBy[g.week] || []).some((f) => f.pid === te.pid);
    const snapShare = shareOf(st);
    const eligible = !UNLOCK || (ROLLING ? (lastShare[te.pid] || 0) >= UNLOCK : unlocked[te.pid]);
    lastShare[te.pid] = snapShare;
    if (snapShare >= UNLOCK) unlocked[te.pid] = true;
    if (!eligible || (MIN_SNAP > 0 && snapShare < MIN_SNAP)) continue;
    const anytime = Number(st.anytime_tds) > 0;
    bets.push({
      week: g.week, game: `${g.away}@${g.home}`, team, player: te.name, played, won, anytime, snapShare,
      pnl: won ? STAKE * MULT : -STAKE,
    });
  }
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const wins = bets.filter((b) => b.won);
const summary = {
  season: SEASON, stake: STAKE, multiple: MULT, min_snap_share: MIN_SNAP,
  completed_games: sched.length,
  teams_with_rookie_te: Object.keys(byTeam).length,
  bets: bets.length,
  wagered: bets.length * STAKE,
  wins: wins.length,
  net: sum(bets.map((b) => b.pnl)),
  voided_if_dnp: (() => {
    const live = bets.filter((b) => b.played);
    return { bets: live.length, wagered: live.length * STAKE, wins: live.filter((b) => b.won).length,
      net: sum(live.map((b) => b.pnl)) };
  })(),
  break_even_win_rate: 1 / (MULT + 1),
  rookies: Object.values(byTeam).map((r) => ({ team: r.team, name: r.name, snaps: r.snaps, tgt: r.tgt })),
  winning_bets: wins,
};
const anyHits = bets.filter((b) => b.anytime);
const anytimeFor = (mult) => ({
  multiple: mult,
  net: anyHits.length * ANY_STAKE * mult - (bets.length - anyHits.length) * ANY_STAKE,
});
summary.anytime = {
  stake: ANY_STAKE,
  bets: bets.length,
  wagered: bets.length * ANY_STAKE,
  hits: anyHits.length,
  hit_rate: anyHits.length / bets.length,
  assumed: anytimeFor(ANY_MULT),
  by_multiple: [2, 3, 4, 5, 6].map(anytimeFor),
  break_even_multiple: (bets.length - anyHits.length) / anyHits.length,
  voided_if_dnp: (() => {
    const live = bets.filter((b) => b.played);
    const h = live.filter((b) => b.anytime).length;
    return { bets: live.length, hits: h, net: h * ANY_STAKE * ANY_MULT - (live.length - h) * ANY_STAKE };
  })(),
  tds_by_player: Object.entries(anyHits.reduce((a, b) => ((a[b.player] = (a[b.player] || 0) + 1), a), {})),
};
summary.combined_net = summary.net + summary.anytime.assumed.net;
fs.mkdirSync(`${DATA}/research`, { recursive: true });
fs.writeFileSync(`${DATA}/research/rookie-te-first-td-backtest.json`, JSON.stringify({ summary, bets }) + "\n");
console.log(JSON.stringify(summary, null, 1));
for (const w of weeks) {
  const gs = sched.filter((g) => g.week === w).length;
  console.error("week", w, "games", gs, "first_td holders", (firstTdBy[w] || []).length);
}
