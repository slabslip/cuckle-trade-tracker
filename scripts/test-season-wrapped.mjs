#!/usr/bin/env node
/**
 * Season Wrapped — digest + Truman design story smoke.
 */
import { readFileSync, existsSync } from "node:fs";
import { buildSeatWrapped, buildWrappedBook, WRAPPED_V } from "../lib/wrapped.mjs";

function fail(msg) {
  console.error("FAIL:", msg);
  process.exit(1);
}
function ok(msg) {
  console.log("ok:", msg);
}

const league = "1315431339301806080";
const uid = "458342725222133760";
const root = `data/leagues/${league}/ui`;

function read(name) {
  const path = `${root}/${name}`;
  if (!existsSync(path)) fail(`missing ${path}`);
  return JSON.parse(readFileSync(path, "utf8"));
}

const pf = read("projected-finish.json");
const books = {
  pf,
  median: read("median-monitor.json"),
  archetypes: read("manager-archetypes.json"),
  direction: read("seat-direction.json"),
  tradeFirsts: read("trade-firsts.json"),
  finishes: read("finishes.json"),
  h2h: read("head-to-head.json"),
  waivers: read("best-waiver-pickups.json"),
  choker: read("biggest-choker.json"),
  meByUser: {
    [uid]: read(`me/${uid}.json`),
  },
};

const book = buildWrappedBook(books, {
  season: pf.season,
  status: pf.status,
  as_of: pf.as_of,
  league_id: league,
  who: [uid],
  preview: true,
});

if (book.v !== WRAPPED_V) fail("wrapped v");
if (!book.preview) fail("preview expected mid-season");
if (book.ready) fail("ready should be false mid-season");
if (book.n !== 1) fail("expected one seat");

const seat = book.seats[0];
if (seat.name !== "TrumanCooper") fail("name");
if (!Array.isArray(seat.slides) || seat.slides.length < 8) fail("slide count");
const ids = seat.slides.map((s) => s.id);
for (const need of ["open", "finish", "odds", "peak", "share"]) {
  if (!ids.includes(need)) fail(`missing slide ${need}`);
}
for (const s of seat.slides) {
  if (!s.kicker || !s.headline) fail(`empty copy on ${s.id}`);
  if (!s.art) fail(`missing art on ${s.id}`);
}
if (!String(seat.share?.text || "").includes("TrumanCooper")) fail("share text");

const odds = seat.slides.find((s) => s.id === "odds");
if (!odds || !/%/.test(odds.headline)) fail("odds headline");

const written = read("wrapped.json");
if (!written.seats?.some((s) => s.user_id === uid)) fail("wrapped.json missing Truman");

const html = readFileSync("design-season-wrapped.html", "utf8");
if (!html.includes("Cuckle Wrapped")) fail("design title");
if (!html.includes("Bebas Neue")) fail("design font");
if (!html.includes("wrapped.json")) fail("design loads book");
if (!html.includes("@keyframes rise")) fail("enter animation");
if (!html.includes("touchend")) fail("swipe");
if (!html.includes('id="actions"')) fail("share actions bar");
if (!html.includes("restartBtn")) fail("replay control");

ok(`Truman Wrapped ${seat.slides.length} slides · ${ids.join(",")}`);
ok("design-season-wrapped.html story shell");
console.log("PASS");
