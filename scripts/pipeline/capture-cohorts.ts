// Cohort address capture N (scope pipeline, question "capture"): megafilter list pages only.
// Same method as capture 1 (scripts/spike/snap-cohorts.ts): pump-fun = uniform random sample of pages with the SAME
// sampling fraction as capture 1 (500 / 13,339 pages); the other launchpads = full enumeration.
// Window per launchpad, fixed in ABSOLUTE time: [newest pool_created_at of that launchpad in the previous snapshots − 5 min,
// T0 + 5 min], T0 = start of this run. pool_created_hour_min/max are recomputed on every request (rounded outward), so the
// edges do not move while the capture runs (the age filter is shifted 1–2 min: spike.md § c recheck → hence the 5 min).
// Rows already in a previous snapshot (same pool_id) are not written; they are counted as overlaps.
//   tsx scripts/pipeline/capture-cohorts.ts plan <day> <prev.jsonl,...>      -> expected calls, no network
//   tsx scripts/pipeline/capture-cohorts.ts run  <day> <prev.jsonl,...>      -> capture (aborts if expected > 1000)
// Output: data/raw/snapshots/cohorts-<day>.jsonl (same fields as capture 1) + cohorts-<day>.summary.json;
// pump-fun page sample saved BEFORE fetching to data/raw/snapshots/pumpfun-sample-pages-<day>.json.
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { createClient, PIPELINE_SCOPE } from "../lib/cg.js";

const DEXES: Record<string, { maxSpanMin: number }> = { // maxSpanMin: same thresholds as capture 1 (recorded only)
  "pump-fun": { maxSpanMin: 8 }, "meteora-dbc": { maxSpanMin: 130 }, "raydium-launchlab": { maxSpanMin: 510 },
  "letsbonk-fun": { maxSpanMin: 610 }, stonkfun: { maxSpanMin: 300 }, "bags-fm": { maxSpanMin: 4320 },
};
const CAPTURE1 = { sample_pages: 500, population_pages: 13339 }; // data/raw/snapshots/pumpfun-sample-pages-2026-12-02.json
const FRACTION = CAPTURE1.sample_pages / CAPTURE1.population_pages;
const MARGIN_MS = 5 * 60_000, MAX_EXPECTED = 1000, MAX_FULL_PAGES = 700, PAGE = 20;
const OUT_DIR = "data/raw/snapshots";

const [cmd, day, prevArg] = process.argv.slice(2);
if (!["plan", "run"].includes(cmd ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !prevArg)
  throw new Error("usage: capture-cohorts.ts plan|run <YYYY-MM-DD> <prev.jsonl,...>");
const out = path.join(OUT_DIR, `cohorts-${day}.jsonl`), sumFile = path.join(OUT_DIR, `cohorts-${day}.summary.json`);
const sampleFile = path.join(OUT_DIR, `pumpfun-sample-pages-${day}.json`);

// Previous snapshots: pool ids (dedup) and newest pool_created_at per launchpad (window start).
const prevIds = new Set<string>();
const prevMax: Record<string, string> = {};
for (const f of prevArg.split(",")) for (const l of fs.readFileSync(f, "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  prevIds.add(r.pool_id);
  if (DEXES[r.dex] && (!prevMax[r.dex] || r.pool_created_at > prevMax[r.dex]!)) prevMax[r.dex] = r.pool_created_at;
}
for (const d of Object.keys(DEXES)) if (!prevMax[d]) throw new Error(`no previous pools for ${d}`);

const T0 = Date.now();
const win = (dex: string) => ({ from: Date.parse(prevMax[dex]!) - MARGIN_MS, to: T0 + MARGIN_MS });
const hours = (dex: string) => (win(dex).to - win(dex).from) / 3.6e6;
// Rates measured in capture 1 (cohorts-2026-12-02.summary.json → pools_per_hour), only for the estimate.
const RATE: Record<string, number> = { "pump-fun": 1478, "meteora-dbc": 69.6, "raydium-launchlab": 17.7,
  "letsbonk-fun": 39.6, stonkfun: 12.6, "bags-fm": 3.2 };
const est: Record<string, number> = {};
for (const d of Object.keys(DEXES)) {
  const pages = Math.ceil((RATE[d]! * hours(d)) / PAGE);
  est[d] = d === "pump-fun" ? Math.round(pages * FRACTION) + Math.ceil(Math.log2(pages)) + 3 : pages + 1; // + bisection / final page
}
const expected = Object.values(est).reduce((a, b) => a + b, 0);
console.log(`T0=${new Date(T0).toISOString()} fraction=${FRACTION.toFixed(6)}`);
for (const d of Object.keys(DEXES))
  console.log(`  ${d}: window ${new Date(win(d).from).toISOString()} .. ${new Date(win(d).to).toISOString()} (${hours(d).toFixed(2)} h) → ~${est[d]} calls`);
console.log(`expected calls ≈ ${expected} (limit ${MAX_EXPECTED})`);
if (expected > MAX_EXPECTED) throw new Error(`STOP: expected ${expected} > ${MAX_EXPECTED}`);
if (cmd === "plan") process.exit(0);
for (const f of [out, sumFile, sampleFile]) if (fs.existsSync(f)) throw new Error(`${f} exists`);

type Pool = { id: string; attributes: { address: string; pool_created_at: string; reserve_in_usd: string | null; launchpad_details?: unknown };
  relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } } };
