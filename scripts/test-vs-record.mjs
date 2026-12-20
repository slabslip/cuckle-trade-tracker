#!/usr/bin/env node
/** VS record door: every seat’s all-time W-L against each other member. */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");
const sw = fs.readFileSync("sw.js", "utf8");
const build = fs.readFileSync("build.mjs", "utf8");

if (!page.includes('const DATA_V = "') || !/^const CACHE = "chuckle-shell-v\d+/m.test(sw)) {
  fail("VS record must keep DATA_V and SW cache");
}
if (!build.includes("build-head-to-head.mjs")) {
  fail("build.mjs must run build-head-to-head.mjs");
}
for (const need of [
  'id: "vs_record"',
  'lab: "VS record"',
  "function vsRecordDetailHtml(",
  "function vsRecordRows(",
  'data-vs-record-open="',
  'closest("[data-vs-record-open]")',
  'getLeagueJson("head-to-head.json")',
  "vsRecordOpenKey",
  "const DATA_DASH_MAX = 34",
  'src.splice(after + 1, 0, "vs_record")',
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}
{
  const doors = (page.match(/const DATA_DOORS = \[([\s\S]*?)\];/) || [])[1] || "";
  const def = (page.match(/const DATA_DASH_DEFAULT = \[([\s\S]*?)\];/) || [])[1] || "";
  const doorIds = [...doors.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  const defIds = [...def.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  if (doorIds.length !== 34 || defIds.length !== 34) {
    fail("DATA_DOORS / DEFAULT must be 34 tiles, got " + doorIds.length + "/" + defIds.length);
  }
  if (doorIds[33] !== "vs_record" || defIds[33] !== "vs_record") {
    fail("VS record must be door tile 34");
  }
  if (doorIds[32] !== "td_highs") fail("must not displace TD highs");
  if (doors.includes('"head_to_head"')) {
    fail("Head to head stays off the default doors");
  }
}

function pairKey(a, b) {
  return a < b ? (a + "|" + b) : (b + "|" + a);
}
function orient(pair, from) {
  const flip = from === String(pair.b);
  const w = flip ? pair.l : pair.w;
  const l = flip ? pair.w : pair.l;
  const t = pair.t || 0;
  return { w, l, t, games: pair.games };
}

const book = JSON.parse(
  fs.readFileSync("data/leagues/1315431339301806080/ui/head-to-head.json", "utf8"),
);
if (Number(book.v) < 1 || !book.pairs || !Array.isArray(book.seats) || book.seats.length < 8) {
  fail("head-to-head book missing seats/pairs");
}
const seats = book.seats.map((s) => ({ id: String(s.user_id), name: s.name }));
for (const seat of seats) {
  const opps = seats.filter((o) => o.id !== seat.id);
  if (opps.length !== seats.length - 1) fail(seat.name + " missing opponents");
  for (const opp of opps) {
    const raw = book.pairs[pairKey(seat.id, opp.id)];
    if (!raw || !raw.games) fail(seat.name + " vs " + opp.name + " missing games");
    const view = orient(raw, seat.id);
    if (view.w + view.l + view.t !== view.games) {
      fail(seat.name + " vs " + opp.name + " W-L-T does not match games");
    }
  }
}

const shremp = seats.find((s) => /shremp/i.test(s.name));
if (!shremp) fail("BubbaCuckShremp missing from head-to-head seats");
const winning = [];
for (const opp of seats) {
  if (opp.id === shremp.id) continue;
  const view = orient(book.pairs[pairKey(shremp.id, opp.id)], shremp.id);
  if (view.w > view.l) winning.push({ name: opp.name, record: view.w + "-" + view.l });
}
winning.sort((a, b) => a.name.localeCompare(b.name));
const names = winning.map((r) => r.name);
if (names.join(",") !== "DarkWingDucks2023,TipsUp") {
  fail("Shremp winning records drifted: " + names.join(", "));
}

const design = "design-vs-record.html";
if (!fs.existsSync(design)) fail("missing " + design);
{
  const html = fs.readFileSync(design, "utf8");
  if (!html.includes("cuckle.auth.v2") || html.includes("cuckle.auth.v1")) {
    fail(design + " must seed auth v2");
  }
  if (!html.includes("vs_record")) fail(design + " must open vs_record");
  if (!html.includes('lab: "VS record"') && !html.includes("VS record")) {
    fail(design + " must name VS record");
  }
}

console.log(JSON.stringify({
  ok: true,
  lab: "VS record",
  doors: 34,
  as_of: book.as_of,
  shremp: shremp.name,
  winning,
}, null, 2));
