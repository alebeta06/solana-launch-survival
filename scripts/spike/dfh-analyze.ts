// Spike d/e/f/h analysis (no network). Reads the latest index-<phase>-*.json of each question and the raw files.
// Usage: tsx scripts/spike/dfh-analyze.ts d|e|e-cases|e-tp|f|h
import fs from "node:fs";

const phase = process.argv[2] ?? "";
const latest = (q: string, p: string) => {
  const fs_ = fs.readdirSync(`data/raw/spike/${q}`).filter((f) => f.startsWith(`index-${p}-`)).sort();
  if (!fs_.length) throw new Error(`no index for ${p}`);
  return { file: `data/raw/spike/${q}/${fs_.at(-1)}`, ...JSON.parse(fs.readFileSync(`data/raw/spike/${q}/${fs_.at(-1)}`, "utf8")) };
};
const raw = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const S = JSON.parse(fs.readFileSync("data/raw/spike/samples-2026-12-03.json", "utf8"));
const tokens = new Map<string, any>();
for (const dex of Object.keys(S.per_dex)) for (const t of S.per_dex[dex].e) tokens.set(t.base_token_mint, t);
const byPool = new Map<string, any>([...tokens.values()].map((t) => [t.pool_address, t]));
const hours = (a: string, b: string) => +((Date.parse(a) - Date.parse(b)) / 3.6e6).toFixed(2);
const pct = (k: number, n: number) => (n ? +((100 * k) / n).toFixed(1) : null);
const counter = (xs: any[]) => xs.reduce((m, x) => ((m[String(x)] = (m[String(x)] ?? 0) + 1), m), {} as Record<string, number>);
const save = (q: string, name: string, obj: any) => {
  const out = `data/raw/spike/${q}/${name}.json`;
  fs.writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), ...obj }, null, 2));
  console.log(`saved ${out}`);
};

