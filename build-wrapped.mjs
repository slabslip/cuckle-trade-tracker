#!/usr/bin/env node
/**
 * Season Wrapped book.
 *
 *   node build-wrapped.mjs [league_id] [--who=uid|name] [--preview]
 *
 * Reads projected-finish, median-monitor, archetypes, direction, trade-firsts,
 * finishes, head-to-head, waivers, choker, and me/<uid>.json → ui/wrapped.json
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LEAGUE_ID,
  readUi,
  setLeagueId,
  writeUi,
} from "./lib.mjs";
import { buildWrappedBook } from "./lib/wrapped.mjs";

function argFlag(name) {
  return process.argv.includes(name);
}

function argValue(name) {
  const hit = process.argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}

setLeagueId(process.argv.find((a) => /^\d{10,}$/.test(a)) || process.env.LEAGUE_ID);

const whoRaw = argValue("--who");
const forcePreview = argFlag("--preview");

const pf = readUi("projected-finish.json");
if (!pf || !Array.isArray(pf.seats)) {
  console.error("missing projected-finish.json");
  process.exit(1);
}

const books = {
  pf,
  median: readUi("median-monitor.json"),
  archetypes: readUi("manager-archetypes.json"),
  direction: readUi("seat-direction.json"),
  tradeFirsts: readUi("trade-firsts.json"),
  finishes: readUi("finishes.json"),
  h2h: readUi("head-to-head.json"),
  waivers: readUi("best-waiver-pickups.json"),
  choker: readUi("biggest-choker.json"),
  meByUser: {},
};

const meDir = join(
  process.cwd(),
  "data",
  "leagues",
  String(LEAGUE_ID),
  "ui",
  "me"
);

function loadMe(uid) {
  const path = join(meDir, `${uid}.json`);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

let who = null;
if (whoRaw) {
  const q = whoRaw.toLowerCase();
  const match = pf.seats.find((s) => (
    String(s.user_id) === whoRaw
    || String(s.name || "").toLowerCase() === q
    || String(s.name || "").toLowerCase().includes(q)
  ));
  if (!match) {
    console.error(`no seat matched --who=${whoRaw}`);
    process.exit(1);
  }
  who = [String(match.user_id)];
}

const targets = who || pf.seats.map((s) => String(s.user_id));
for (const uid of targets) {
  const me = loadMe(uid);
  if (me) books.meByUser[uid] = me;
}

const book = buildWrappedBook(books, {
  season: pf.season,
  status: pf.status,
  as_of: pf.as_of,
  league_id: LEAGUE_ID,
  who,
  preview: forcePreview || undefined,
});

writeUi("wrapped.json", book);
const sample = book.seats[0];
console.log(
  JSON.stringify({
    ok: true,
    league_id: book.league_id,
    season: book.season,
    ready: book.ready,
    preview: book.preview,
    n: book.n,
    sample: sample
      ? {
          name: sample.name,
          slides: sample.slides.length,
          ids: sample.slides.map((s) => s.id),
        }
      : null,
  }, null, 2)
);
