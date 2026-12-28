/**
 * Season Wrapped digest — Spotify-style story slides per seat × year.
 *
 * Mid-season preview is allowed (ready=false). Ceremony freeze waits for
 * Sleeper status === "complete".
 */

export const WRAPPED_V = 1;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pct(v, digits = 0) {
  const n = num(v);
  if (n == null) return null;
  const x = n <= 1 ? n * 100 : n;
  return digits > 0 ? x.toFixed(digits) : String(Math.round(x));
}

function money(v) {
  const n = num(v);
  if (n == null) return null;
  return (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0);
}

function seatByUser(rows, uid) {
  const id = String(uid || "");
  return (rows || []).find((r) => r && (
    String(r.user_id) === id
    || String(r.seat_user_id) === id
    || String(r.key) === id
  )) || null;
}

function fmtRecord(w, l, t) {
  const ww = num(w);
  const ll = num(l);
  if (ww == null || ll == null) return null;
  const tt = num(t) || 0;
  return tt > 0 ? `${ww}-${ll}-${tt}` : `${ww}-${ll}`;
}

function placeSuffix(n) {
  const p = num(n);
  if (p == null) return null;
  const v = Math.round(p);
  const mod = v % 100;
  if (mod >= 11 && mod <= 13) return `${v}th`;
  const d = v % 10;
  if (d === 1) return `${v}st`;
  if (d === 2) return `${v}nd`;
  if (d === 3) return `${v}rd`;
  return `${v}th`;
}

function weekRowsFromMedian(seat) {
  return Array.isArray(seat && seat.weeks) ? seat.weeks : [];
}

function peakAndFloor(weeks) {
  const rows = (weeks || [])
    .map((w) => ({
      week: num(w.week),
      points: num(w.points),
      opp: w.opp || w.opponent || null,
      opp_points: num(w.opp_points),
      result: w.h2h_result || w.result || null,
    }))
    .filter((w) => w.week != null && w.points != null);
  if (!rows.length) return { peak: null, floor: null, blowout: null, collapse: null };
  const byPts = rows.slice().sort((a, b) => b.points - a.points || a.week - b.week);
  const withMargin = rows
    .filter((w) => w.opp_points != null)
    .map((w) => ({ ...w, margin: w.points - w.opp_points }));
  withMargin.sort((a, b) => b.margin - a.margin);
  return {
    peak: byPts[0],
    floor: byPts[byPts.length - 1],
    blowout: withMargin[0] || null,
    collapse: withMargin[withMargin.length - 1] || null,
  };
}

function h2hLedger(h2h, uid) {
  const id = String(uid || "");
  const names = Object.fromEntries(
    ((h2h && h2h.seats) || []).map((s) => [String(s.user_id), s.name])
  );
  const mine = [];
  for (const p of Object.values((h2h && h2h.pairs) || {})) {
    if (!p || (p.a !== id && p.b !== id)) continue;
    const flip = p.a !== id;
    const w = flip ? num(p.l) : num(p.w);
    const l = flip ? num(p.w) : num(p.l);
    const t = num(p.t) || 0;
    const oppId = flip ? p.a : p.b;
    const games = (w || 0) + (l || 0) + t;
    if (games < 3 || w == null || l == null) continue;
    mine.push({
      opp: names[oppId] || oppId,
      opp_user_id: String(oppId),
      w,
      l,
      t,
      games,
      rate: w / games,
    });
  }
  if (!mine.length) return { nemesis: null, bag: null };
  const nemesis = mine.slice().sort((a, b) => a.rate - b.rate || b.games - a.games)[0];
  const bag = mine.slice().sort((a, b) => b.rate - a.rate || b.games - a.games)[0];
  return { nemesis, bag };
}

function tradePersonality(tfSeat, me) {
  const nFirsts = num(tfSeat && tfSeat.n_firsts);
  const nTrades = num(tfSeat && tfSeat.n_trades);
  const partners = Array.isArray(me && me.partners) ? me.partners : [];
  const top = partners[0] || null;
  const tfPartners = {};
  for (const t of (tfSeat && tfSeat.trades) || []) {
    const name = t.partner_name || t.partner || "—";
    tfPartners[name] = (tfPartners[name] || 0) + 1;
  }
  const topSeason = Object.entries(tfPartners).sort((a, b) => b[1] - a[1])[0] || null;
  return {
    n_firsts: nFirsts,
    n_trades: nTrades,
    top_partner: top ? { name: top.name, trades: num(top.trades) } : null,
    season_partner: topSeason
      ? { name: topSeason[0], trades: topSeason[1] }
      : null,
  };
}

function waiverHero(waiv, uid) {
  const id = String(uid || "");
  const pools = [
    ...(waiv && waiv.to_today) || [],
    ...(waiv && waiv.to_peak) || [],
    ...(waiv && waiv.to_today_any) || [],
  ];
  const mine = pools.filter((r) => r && String(r.user_id) === id);
  if (!mine.length) return null;
  mine.sort((a, b) => (num(b.delta) || 0) - (num(a.delta) || 0));
  const row = mine[0];
  return {
    player: row.player,
    season: row.season,
    week: num(row.week),
    delta: num(row.delta),
    today_value: num(row.today_value),
    pickup_value: num(row.pickup_value),
  };
}

