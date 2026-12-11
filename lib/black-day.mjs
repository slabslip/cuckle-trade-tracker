/**
 * Black day — busiest calendar days by completed trade count.
 *
 * Peak day is titled "Black <Weekday>" (e.g. Black Wednesday).
 * Each row expands to every deal that closed that UTC date.
 */

export const BLACK_DAY_BOOK_V = 1;
export const BLACK_DAY_TOP_N = 10;

const WEEKDAYS = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

function cleanName(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

/** UTC weekday name for YYYY-MM-DD. */
export function weekdayForDate(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "Day";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (!Number.isFinite(d.getTime())) return "Day";
  return WEEKDAYS[d.getUTCDay()] || "Day";
}

export function blackTitle(ymd) {
  return "Black " + weekdayForDate(ymd);
}

/** Pretty date for sub lines: Nov 27, 2024 */
export function prettyDate(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(ymd || "—");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mi = Number(m[2]) - 1;
  const mon = months[mi] || m[2];
  return mon + " " + Number(m[3]) + ", " + m[1];
}

function tapeByTx(tape) {
  const by = Object.create(null);
  for (const row of tape || []) {
    if (!row || row.transaction_id == null) continue;
    by[String(row.transaction_id)] = row;
  }
  return by;
}

function tradeHeadline(names) {
  const n = (names || []).filter(Boolean);
  if (n.length >= 2) return n[0] + " ↔ " + n[1];
  if (n.length === 1) return n[0];
  return "Trade";
}

function enrichTrade(t, tapeRow) {
  const sides = (tapeRow && tapeRow.sides && typeof tapeRow.sides === "object")
    ? tapeRow.sides
    : {};
  const names = Object.keys(sides);
  // Fall back to user ids / roster labels if tape missing.
  const fallbackNames = (t.user_ids || []).map((u) => cleanName(String(u))).filter(Boolean);
  const displayNames = names.length ? names : fallbackNames;
  return {
    transaction_id: String(t.transaction_id),
    date: t.date || (tapeRow && tapeRow.date) || null,
    created: t.created != null ? Number(t.created) : null,
    season: t.season != null ? String(t.season) : (tapeRow && tapeRow.season) || null,
    week: t.week != null ? Number(t.week) : (tapeRow && tapeRow.week != null ? Number(tapeRow.week) : null),
    user_ids: Array.isArray(t.user_ids)
      ? t.user_ids.map((u) => String(u)).filter(Boolean)
      : [],
    names: displayNames,
    headline: tradeHeadline(displayNames),
    sides,
  };
}

/**
 * @param {object} opts
 * @param {object[]} opts.trades — raw trades.json rows
 * @param {object[]} [opts.tape] — raw trade_tape.json rows
 * @param {string} [opts.leagueId]
 * @param {string} [opts.asOf]
 * @param {number} [opts.topN]
 */
export function buildBlackDayBook(opts) {
  const topN = Math.max(1, Number(opts.topN) || BLACK_DAY_TOP_N);
  const byDate = Object.create(null);
  for (const t of opts.trades || []) {
    if (!t || !t.transaction_id || !t.date) continue;
    const d = String(t.date);
    if (!byDate[d]) byDate[d] = [];
    byDate[d].push(t);
  }

  const tape = tapeByTx(opts.tape || []);
  const days = Object.keys(byDate).map((date) => {
    const rows = byDate[date].slice().sort((a, b) => {
      const ca = Number(a.created) || 0;
      const cb = Number(b.created) || 0;
      if (cb !== ca) return cb - ca;
      return String(b.transaction_id).localeCompare(String(a.transaction_id));
    });
    const trades = rows.map((t) => enrichTrade(t, tape[String(t.transaction_id)]));
    const title = blackTitle(date);
    const n = trades.length;
    return {
      key: date,
      date,
      weekday: weekdayForDate(date),
      title,
      n,
      metric: String(n),
      sub: prettyDate(date) + " · " + n + " trade" + (n === 1 ? "" : "s") + " · tap for deals",
      rank: 0,
      thesis: title + " — " + n + " completed deal"
        + (n === 1 ? "" : "s") + " on " + prettyDate(date) + " (UTC).",
      trades,
    };
  });

  days.sort((a, b) => {
    if (b.n !== a.n) return b.n - a.n;
    return String(b.date).localeCompare(String(a.date));
  });
  const ranked = days.slice(0, topN);
  ranked.forEach((d, i) => { d.rank = i + 1; });

  const peak = ranked[0] || null;
  return {
    v: BLACK_DAY_BOOK_V,
    as_of: opts.asOf || new Date().toISOString().slice(0, 10),
    league_id: opts.leagueId != null ? String(opts.leagueId) : null,
    top_n: topN,
    n: ranked.length,
    n_days: days.length,
    peak: peak
      ? {
        date: peak.date,
        weekday: peak.weekday,
        title: peak.title,
        n: peak.n,
      }
      : null,
    rule: "Calendar day (UTC) with the most completed Sleeper trades. "
      + "Peak day is Black <weekday>. Tap a day for every deal that closed.",
    days: ranked,
  };
}
