#!/usr/bin/env node
/**
 * Top team-weeks by touchdowns scored by starters, across every season of the
 * league chain.
 *
 *   node scripts/top-td-weeks.mjs [top_n]
 *
 * A touchdown is any scored TD stat on a started player that week: passing,
 * rushing, receiving, plus return / defensive / special-teams TDs. Bench
 * players never count. Writes data/research/top-td-weeks.json.
 */
import fs from "node:fs";
import { DATA, CUCKLE_LEAGUE_ID, leagueRawDir, setLeagueId, sleeperGet } from "../lib.mjs";

const TOP_N = Number(process.argv[2]) || 20;
const KEYS = {
  pass: ["pass_td"],
  rush: ["rush_td"],
  rec: ["rec_td"],
  other: ["st_td", "pr_td", "kr_td", "def_td", "def_st_td", "def_pr_td", "def_kr_td", "fum_rec_td", "pass_int_td"],
};

setLeagueId(CUCKLE_LEAGUE_ID);
const raw = (name) => JSON.parse(fs.readFileSync(`${leagueRawDir()}/${name}`, "utf8"));
const leagues = raw("leagues.json");
const seats = raw("seats.json");
const members = raw("members.json");

const nameByUser = new Map(members.map((m) => [String(m.user_id), m.canonical_name]));
const ownerBy = new Map(seats.map((s) => [`${s.league_id}:${s.roster_id}`, String(s.owner_id)]));

async function retry(fn) {
  let err;
  for (let i = 0; i < 4; i++) {
    try { return await fn(); } catch (e) { err = e; await new Promise((r) => setTimeout(r, 400 * (i + 1))); }
  }
  throw err;
}

const num = (stats, k) => Number(stats && stats[k]) || 0;

const rows = [];
for (const lg of leagues) {
  const season = lg.season;
  for (let week = 1; week <= 18; week++) {
    const matchups = await retry(() => sleeperGet(`/league/${lg.league_id}/matchups/${week}`));
    if (!Array.isArray(matchups) || !matchups.length) continue;
    if (!matchups.some((m) => (Number(m.points) || 0) > 0)) continue;
    const stats = await retry(() => sleeperGet(`/stats/nfl/regular/${season}/${week}`));
    if (!stats) continue;
    for (const m of matchups) {
      const t = { pass: 0, rush: 0, rec: 0, other: 0 };
      const scorers = [];
      for (const pid of m.starters || []) {
        if (!pid || pid === "0") continue;
        const st = stats[pid];
        if (!st) continue;
        let n = 0;
        for (const [bucket, keys] of Object.entries(KEYS)) {
          for (const k of keys) {
            const v = num(st, k);
            t[bucket] += v;
            n += v;
          }
        }
        if (n > 0) scorers.push({ player_id: pid, td: n, pts: Number(m.players_points && m.players_points[pid]) || 0 });
      }
      const total = t.pass + t.rush + t.rec + t.other;
      const owner = ownerBy.get(`${lg.league_id}:${m.roster_id}`) || null;
      rows.push({
        season,
        week,
        league_id: lg.league_id,
        roster_id: m.roster_id,
        owner_id: owner,
        manager: (owner && nameByUser.get(owner)) || "Roster " + m.roster_id,
        td: total,
        pass_td: t.pass,
        rush_td: t.rush,
        rec_td: t.rec,
        other_td: t.other,
        points: Number(m.points) || 0,
        scorers,
      });
    }
  }
  console.error("season", season, "rows", rows.length);
}

rows.sort((a, b) => b.td - a.td || b.points - a.points || b.season.localeCompare(a.season) || b.week - a.week);
const top = rows.slice(0, TOP_N);
const out = {
  v: 1,
  rule: "Starters only. TD = pass + rush + rec + return/defensive/ST TDs.",
  team_weeks: rows.length,
  top,
};
fs.mkdirSync(`${DATA}/research`, { recursive: true });
fs.writeFileSync(`${DATA}/research/top-td-weeks.json`, JSON.stringify(out) + "\n");

for (const [i, r] of top.entries()) {
  console.log(
    String(i + 1).padStart(2) + ". " + String(r.td).padStart(2) + " TD  "
      + r.manager.padEnd(18) + " " + r.season + " W" + String(r.week).padEnd(2)
      + "  (pass " + r.pass_td + " · rush " + r.rush_td + " · rec " + r.rec_td
      + (r.other_td ? " · other " + r.other_td : "") + ")  " + r.points.toFixed(2) + " pts",
  );
}