function careerPlaces(finSeat) {
  const places = Array.isArray(finSeat && finSeat.places) ? finSeat.places : [];
  return places.map((p) => ({
    season: String(p.season),
    place: num(p.place),
  }));
}

function slide(id, art, fields) {
  return {
    id,
    art,
    kicker: fields.kicker || "",
    headline: fields.headline || "",
    figure: fields.figure == null ? "" : String(fields.figure),
    note: fields.note || "",
  };
}

/**
 * Build one seat's Wrapped story from live UI books.
 */
export function buildSeatWrapped(uid, books, opts = {}) {
  const id = String(uid || "");
  const season = String(opts.season || books.pf?.season || "");
  const preview = !!opts.preview;
  const pf = seatByUser(books.pf?.seats, id);
  if (!pf) return null;

  const name = pf.name || "Manager";
  const mm = seatByUser(books.median?.seats, id);
  const weeks = weekRowsFromMedian(mm);
  const { peak, floor, blowout } = peakAndFloor(weeks);
  const arch = seatByUser(books.archetypes?.seats || books.archetypes?.managers, id);
  const dire = seatByUser(books.direction?.seats, id);
  const tf = seatByUser(books.tradeFirsts?.seats, id);
  const fin = seatByUser(books.finishes?.seats, id);
  const me = books.me || null;
  const h2h = h2hLedger(books.h2h, id);
  const trades = tradePersonality(tf, me);
  const waiver = waiverHero(books.waivers, id);
  const choke = (books.choker?.seats || books.choker?.rows || [])
    .find((r) => r && String(r.user_id) === id) || null;

  const record = pf.record || fmtRecord(pf.wins, pf.losses, pf.ties);
  const placeNow = num(pf.place_now);
  const proj = num(pf.proj_finish);
  const make = pct(pf.mc_p_make, 0);
  const bye = pct(pf.mc_p_bye, 0);
  const champ = pct(pf.mc_p_champ, 1);
  const style = me?.style?.label || null;
  const hit = me?.hit || null;
  const miss = me?.miss || null;
  const places = careerPlaces(fin);
  const placesLine = places
    .slice(0, 6)
    .map((p) => `${p.season.slice(2)}·${placeSuffix(p.place)}`)
    .join("  ");

  const slides = [];

  slides.push(slide("open", "ink-gold", {
    kicker: preview ? `${season} · mid-season preview` : `${season} Wrapped`,
    headline: name,
    figure: "Your year,",
    note: preview
      ? "Not final — the tape is still rolling. Tap through your story so far."
      : "One seat. One season. The whole tape in twelve beats.",
  }));

  slides.push(slide("finish", "deep-teal", {
    kicker: "The standings",
    headline: record || "—",
    figure: placeNow != null ? `${placeSuffix(placeNow)} now` : "",
    note: proj != null
      ? `Projected finish: ${placeSuffix(proj)}. PF ${money(pf.pf)} · PA ${money(pf.pa)}.`
      : `PF ${money(pf.pf)}.`,
  }));

  if (make != null) {
    slides.push(slide("odds", "coral-night", {
      kicker: "Playoff picture",
      headline: `${make}%`,
      figure: "to make it",
      note: [
        bye != null ? `Bye ${bye}%` : null,
        champ != null ? `Title ${champ}%` : null,
      ].filter(Boolean).join(" · ") || "Monte Carlo on the remaining slate.",
    }));
  }

  if (peak) {
    slides.push(slide("peak", "gold-flare", {
      kicker: "Peak week",
      headline: money(peak.points),
      figure: `Week ${peak.week}`,
      note: peak.opp
        ? `${peak.result === "W" ? "Beat" : "Faced"} ${peak.opp}${peak.opp_points != null ? ` (${money(peak.opp_points)})` : ""}.`
        : "Your loudest scoreboard night.",
    }));
  }

  if (floor && (!peak || floor.week !== peak.week)) {
    slides.push(slide("floor", "steel-blue", {
      kicker: "Quietest week",
      headline: money(floor.points),
      figure: `Week ${floor.week}`,
      note: floor.opp
        ? `vs ${floor.opp}. Everyone has a dud. This was yours.`
        : "The floor still counts.",
    }));
  }

  if (trades.n_trades != null) {
    const partner = trades.season_partner || trades.top_partner;
    slides.push(slide("trades", "copper-rush", {
      kicker: "Trade personality",
      headline: String(trades.n_firsts ?? "—"),
      figure: "firsts moved",
      note: [
        trades.n_trades != null ? `${trades.n_trades} deals this tape` : null,
        partner ? `Most with ${partner.name} (${partner.trades})` : null,
      ].filter(Boolean).join(" · "),
    }));
  }

  if (waiver) {
    slides.push(slide("waiver", "green-pulse", {
      kicker: "Wire hero",
      headline: waiver.player,
      figure: waiver.delta != null ? `+${Math.round(waiver.delta)}` : "waiver win",
      note: [
        waiver.season ? `Scooped ${waiver.season}` : null,
        waiver.week != null ? `W${waiver.week}` : null,
        "value to today.",
      ].filter(Boolean).join(" · "),
    }));
  }

  if (hit || miss) {
    slides.push(slide("belief", "amber-stack", {
      kicker: "Belief board",
      headline: hit?.player || miss?.player || "—",
      figure: hit ? "career hit" : "the one that got away",
      note: [
        hit ? `Hit: ${hit.player} (${hit.season} R${hit.round})` : null,
        miss ? `Miss: ${miss.player} (${miss.season} R${miss.round})` : null,
      ].filter(Boolean).join(" · "),
    }));
  }

  if (h2h.nemesis) {
    const n = h2h.nemesis;
    slides.push(slide("nemesis", "red-room", {
      kicker: "Nemesis",
      headline: n.opp,
      figure: `${n.w}–${n.l}`,
      note: h2h.bag && h2h.bag.opp !== n.opp
        ? `All-time. Punching bag: ${h2h.bag.opp} (${h2h.bag.w}–${h2h.bag.l}).`
        : "The matchup that never feels fair.",
    }));
  }

  if (arch || dire || style) {
    slides.push(slide("type", "reload-gold", {
      kicker: "Who you are",
      headline: arch?.lab || dire?.label || style || "Manager",
      figure: [style, dire?.label].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i && x !== (arch?.lab)).join(" · ") || "on brand",
      note: arch?.plain || dire?.why || "Your archetype on this tape.",
    }));
  }

  if (choke && choke.kind === "title_loss") {
    slides.push(slide("scar", "midnight", {
      kicker: "Scar tissue",
      headline: choke.season || "Finals",
      figure: "title loss",
      note: choke.champ_name
        ? `Lost the chip to ${choke.champ_name}. Still in the blood.`
        : (choke.thesis || "Runner-up that still stings."),
    }));
  } else if (places.length) {
    slides.push(slide("career", "midnight", {
      kicker: "Career tape",
      headline: placeSuffix(fin?.avg) ? `Avg ${placeSuffix(Math.round(fin.avg))}` : `${places.length} seasons`,
      figure: placesLine || "league history",
      note: "Every finish still on the wall.",
    }));
  }

  if (blowout && blowout.margin > 20) {
    // light optional — only if we have room conceptually; keep story tight
  }

  const shareLines = [
    `${name} · ${season} Wrapped${preview ? " (preview)" : ""}`,
    record ? `Record ${record}` : null,
    placeNow != null ? `Place ${placeSuffix(placeNow)}` : null,
    make != null ? `Make ${make}%` : null,
    peak ? `Peak W${peak.week}: ${money(peak.points)}` : null,
    arch?.lab ? `Type: ${arch.lab}` : null,
    "via Cuckle",
  ].filter(Boolean);

  slides.push(slide("share", "brand-end", {
    kicker: preview ? "Preview complete" : "Season locked",
    headline: name,
    figure: season,
    note: shareLines.slice(1, -1).join(" · "),
  }));

  return {
    user_id: id,
    name,
    roster_id: num(pf.roster_id),
    season,
    preview,
    record,
    place_now: placeNow,
    proj_finish: proj,
    make_pct: make != null ? Number(make) : null,
    bye_pct: bye != null ? Number(bye) : null,
    champ_pct: champ != null ? Number(champ) : null,
    slides,
    share: {
      text: shareLines.join("\n"),
      title: `${name} ${season} Wrapped`,
    },
  };
}