if (phase === "d") {
  const ix = latest("d", "d");
  const chart: any[] = [], top: any[] = [];
  for (const r of ix.requests) {
    const t = tokens.get(r.key);
    if (r.status !== 200) { (r.endpoint.includes("holders_chart") ? chart : top).push({ mint: r.key, dex: r.dex, status: r.status }); continue; }
    const j = raw(r.rawFile);
    if (r.endpoint.includes("holders_chart")) {
      const l: [string, number][] = j.data?.attributes?.token_holders_list ?? [];
      const age7 = Date.parse(t.pool_created_at) < Date.parse(ix.generated_at) - 7 * 864e5;
      chart.push({ mint: r.key, dex: r.dex, pool_created_at: t.pool_created_at, points: l.length,
        first_ts: l[0]?.[0] ?? null, first_minus_created_h: l[0] ? hours(l[0][0], t.pool_created_at) : null,
        first_count: l[0]?.[1] ?? null, last_ts: l.at(-1)?.[0] ?? null, last_count: l.at(-1)?.[1] ?? null,
        max_count: l.length ? Math.max(...l.map((x) => x[1])) : null, older_than_7d_window: age7, rawFile: r.rawFile });
    } else {
      const a = j.data?.attributes ?? {};
      const h: any[] = a.holders ?? [];
      const nonPool = h.filter((x) => !/pool|curve|authority|vault/i.test(x.label ?? ""));
      top.push({ mint: r.key, dex: r.dex, pool_created_at: t.pool_created_at, last_updated_at: a.last_updated_at ?? null,
        n_holders_returned: h.length, labels: counter(h.map((x) => x.label ?? null)),
        top1_pct: h[0]?.percentage ?? null, top10_pct_sum: +h.slice(0, 10).reduce((s, x) => s + Number(x.percentage ?? 0), 0).toFixed(2),
        top10_non_labeled_pool_pct_sum: +nonPool.slice(0, 10).reduce((s, x) => s + Number(x.percentage ?? 0), 0).toFixed(2),
        rawFile: r.rawFile });
    }
  }
  const per: Record<string, any> = {};
  for (const dex of Object.keys(S.per_dex).sort()) {
    const c = chart.filter((x) => x.dex === dex && x.points !== undefined);
    const inWin = c.filter((x) => !x.older_than_7d_window && x.points > 0);
    const d = inWin.map((x) => x.first_minus_created_h).sort((a, b) => a - b);
    per[dex] = { chart_n: c.length, chart_empty: c.filter((x) => x.points === 0).length,
      points_median: c.map((x) => x.points).sort((a, b) => a - b)[Math.floor(c.length / 2)],
      within_7d_window_n: inWin.length, first_minus_created_h_min: d[0] ?? null,
      first_minus_created_h_median: d.length ? d[Math.floor(d.length / 2)] : null, first_minus_created_h_max: d.at(-1) ?? null,
      first_count_values: counter(inWin.map((x) => x.first_count)),
      top_n: top.filter((x) => x.dex === dex).length, top_empty: top.filter((x) => x.dex === dex && !x.n_holders_returned).length };
  }
  save("d", "summary", { index: ix.file, per_dex: per, chart, top });
  console.log(JSON.stringify(per, null, 1));
  for (const x of top) console.log(x.dex, x.mint.slice(0, 8), x.last_updated_at, x.n_holders_returned, JSON.stringify(x.labels), x.top1_pct, x.top10_pct_sum, x.top10_non_labeled_pool_pct_sum);
} else if (phase === "e" || phase === "e-cases") {
  const ix = latest("e", "e");
  const pools: any[] = [];
  for (const r of ix.requests) {
    if (r.status !== 200) continue;
    for (const p of raw(r.rawFile).data) {
      const a = p.attributes, lp = a.launchpad_details;
      const t = byPool.get(a.address);
      pools.push({ pool_address: a.address, base_token_mint: t?.base_token_mint, dex: t?.dex,
        dex_reported: p.relationships?.dex?.data?.id, pool_created_at: a.pool_created_at,
        age_h_at_fetch: hours(ix.generated_at, a.pool_created_at), launchpad_details: lp ?? null, rawFile: r.rawFile });
    }
  }
  if (phase === "e") {
    const per: Record<string, any> = {};
    for (const dex of Object.keys(S.per_dex).sort()) {
      const xs = pools.filter((x) => x.dex === dex), lp = xs.filter((x) => x.launchpad_details);
      const done = lp.filter((x) => x.launchpad_details.completed === true);
      const gp = lp.map((x) => x.launchpad_details.graduation_percentage);
      const ages = xs.map((x) => x.age_h_at_fetch).sort((a, b) => a - b);
      per[dex] = { requested: S.per_dex[dex].e.length, returned: xs.length, dex_mismatch: xs.filter((x) => x.dex_reported !== dex).length,
        launchpad_details_null: xs.length - lp.length, completed: done.length, graduation_rate_pct: pct(done.length, lp.length),
        completed_with_destination: done.filter((x) => x.launchpad_details.migrated_destination_pool_address).length,
        completed_with_completed_at: done.filter((x) => x.launchpad_details.completed_at).length,
        completed_pct_values: counter(done.map((x) => x.launchpad_details.graduation_percentage)),
        not_completed_with_destination: lp.filter((x) => !x.launchpad_details.completed && x.launchpad_details.migrated_destination_pool_address).length,
        gp_negative: gp.filter((v) => v < 0).length, gp_over_100: gp.filter((v) => v > 100).length, gp_null: gp.filter((v) => v == null).length,
        gp_min: Math.min(...gp.filter((v) => v != null)), gp_max: Math.max(...gp.filter((v) => v != null)),
        gp_100_not_completed: lp.filter((x) => x.launchpad_details.graduation_percentage >= 100 && !x.launchpad_details.completed).length,
        time_to_graduation_h: done.filter((x) => x.launchpad_details.completed_at)
          .map((x) => hours(x.launchpad_details.completed_at, x.pool_created_at)).sort((a, b) => a - b),
        age_h_min: ages[0], age_h_median: ages[Math.floor(ages.length / 2)], age_h_max: ages.at(-1) };
    }
    save("e", "summary", { index: ix.file, per_dex: per, pools });
    console.log(JSON.stringify(per, null, 1));
  } else {
    // 10 cases for the TP(mint) cross-check: up to 2 completed per launchpad at random, fill with random non-completed.
    const OUT = "data/raw/spike/e/tp-cases.json";
    if (fs.existsSync(OUT)) throw new Error(`${OUT} exists`);
    const { randomInt } = await import("node:crypto");
    const shuffle = <T>(a: T[]) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = randomInt(0, i + 1); [x[i], x[j]] = [x[j]!, x[i]!]; } return x; };
    const cases: any[] = [];
    for (const dex of Object.keys(S.per_dex).sort())
      cases.push(...shuffle(pools.filter((x) => x.dex === dex && x.launchpad_details?.completed)).slice(0, 2));
    const rest = shuffle(pools.filter((x) => !cases.includes(x)));
    while (cases.length < 10) cases.push(rest.shift());
    const picked = shuffle(cases).slice(0, 10).map((x) => ({ dex: x.dex, base_token_mint: x.base_token_mint, pool_address: x.pool_address,
      launchpad_details: x.launchpad_details }));
    fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(),
      rule: "up to 2 completed per launchpad at random (node:crypto), then random fill; then 10 at random", cases: picked }, null, 2));
    console.log(`saved ${OUT}`, picked.map((x) => `${x.dex}:${x.launchpad_details?.completed}`));
  }
} else if (phase === "e-tp") {
  const C = JSON.parse(fs.readFileSync("data/raw/spike/e/tp-cases.json", "utf8")).cases;
  const ix = latest("e", "e-tp");
  const rows = C.map((c: any) => {
    const r = ix.requests.find((x: any) => x.key === c.base_token_mint);
    const list: any[] = r?.status === 200 ? raw(r.rawFile).data : [];
    const tp = list.map((p) => ({ address: p.attributes.address, dex: p.relationships?.dex?.data?.id, created: p.attributes.pool_created_at }));
    const dest = c.launchpad_details?.migrated_destination_pool_address ?? null;
    return { dex: c.dex, mint: c.base_token_mint, completed: c.launchpad_details?.completed ?? null, destination: dest,
      tp_status: r?.status, tp_pools: tp, curve_in_tp: tp.some((p) => p.address === c.pool_address),
      destination_in_tp: dest ? tp.some((p) => p.address === dest) : null,
      other_dex_pools: tp.filter((p) => p.address !== c.pool_address).map((p) => p.dex), rawFile: r?.rawFile };
  });
  save("e", "tp-summary", { index: ix.file, rows });
  for (const x of rows) console.log(x.dex, x.mint.slice(0, 8), "completed", x.completed, "curveInTP", x.curve_in_tp, "destInTP", x.destination_in_tp, "others", JSON.stringify(x.other_dex_pools), x.rawFile?.split("/").at(-1)?.slice(0, 30));
} else if (phase === "f") {
  const ix = latest("f", "f");
  const rows: any[] = [];
  for (const r of ix.requests) {
    if (r.status !== 200) { rows.push({ mint: r.key, dex: r.dex, status: r.status }); continue; }
    const a = raw(r.rawFile).data.attributes;
    rows.push({ mint: r.key, dex: r.dex, status: 200, rawFile: r.rawFile,
      mint_authority: a.mint_authority, freeze_authority: a.freeze_authority, is_honeypot: a.is_honeypot,
      gt_score: a.gt_score, gt_score_details: a.gt_score_details, gt_verified: a.gt_verified, is_nsfw: a.is_nsfw,
      has_website: (a.websites ?? []).length > 0, has_twitter: !!a.twitter_handle, has_telegram: !!a.telegram_handle,
      has_discord: !!a.discord_url, has_description: !!a.description, has_image: !!a.image_url,
      categories_n: (a.categories ?? []).length, coingecko_coin_id: a.coingecko_coin_id,
      holders_count: a.holders?.count ?? null, top10: a.holders?.distribution_percentage?.top_10 ?? null,
      holders_last_updated: a.holders?.last_updated ?? null, developer_address: a.developer_address,
      developer_holding_percentage: a.developer_holding_percentage, launchpad_completed: a.launchpad_details?.completed ?? null });
  }
  const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? +s[Math.floor(p * (s.length - 1))]!.toFixed(2) : null; };
  const per: Record<string, any> = {};
  for (const dex of [...Object.keys(S.per_dex).sort(), "ALL"]) {
    const xs = rows.filter((x) => x.status === 200 && (dex === "ALL" || x.dex === dex)), n = xs.length;
    const share = (f: (x: any) => boolean) => pct(xs.filter(f).length, n);
    const gs = xs.map((x) => x.gt_score).filter((v) => typeof v === "number");
    per[dex] = { n, mint_authority: counter(xs.map((x) => x.mint_authority)), freeze_authority: counter(xs.map((x) => x.freeze_authority)),
      is_honeypot: counter(xs.map((x) => x.is_honeypot)), gt_verified: counter(xs.map((x) => x.gt_verified)), is_nsfw: counter(xs.map((x) => x.is_nsfw)),
      gt_score_min: q(gs, 0), gt_score_p25: q(gs, 0.25), gt_score_median: q(gs, 0.5), gt_score_p75: q(gs, 0.75), gt_score_max: q(gs, 1),
      gt_score_distinct: new Set(gs.map((v) => v.toFixed(4))).size,
      pct_website: share((x) => x.has_website), pct_twitter: share((x) => x.has_twitter), pct_telegram: share((x) => x.has_telegram),
      pct_discord: share((x) => x.has_discord), pct_description: share((x) => x.has_description), pct_image: share((x) => x.has_image),
      pct_categories: share((x) => x.categories_n > 0), pct_coingecko_id: share((x) => !!x.coingecko_coin_id),
      holders_count_null: xs.filter((x) => x.holders_count == null).length, holders_count_median: q(xs.map((x) => x.holders_count).filter((v) => v != null), 0.5),
      top10_100: xs.filter((x) => x.top10 != null && Number(x.top10) >= 99.9).length, top10_null: xs.filter((x) => x.top10 == null).length,
      holders_last_updated_dates: counter(xs.map((x) => x.holders_last_updated?.slice(0, 10) ?? null)),
      developer_address_null: xs.filter((x) => !x.developer_address).length,
      developer_holding_values: counter(xs.map((x) => x.developer_holding_percentage == null ? null : Number(x.developer_holding_percentage) > 0 ? ">0" : "0")),
      launchpad_completed: counter(xs.map((x) => x.launchpad_completed)) };
  }
  save("f", "summary", { index: ix.file, per_dex: per, rows });
  for (const [k, v] of Object.entries(per)) console.log(k, JSON.stringify(v));
} else if (phase === "h") {
  // 1) OHLCV stability baseline (day 0) for the 40 pools.
  const ix = latest("h", "h");
  const H = JSON.parse(fs.readFileSync("data/raw/spike/h/ohlcv-stability-pools.json", "utf8"));
  const base = ix.requests.map((r: any) => {
    const p = H.pools.find((x: any) => x.pool_address === r.key);
    if (r.status !== 200) return { pool_address: r.key, dex: r.dex, status: r.status };
    const l: number[][] = raw(r.rawFile).data.attributes.ohlcv_list;
    const ts = l.map((c) => c[0]!).sort((a, b) => a - b);
    return { pool_address: r.key, dex: r.dex, status: 200, pool_created_at: p.pool_created_at, candles: l.length,
      first: ts.length ? new Date(ts[0]! * 1000).toISOString() : null, last: ts.length ? new Date(ts.at(-1)! * 1000).toISOString() : null,
      first_minus_created_h: ts.length ? hours(new Date(ts[0]! * 1000).toISOString(), p.pool_created_at) : null,
      volume_sum: +l.reduce((s, c) => s + (c[5] ?? 0), 0).toFixed(2), pathQuery: r.pathQuery, rawFile: r.rawFile };
  });
  // 2) Calls per unit, from the ledger (questions d, e, f, h of 2026-12-03 and snap of 2026-12-02).
  const L = fs.readFileSync("data/raw/spike/ledger.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const cnt = (q: string, re: RegExp) => L.filter((x) => x.question === q && re.test(x.path)).length;
  const unit = {
    enumerate_megafilter_per_pool: { calls: cnt("snap", /megafilter/), units: 29241 + 162 + 16, note: "snap: pages fetched / pools seen (incl. duplicates)" },
    graduation_pools_multi_per_pool: { calls: cnt("e", /pools\/multi/), units: 1200 },
    token_info_per_token: { calls: cnt("f", /\/info$/), units: 120 },
    ohlcv_hour_per_pool: { calls: cnt("h", /ohlcv\/hour/), units: 40, note: "pools ≤ 3 d old; 1 call covers ≤ 1000 h" },
    holders_chart_per_token: { calls: cnt("d", /holders_chart/), units: 60 },
    top_holders_per_token: { calls: cnt("d", /top_holders/), units: 30 },
  };
  const per = (k: keyof typeof unit) => unit[k].calls / unit[k].units;
  // OHLCV day: 1 call per pool covers launch→today (measured in c, limit=1000 ≤ 6 months).
  const E = JSON.parse(fs.readFileSync("data/raw/spike/e/summary.json", "utf8")).per_dex;
  const keyRaw = fs.readdirSync("data/raw/spike/meta").filter((f) => f.endsWith("_key.json")).sort().at(-1)!;
  const key = raw(`data/raw/spike/meta/${keyRaw}`);
  const remaining = key.current_remaining_monthly_calls, usable = Math.floor(remaining * 0.7);
  const cost: Record<string, any> = {};
  for (const dex of Object.keys(E).sort()) {
    const g = E[dex].completed / E[dex].returned;
    const c = per("enumerate_megafilter_per_pool") + per("graduation_pools_multi_per_pool") + per("token_info_per_token")
      + 2 * per("ohlcv_hour_per_pool") /* curve: day (1) + hour (1) */ + g * 2 /* destination: day + hour */;
    cost[dex] = { graduation_rate: +g.toFixed(3), calls_per_token: +c.toFixed(3) };
  }
  const frame = Object.fromEntries(Object.keys(S.per_dex).map((d) => [d, S.per_dex[d].frame_n]));
  const frameN = Object.values(frame).reduce((a: number, b: any) => a + b, 0);
  const avg = Object.keys(cost).reduce((s, d) => s + cost[d].calls_per_token * frame[d], 0) / frameN;
  const out = { key_file: `data/raw/spike/meta/${keyRaw}`, remaining_monthly_credits: remaining, margin: 0.3, usable_credits: usable,
    unit_costs: Object.fromEntries(Object.entries(unit).map(([k, v]) => [k, { ...v, per_unit: +(v.calls / v.units).toFixed(4) }])),
    cost_per_token: cost, frame_n_by_dex: frame, avg_calls_per_token_frame_mix: +avg.toFixed(3),
    viable_tokens_one_pass: Math.floor(usable / avg),
    viable_tokens_daily_ohlcv_refresh_12d: Math.floor(usable / (avg + 11 * (2 * per("ohlcv_hour_per_pool")))),
    note: "one pass = enumerate + graduation + TI + OHLCV day+hour of curve and destination once; daily refresh = + 11 extra OHLCV day+hour passes of the curve" };
  save("h", "summary", { index: ix.file, ohlcv_baseline: base, cost: out });
  console.log(JSON.stringify(out, null, 1));
  for (const b of base) console.log(b.dex, b.pool_address.slice(0, 8), b.pool_created_at, b.candles, b.first, b.last, b.first_minus_created_h, b.volume_sum);
} else throw new Error("usage: dfh-analyze.ts d|e|e-cases|e-tp|f|h");