const client = createClient({ scope: PIPELINE_SCOPE });
async function fetchPage(dex: string, page: number) {
  const now = Date.now(), w = win(dex);
  const hMin = Math.max(0, Math.floor(((now - w.to) / 3.6e6) * 1e4) / 1e4); // youngest edge, rounded outward
  const hMax = Math.ceil(((now - w.from) / 3.6e6) * 1e4) / 1e4;              // oldest edge, rounded outward
  const ev = await client.getWithEvidence<{ data: Pool[] }>("/onchain/pools/megafilter", { networks: "solana", dexes: dex,
    sort: "pool_created_at_desc", pool_created_hour_min: hMin, pool_created_hour_max: hMax, page }, "capture");
  const ts = ev.data.data.map((p) => Date.parse(p.attributes.pool_created_at));
  return { page, rawFile: ev.rawFile, fetchedAt: new Date().toISOString(), pools: ev.data.data,
    spanMin: ts.length ? (Math.max(...ts) - Math.min(...ts)) / 60_000 : null };
}

const seen = new Set<string>();
const summary: any = { day, T0: new Date(T0).toISOString(), scope: "pipeline", question: "capture", previous_snapshots: prevArg.split(","),
  margin_min: 5, pumpfun_sampling: { ...CAPTURE1, fraction: FRACTION }, expected_calls: expected, per_launchpad: {} };
const save = () => { summary.total_unique_pools = seen.size; fs.writeFileSync(sumFile, JSON.stringify(summary, null, 2)); };
try {
  for (const dex of Object.keys(DEXES)) {
    const w = win(dex);
    const s: any = (summary.per_launchpad[dex] = { window_from: new Date(w.from).toISOString(), window_to: new Date(w.to).toISOString(),
      previous_created_max: prevMax[dex], method: null, population_pages: null, pages_requested: 0, pages_fetched: 0,
      bisection_calls: 0, pages_over_maxSpanMin: [], pools_seen: 0, duplicates_in_this_capture: 0, overlap_previous: 0,
      n: 0, n_in_margin_not_in_previous: 0, outside_window: 0, created_min: null, created_max: null, complete: false });
    let pages: number[];
    if (dex === "pump-fun") {
      // Population = last non-empty page of the window, by doubling + bisection (empty page = past the end).
      const nonEmpty = async (p: number) => { s.bisection_calls++; return (await fetchPage(dex, p)).pools.length > 0; };
      let lo = 1, hi = Math.max(2, Math.ceil((RATE[dex]! * hours(dex)) / PAGE));
      while (await nonEmpty(hi)) { lo = hi; hi *= 2; }
      while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (await nonEmpty(mid)) lo = mid; else hi = mid; }
      const P = lo, k = Math.round(P * FRACTION);
      const all = Array.from({ length: P }, (_, i) => i + 1);
      for (let i = 0; i < k; i++) { const j = randomInt(i, P); [all[i], all[j]] = [all[j]!, all[i]!]; }
      pages = all.slice(0, k);
      fs.writeFileSync(sampleFile, JSON.stringify({ population_pages: P, sample: pages, fraction: FRACTION,
        window_from: s.window_from, window_to: s.window_to, drawn_at: new Date().toISOString() }));
      Object.assign(s, { population_pages: P, method: `uniform sample of ${k} pages without replacement from 1..${P} (fraction ${FRACTION.toFixed(6)}), random fetch order` });
    } else {
      pages = []; // full enumeration: pages 1.. until a page with < 20 pools
      s.method = "full enumeration of pages 1.. until a page with < 20 pools";
    }
    s.pages_requested = pages.length || null;
    for (let i = 0; dex === "pump-fun" ? i < pages.length : true; i++) {
      const page = dex === "pump-fun" ? pages[i]! : i + 1;
      if (dex !== "pump-fun" && page > MAX_FULL_PAGES) throw new Error(`STOP: ${dex} over ${MAX_FULL_PAGES} pages`);
      const pg = await fetchPage(dex, page);
      s.pages_fetched++;
      if (pg.spanMin !== null && pg.spanMin > DEXES[dex]!.maxSpanMin) s.pages_over_maxSpanMin.push({ page, spanMin: pg.spanMin });
      const lines: string[] = [];
      for (const p of pg.pools) {
        s.pools_seen++;
        const a = p.attributes, t = Date.parse(a.pool_created_at);
        if (t < w.from - 60_000 || t > w.to + 60_000) s.outside_window++;
        if (prevIds.has(p.id)) { s.overlap_previous++; continue; }
        if (seen.has(p.id)) { s.duplicates_in_this_capture++; continue; }
        seen.add(p.id);
        if (a.pool_created_at <= prevMax[dex]!) s.n_in_margin_not_in_previous++;
        lines.push(JSON.stringify({ pool_id: p.id, pool_address: a.address,
          base_token_mint: p.relationships.base_token.data.id.replace(/^solana_/, ""), dex: p.relationships.dex.data.id,
          pool_created_at: a.pool_created_at, reserve_in_usd_at_capture: a.reserve_in_usd,
          launchpad_details: a.launchpad_details ?? null, page, raw_file: pg.rawFile, captured_at: pg.fetchedAt }));
        s.n++;
        if (!s.created_min || a.pool_created_at < s.created_min) s.created_min = a.pool_created_at;
        if (!s.created_max || a.pool_created_at > s.created_max) s.created_max = a.pool_created_at;
      }
      if (lines.length) fs.appendFileSync(out, lines.join("\n") + "\n");
      if (dex !== "pump-fun" && pg.pools.length < PAGE) break;
    }
    s.complete = true;
    save();
    console.log(`${dex}: n=${s.n} pages=${s.pages_fetched} (+${s.bisection_calls} bisection) overlap=${s.overlap_previous} dups=${s.duplicates_in_this_capture} margin_new=${s.n_in_margin_not_in_previous} outside=${s.outside_window} ${s.created_min}..${s.created_max}`);
  }
} finally {
  save();
  client.close();
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