/**
 * Build the league wrapped book.
 * @param {object} books - loaded UI JSON bags + optional meByUser map
 * @param {object} opts - { season, status, as_of, who?: string[], preview?: boolean }
 */
export function buildWrappedBook(books, opts = {}) {
  const season = String(opts.season || books.pf?.season || "");
  const status = String(opts.status || books.pf?.status || "in_season");
  const ready = status === "complete" && !opts.preview;
  const preview = !ready;
  const pfSeats = (books.pf && books.pf.seats) || [];
  let targets = pfSeats.map((s) => String(s.user_id));
  if (opts.who && opts.who.length) {
    const want = new Set(opts.who.map(String));
    targets = targets.filter((id) => want.has(id));
  }

  const seats = [];
  for (const uid of targets) {
    const me = books.meByUser?.[uid] || null;
    const seat = buildSeatWrapped(uid, { ...books, me }, {
      season,
      preview: preview || !!opts.preview,
    });
    if (seat) seats.push(seat);
  }

  return {
    v: WRAPPED_V,
    season,
    as_of: opts.as_of || books.pf?.as_of || null,
    league_id: String(opts.league_id || books.pf?.league_id || ""),
    status,
    ready,
    preview,
    n: seats.length,
    rule: {
      note: ready
        ? "Season-complete Wrapped. PF / race odds frozen at lock."
        : "Mid-season preview. Numbers move until Sleeper status is complete.",
      slides: "one headline + one figure per beat; tap/swipe story UI",
    },
    seats,
  };
}
