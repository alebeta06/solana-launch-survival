// "Obvious vs correct", part (b) NOW (scope pipeline, question "naive"): what someone doing the listing's idea as-is would see.
//   tsx scripts/pipeline/naive.ts count            -> for pump-fun and meteora-dbc, pools megafilter lists created in a 24 h window
//                                                    at 1, 7, 14 and 30 days of age (+5 min margin each side), by doubling + bisection
//                                                    (empty page = past the end). n = 20·(P−1) + |page P|.
//   tsx scripts/pipeline/naive.ts sample           -> enumerate the 30 d window of each launchpad (pages 1..until < 20), draw
//                                                    SAMPLE_N pools from the UNION of both frames (node:crypto, Fisher-Yates) and save
//                                                    the list BEFORE any other request; the first OHLCV_N of the draw get OHLCV.
//                                                    (Not stratified: the meteora-dbc 30 d frame has only 2 pools, see naive-counts.json.)
//   tsx scripts/pipeline/naive.ts fetch            -> pools/multi for the drawn pools (+ graduation destinations), OHLCV hour
//                                                    limit=1000 of the OHLCV subset (curve + destination if graduated).
//   tsx scripts/pipeline/naive.ts analyze          -> no network: "alive" by reserve vs by activity; writes naive-summary.json.
// Window for age a (days), FIXED in absolute time at T0 (start of `count`; `sample` reuses the same T0):
//   pool_created_at in [T0 − (a+1)·24 h − 5 min, T0 − a·24 h + 5 min]. pool_created_hour_min/max are recomputed on every request,
//   rounded outward, so the edges do not move while the script runs (the filter is relative to request time).
// Every step aborts if it would take the "naive" question over HARD_CAP calls (this task: ≤ 300).
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { createClient, PIPELINE_SCOPE } from "../lib/cg.js";
import { deathOf, ACTIVE_HOUR_USD, SUSTAIN_WINDOW_H, SUSTAIN_USD, QUIET_H } from "../../src/survival/death.js";

const DIR = "data/raw/pipeline/naive";
const COUNT_FILE = `${DIR}/naive-counts.json`, SAMPLE_FILE = `${DIR}/naive-sample.json`;
const FETCH_FILE = `${DIR}/naive-fetch.json`, SUMMARY_FILE = `${DIR}/naive-summary.json`;
const DEXES = ["pump-fun", "meteora-dbc"] as const;
const AGES_D = [1, 7, 14, 30];
const SAMPLE_AGE_D = 30, SAMPLE_N = 100, OHLCV_N = 50;
const MARGIN_MS = 5 * 60_000, DAY_MS = 86_400_000, H = 3600, PAGE = 20, HARD_CAP = 300, MAX_ENUM_PAGES = 40;
const RESERVE_USD = [0, 100, 1000]; // "alive by reserve" = reserve_in_usd > 0, ≥ 100, ≥ 1000
const N = "/onchain/networks/solana";
const cmd = process.argv[2];
fs.mkdirSync(DIR, { recursive: true });

const readJson = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const writeNew = (f: string, x: unknown) => { if (fs.existsSync(f)) throw new Error(`${f} exists`); fs.writeFileSync(f, JSON.stringify(x, null, 2)); };
const win = (T0: number, a: number) => ({ from: T0 - (a + 1) * DAY_MS - MARGIN_MS, to: T0 - a * DAY_MS + MARGIN_MS });
const iso = (t: number) => new Date(t).toISOString();

function client() { return createClient({ scope: PIPELINE_SCOPE }); }
function guard(c: ReturnType<typeof client>, more: number) {
  const used = c.usage().byQuestion?.naive ?? 0;
  if (used + more > HARD_CAP) throw new Error(`STOP: naive would reach ${used + more} > ${HARD_CAP}`);
}

type MfPool = { id: string; attributes: { address: string; pool_created_at: string; reserve_in_usd: string | null;
  volume_usd?: { h24?: string } }; relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } } };
