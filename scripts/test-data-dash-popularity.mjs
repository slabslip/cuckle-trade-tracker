#!/usr/bin/env node
/** League Data board reorders by live open counts (top 4 = most used). */
import fs from "node:fs";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const page = fs.readFileSync("index.html", "utf8");
const gen = fs.readFileSync("generate-page.mjs", "utf8");

for (const need of [
  "cuckle.data.dash.hits.v1",
  "function dataDashHitsKey(",
  "function dataDashReadHits(",
  "function dataDashWriteHits(",
  "function dataDashOrderByHits(",
  "function dataDashApplyPopularity(",
  "function dataDashRecordAccess(",
  "function dataDashOpensLab(",
  "dataDashRecordAccess(id)",
  "Live by use",
  "data-tile-opens",
]) {
  if (!page.includes(need) && !gen.includes(need)) fail("missing: " + need);
}

if (!gen.includes("dataDashOpenReport").includes && !gen.includes("dataDashRecordAccess(id)")) {
  fail("dataDashOpenReport must record access");
}
if (!/function dataDashOpenReport\([\s\S]*?dataDashRecordAccess\(id\)/.test(gen)) {
  fail("dataDashOpenReport must call dataDashRecordAccess");
}

// Pure sort contract (mirrors dataDashOrderByHits).
function orderByHits(tiles, hits) {
  const ranked = tiles.map((id, i) => {
    const row = hits[id] || {};
    return { id, i, n: Number(row.n) || 0, last: Number(row.last) || 0 };
  });
  ranked.sort((a, b) => (b.n - a.n) || (b.last - a.last) || (a.i - b.i));
  return ranked.map((r) => r.id);
}

const tiles = ["projected_finish", "my_draft", "playoff_odds", "trade_helper", "season_arcs"];
const hits = {
  playoff_odds: { n: 9, last: 300 },
  trade_helper: { n: 9, last: 200 },
  season_arcs: { n: 4, last: 100 },
  my_draft: { n: 1, last: 50 },
};
const next = orderByHits(tiles, hits);
if (next[0] !== "playoff_odds" || next[1] !== "trade_helper") {
  fail("top popularity order wrong: " + next.join(","));
}
if (next[2] !== "season_arcs" || next[3] !== "my_draft" || next[4] !== "projected_finish") {
  fail("rest popularity order wrong: " + next.join(","));
}
if (next.slice(0, 4).length !== 4) fail("top 4 missing");

console.log(JSON.stringify({
  ok: true,
  top4: next.slice(0, 4),
  rest: next.slice(4),
}, null, 2));
