#!/usr/bin/env node
/** Expected finish seat expand is a clean finish/range/odds share card. */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");
for (const need of [
  "pf-card",
  "pf-card-finish-num",
  "pf-card-range",
  "pf-odds",
  'pf-tag">Make',
  'pf-tag">Bye',
  'pf-tag">Title',
  "Share this finish",
  "function projectedFinishDetailHtml(",
  "function projectedFinishShareText(",
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}
for (const ban of [
  "Tap a row for scorecard, week leans, both brackets",
  "Schedule scale: Cupcake",
  "Rest of regular season</p>",
]) {
  if (page.includes(ban)) fail("stale expand copy still present: " + ban);
}
// Share text must stay short.
const share = (gen.match(/function projectedFinishShareText\\([\\s\\S]*?^    \\}/m) || [])[0] || "";
if (share.includes("Cupcake") || share.includes("Toilet:")) {
  fail("share text still dumps the old long digest");
}
console.log(JSON.stringify({ ok: true, card: "finish+range+make/bye/title" }, null, 2));