async function mfPage(c: ReturnType<typeof client>, dex: string, w: { from: number; to: number }, page: number) {
  guard(c, 1);
  const now = Date.now();
  const hMin = Math.max(0, Math.floor(((now - w.to) / 3.6e6) * 1e4) / 1e4);
  const hMax = Math.ceil(((now - w.from) / 3.6e6) * 1e4) / 1e4;
  const ev = await c.getWithEvidence<{ data: MfPool[] }>("/onchain/pools/megafilter", { networks: "solana", dexes: dex,
    sort: "pool_created_at_desc", pool_created_hour_min: hMin, pool_created_hour_max: hMax, page }, "naive");
  const ts = ev.data.data.map((p) => p.attributes.pool_created_at).sort();
  const outside = ev.data.data.filter((p) => { const t = Date.parse(p.attributes.pool_created_at); return t < w.from - 60_000 || t > w.to + 60_000; }).length;
  return { page, n: ev.data.data.length, created_min: ts[0] ?? null, created_max: ts.at(-1) ?? null, outside_window: outside,
    pathQuery: ev.pathQuery, rawFile: ev.rawFile, pools: ev.data.data };
}

if (cmd === "count") {
  if (fs.existsSync(COUNT_FILE)) throw new Error(`${COUNT_FILE} exists`);
  const c = client(), T0 = Date.now();
  const out: any = { T0: iso(T0), scope: "pipeline", question: "naive", margin_min: 5, page_size: PAGE,
    method: "doubling from page 2, then bisection on non-empty pages; n = 20·(P−1) + |page P|", windows: [] };
  try {
    for (const dex of DEXES) for (const a of AGES_D) {
      const w = win(T0, a), probes: any[] = [];
      const probe = async (p: number) => { const r = await mfPage(c, dex, w, p); const { pools, ...rest } = r; probes.push(rest); return r.n; };
      let P: number;
      if ((await probe(1)) === 0) P = 0;
      else {
        let lo = 1, hi = 2;
        while ((await probe(hi)) > 0) { lo = hi; hi *= 2; }
        while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if ((await probe(mid)) > 0) lo = mid; else hi = mid; }
        P = lo;
      }
      const last = probes.filter((p) => p.page === P).at(-1);
      const n = P === 0 ? 0 : PAGE * (P - 1) + last.n;
      out.windows.push({ dex, age_d: a, window_from: iso(w.from), window_to: iso(w.to), window_h: (w.to - w.from) / 3.6e6,
        last_page: P, last_page_n: last?.n ?? 0, n, calls: probes.length, probes });
      console.log(`${dex} age ${a} d: n=${n} (last page ${P} with ${last?.n ?? 0}) calls=${probes.length}`);
    }
  } finally {
    fs.writeFileSync(COUNT_FILE, JSON.stringify(out, null, 2));
    c.close();
    console.log("ledger usage:", JSON.stringify(c.usage()));
  }
} else if (cmd === "sample") {
  if (fs.existsSync(SAMPLE_FILE)) throw new Error(`${SAMPLE_FILE} exists`);
  const counts = readJson(COUNT_FILE), T0 = Date.parse(counts.T0);
  const c = client(), frame: Record<string, any> = {}, pagesLog: any[] = [], union: any[] = [];
  try {
    for (const dex of DEXES) {
      const wc = counts.windows.find((x: any) => x.dex === dex && x.age_d === SAMPLE_AGE_D);
      if (wc.last_page > MAX_ENUM_PAGES) throw new Error(`STOP: ${dex} 30 d window has ${wc.last_page} pages > ${MAX_ENUM_PAGES}`);
      const w = win(T0, SAMPLE_AGE_D), byId = new Map<string, any>();
      let dups = 0;
      for (let p = 1; ; p++) {
        if (p > MAX_ENUM_PAGES) throw new Error(`STOP: ${dex} over ${MAX_ENUM_PAGES} pages`);
        const r = await mfPage(c, dex, w, p);
        const { pools, ...rest } = r;
        pagesLog.push({ dex, ...rest });
        for (const x of pools) {
          if (byId.has(x.id)) { dups++; continue; }
          byId.set(x.id, { pool_id: x.id, pool_address: x.attributes.address, dex: x.relationships.dex.data.id,
            base_token_mint: x.relationships.base_token.data.id.replace(/^solana_/, ""), pool_created_at: x.attributes.pool_created_at,
            mf_reserve_in_usd: x.attributes.reserve_in_usd, mf_volume_h24: x.attributes.volume_usd?.h24 ?? null, page: p, raw_file: r.rawFile });
        }
        if (r.n < PAGE) break;
      }
      union.push(...byId.values());
      frame[dex] = { window_from: iso(w.from), window_to: iso(w.to), frame_n: byId.size, duplicates: dups };
      console.log(`${dex}: frame ${byId.size} pools (dups ${dups})`);
    }
    if (union.length < SAMPLE_N) throw new Error(`only ${union.length} pools in the union`);
    for (let i = 0; i < SAMPLE_N; i++) { const j = randomInt(i, union.length); [union[i], union[j]] = [union[j]!, union[i]!]; }
    const drawn = union.slice(0, SAMPLE_N).map((x, k) => ({ ...x, draw_order: k + 1, ohlcv: k < OHLCV_N }));
    writeNew(SAMPLE_FILE, { drawn_at: iso(Date.now()), T0: counts.T0, age_d: SAMPLE_AGE_D, rng: "node:crypto randomInt, Fisher-Yates",
      design: `${SAMPLE_N} drawn from the union of the ${DEXES.join(" + ")} 30 d frames; OHLCV for the first ${OHLCV_N} of the draw`,
      frame, drawn, pages: pagesLog });
    console.log(`drew ${SAMPLE_N} of ${union.length}: ` + DEXES.map((d) => `${d} ${drawn.filter((x) => x.dex === d).length}`).join(", "));
    console.log(`saved ${SAMPLE_FILE}`);
  } finally { c.close(); console.log("ledger usage:", JSON.stringify(c.usage())); }
} else if (cmd === "fetch") {
  if (fs.existsSync(FETCH_FILE)) throw new Error(`${FETCH_FILE} exists`);
  const S = readJson(SAMPLE_FILE), c = client(), out: any = { started_at: iso(Date.now()), multi: [], multi_dest: [], ohlcv: [] };
  const multi = async (addrs: string[], key: string, into: any[]) => {
    for (let i = 0; i < addrs.length; i += 50) {
      guard(c, 1);
      const ev = await c.getWithEvidence<any>(`${N}/pools/multi/${addrs.slice(i, i + 50).join(",")}`, {}, "naive");
      into.push({ key, rawFile: ev.rawFile, pathQuery: ev.pathQuery.slice(0, 120) + "…", returned: ev.data.data.length });
      for (const p of ev.data.data) attrs.set(p.attributes.address, p.attributes);
    }
  };
  const attrs = new Map<string, any>();
  const ohlcv = async (pool_address: string, role: string, of: string) => {
    guard(c, 1);
    const endpoint = `${N}/pools/${pool_address}/ohlcv/hour`, query = { limit: 1000 };
    try {
      const ev = await c.getWithEvidence<any>(endpoint, query, "naive");
      out.ohlcv.push({ pool_address, role, of, status: 200, rawFile: ev.rawFile, candles: ev.data.data.attributes.ohlcv_list.length });
    } catch (e: any) {
      if (typeof e?.status !== "number") throw e;
      out.ohlcv.push({ pool_address, role, of, status: e.status, error: String(e.message).slice(0, 300) });
    }
  };
  try {
    await multi(S.drawn.map((x: any) => x.pool_address), "drawn", out.multi);
    const sub = S.drawn.filter((x: any) => x.ohlcv);
    const dests = sub.map((x: any) => attrs.get(x.pool_address)?.launchpad_details).filter((l: any) => l?.completed && l.migrated_destination_pool_address)
      .map((l: any) => l.migrated_destination_pool_address as string);
    const allDests = S.drawn.map((x: any) => attrs.get(x.pool_address)?.launchpad_details)
      .filter((l: any) => l?.completed && l.migrated_destination_pool_address).map((l: any) => l.migrated_destination_pool_address as string);
    const planned = Math.ceil(allDests.length / 50) + sub.length + dests.length;
    console.log(`planned: dest multi ${Math.ceil(allDests.length / 50)} + OHLCV curve ${sub.length} + OHLCV destination ${dests.length} = ${planned}`);
    guard(c, planned);
    if (allDests.length) await multi(allDests, "destinations", out.multi_dest);
    for (const x of sub) {
      await ohlcv(x.pool_address, "curve", x.pool_address);
      const l = attrs.get(x.pool_address)?.launchpad_details;
      if (l?.completed && l.migrated_destination_pool_address) await ohlcv(l.migrated_destination_pool_address, "destination", x.pool_address);
    }
  } finally {
    out.finished_at = iso(Date.now());
    fs.writeFileSync(FETCH_FILE, JSON.stringify(out, null, 2));
    c.close(); console.log("ledger usage:", JSON.stringify(c.usage()));
  }
} else if (cmd === "analyze") {
  const S = readJson(SAMPLE_FILE), F = readJson(FETCH_FILE);
  const attrs = new Map<string, any>();
  for (const m of [...F.multi, ...F.multi_dest]) for (const p of readJson(m.rawFile).data) attrs.set(p.attributes.address, p.attributes);
  const fetchT = (f: string) => { const m = path.basename(f).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/)!;
    return Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) / 1000; };
  const oh = new Map<string, any>(F.ohlcv.map((o: any) => [o.pool_address, o]));
  const candles = (o: any): number[][] => (o?.status === 200 ? readJson(o.rawFile).data.attributes.ohlcv_list : []);
  const num = (x: any) => (x === null || x === undefined ? null : Number(x));
  const rows = S.drawn.map((x: any) => {
    const a = attrs.get(x.pool_address), lp = a?.launchpad_details ?? null;
    const dest = lp?.completed ? lp.migrated_destination_pool_address : null, da = dest ? attrs.get(dest) : null;
    const r: any = { dex: x.dex, pool_address: x.pool_address, base_token_mint: x.base_token_mint, pool_created_at: x.pool_created_at,
      in_multi: !!a, reserve_in_usd: num(a?.reserve_in_usd), volume_h24: num(a?.volume_usd?.h24),
      tx_h24: a ? a.transactions.h24.buys + a.transactions.h24.sells : null, graduated: lp?.completed ?? null, completed_at: lp?.completed_at ?? null,
      destination: dest, dest_reserve_in_usd: num(da?.reserve_in_usd), dest_volume_h24: num(da?.volume_usd?.h24), ohlcv: x.ohlcv };
    r.alive_reserve = Object.fromEntries(RESERVE_USD.map((t) => [t, r.reserve_in_usd === null ? null : t === 0 ? r.reserve_in_usd > 0 : r.reserve_in_usd >= t]));
    r.alive_volume_h24 = r.volume_h24 === null ? null : r.volume_h24 + (r.dest_volume_h24 ?? 0) > 0;
    if (x.ohlcv) {
      const oc = oh.get(x.pool_address), od = dest ? oh.get(dest) : undefined;
      const h0 = Math.floor(Date.parse(x.pool_created_at) / 1000 / H) * H;
      const fetch = Math.min(...[oc, od].filter(Boolean).map((o: any) => fetchT(o.rawFile ?? "1970-01-01T00-00-00-000Z")));
      const loh = (Math.floor(fetch / H) * H - H - h0) / H;
      const hc = r.completed_at ? Math.floor(Date.parse(r.completed_at) / 1000 / H) * H : Infinity;
      const v = new Array<number>(loh + 1).fill(0);
      const add = (cs: number[][], keep: (t: number) => boolean) => { for (const c of cs) { const i = (c[0]! - h0) / H; if (i >= 0 && i <= loh && keep(c[0]!)) v[i]! += c[5]!; } };
      add(candles(oc), (t) => t <= hc);            // curve until the completion hour (inclusive)
      if (od) add(candles(od), (t) => t >= hc);     // destination from the completion hour (inclusive)
      const dth = deathOf(v, loh);
      // "Active now": some sustained hour (same definition as deathOf) in the last QUIET_H observed hours.
      let lastSustained = -1, roll = 0;
      for (let h = 0; h <= loh; h++) { roll += v[h]! - (h >= SUSTAIN_WINDOW_H ? v[h - SUSTAIN_WINDOW_H]! : 0);
        if (v[h]! >= ACTIVE_HOUR_USD && roll >= SUSTAIN_USD) lastSustained = h; }
      r.activity = { ohlcv_status: oc?.status ?? null, dest_ohlcv_status: od?.status ?? null, candles_curve: candles(oc).length,
        candles_dest: candles(od).length, lastObservedHour: loh, ...dth, alive: dth.status === "censored",
        last_sustained_hour: lastSustained, active_now: lastSustained > loh - QUIET_H,
        last_active_hour: v.reduce((m, y, i) => (y >= 1 ? i : m), -1), volume_total: v.reduce((s, y) => s + y, 0) };
    }
    return r;
  });
  const frac = (xs: any[], f: (r: any) => boolean | null) => { const ys = xs.map(f).filter((y) => y !== null); return { k: ys.filter(Boolean).length, n: ys.length }; };
  const group = (xs: any[]) => {
    const o = xs.filter((r) => r.ohlcv);
    const conf = (t: number, k: "alive" | "active_now") => ({ reserve_alive_activity_alive: o.filter((r) => r.alive_reserve[t] && r.activity[k]).length,
      reserve_alive_activity_dead: o.filter((r) => r.alive_reserve[t] && !r.activity[k]).length,
      reserve_dead_activity_alive: o.filter((r) => !r.alive_reserve[t] && r.activity[k]).length,
      reserve_dead_activity_dead: o.filter((r) => !r.alive_reserve[t] && !r.activity[k]).length });
    return { n: xs.length, in_multi: xs.filter((r) => r.in_multi).length, graduated: frac(xs, (r) => r.graduated),
      alive_by_reserve: Object.fromEntries(RESERVE_USD.map((t) => [t, frac(xs, (r) => r.alive_reserve[t])])),
      alive_by_volume_h24_gt0: frac(xs, (r) => r.alive_volume_h24),
      ohlcv_subset: { n: o.length, alive_by_activity: frac(o, (r) => r.activity.alive),
        active_now_sustained_last_48h: frac(o, (r) => r.activity.active_now), with_revivals: frac(o, (r) => r.activity.revivals > 0),
        alive_by_volume_h24_gt0: frac(o, (r) => r.alive_volume_h24),
        status: o.reduce((m: any, r) => ((m[r.activity.status] = (m[r.activity.status] ?? 0) + 1), m), {}),
        alive_by_reserve: Object.fromEntries(RESERVE_USD.map((t) => [t, frac(o, (r) => r.alive_reserve[t])])),
        confusion_reserve_vs_activity: Object.fromEntries(RESERVE_USD.map((t) => [t, conf(t, "alive")])),
        confusion_reserve_vs_active_now: Object.fromEntries(RESERVE_USD.map((t) => [t, conf(t, "active_now")])) } };
  };
  const out = { generated_at: iso(Date.now()), sample: SAMPLE_FILE, fetch: FETCH_FILE,
    rules: { alive_by_reserve: "reserve_in_usd of the listed (curve) pool: > 0, ≥ 100, ≥ 1000",
      alive_by_volume_h24_gt0: "pools/multi volume_usd.h24 of curve + destination > 0",
      alive_by_activity: "deathOf (margin 0) on curve candles until the completion hour + destination from it; alive = censored (not dead)",
      active_now_sustained_last_48h: "same series: some sustained hour (deathOf's definition) in the last 48 observed hours; ignores earlier deaths" },
    groups: { ...Object.fromEntries(DEXES.map((d) => [d, group(rows.filter((r: any) => r.dex === d))])), ALL: group(rows) }, rows };
  fs.writeFileSync(SUMMARY_FILE, JSON.stringify(out, null, 2));
  console.log(`saved ${SUMMARY_FILE}`);
  console.log(JSON.stringify(out.groups, null, 1));
} else throw new Error("usage: naive.ts count | sample | fetch | analyze");
