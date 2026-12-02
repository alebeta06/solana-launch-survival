// Cohort address snapshot (question "snap"): capture pool addresses before megafilter prunes them
// (~7 days). Data capture only: megafilter list pages, no pool/OHLCV calls, no database.
//   tsx scripts/spike/snap-cohorts.ts edges              -> recompute last dense page per launchpad
//   tsx scripts/spike/snap-cohorts.ts capture <edges.json> <dex,dex,...> [--dry]   (sequential runs, appends)
// "Dense" page = span(newest - oldest pool_created_at) <= maxSpanMin, the same per-dex thresholds
// used in question b (~10x the page-1 span measured on 2026-12-02 18:49Z).
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { createClient, SUB_BUDGETS } from "../lib/cg.js";

const DEXES: Record<string, { maxSpanMin: number; lo: number; hi: number }> = {
  "pump-fun": { maxSpanMin: 8, lo: 12812, hi: 14218 },
  "meteora-dbc": { maxSpanMin: 130, lo: 550, hi: 634 },
  "raydium-launchlab": { maxSpanMin: 510, lo: 156, hi: 205 },
  "letsbonk-fun": { maxSpanMin: 610, lo: 40, hi: 66 },
  stonkfun: { maxSpanMin: 300, lo: 100, hi: 156 },
  "bags-fm": { maxSpanMin: 4320, lo: 32, hi: 46 },
};
const PUMP_SAMPLE = 500, MAX_FULL_PAGES = 700;
const OUT_DIR = "data/raw/snapshots";
const DAY = "2026-12-02";

type Pool = {
  id: string;
  attributes: { address: string; pool_created_at: string; reserve_in_usd: string | null; launchpad_details?: unknown };
  relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } };
};
type Page = { dex: string; page: number; pathQuery: string; rawFile: string; fetchedAt: string; pools: Pool[]; spanMin: number | null };

const client = createClient();
async function fetchPage(dex: string, page: number): Promise<Page> {
  const ev = await client.getWithEvidence<{ data: Pool[] }>("/onchain/pools/megafilter",
    { networks: "solana", dexes: dex, sort: "pool_created_at_desc", page }, "snap");
  const ts = ev.data.data.map((p) => Date.parse(p.attributes.pool_created_at));
  return { dex, page, pathQuery: ev.pathQuery, rawFile: ev.rawFile, fetchedAt: new Date().toISOString(),
    pools: ev.data.data, spanMin: ts.length ? (Math.max(...ts) - Math.min(...ts)) / 60_000 : null };
}
const isDense = (p: Page, dex: string) =>
  p.pools.length > 0 && p.spanMin !== null && p.spanMin <= DEXES[dex]!.maxSpanMin;

const [cmd, arg, flag] = process.argv.slice(2);
fs.mkdirSync(OUT_DIR, { recursive: true });
try {
  if (cmd === "edges") {
    const edges: Record<string, unknown> = {};
    for (const [dex, cfg] of Object.entries(DEXES)) {
      const lo0 = await fetchPage(dex, cfg.lo), hi0 = await fetchPage(dex, cfg.hi);
      if (!isDense(lo0, dex) || isDense(hi0, dex)) {
        edges[dex] = { error: `bounds invalid: lo ${cfg.lo} dense=${isDense(lo0, dex)}, hi ${cfg.hi} dense=${isDense(hi0, dex)}` };
        console.log(dex, edges[dex]);
        continue;
      }
      let lo = cfg.lo, hi = cfg.hi, last = lo0;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        const r = await fetchPage(dex, mid);
        if (isDense(r, dex)) { lo = mid; last = r; } else hi = mid;
      }
      const oldest = last.pools.map((p) => p.attributes.pool_created_at).sort()[0];
      edges[dex] = { lastDensePage: lo, firstSparsePage: hi, oldestOnLastDense: oldest,
        lastDenseRaw: last.rawFile, maxSpanMin: cfg.maxSpanMin, at: new Date().toISOString() };
      console.log(`${dex}: last dense page ${lo} (oldest ${oldest}), first sparse ${hi}`);
    }
    const file = path.join(OUT_DIR, `edges-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(file, JSON.stringify(edges, null, 2));
    console.log("edges:", file);
  } else if (cmd === "capture") {
    // capture <edges.json> <dex,dex,...> [--dry]. Run in several sequential processes (one at a
    // time); output is appended page by page and deduplicated across runs by pool id.
    const edges = JSON.parse(fs.readFileSync(arg!, "utf8")) as Record<string, { lastDensePage?: number }>;
    const which = (flag ?? "").split(",").filter(Boolean);
    const dry = process.argv.includes("--dry");
    for (const d of Object.keys(DEXES)) if (!edges[d]?.lastDensePage) throw new Error(`no edge for ${d}`);
    const over = Object.keys(DEXES).filter((d) => d !== "pump-fun" && edges[d]!.lastDensePage! > MAX_FULL_PAGES);
    if (over.length) throw new Error(`STOP: over ${MAX_FULL_PAGES} dense pages: ${over.join(", ")}`);
    if (!which.length || which.some((d) => !DEXES[d])) throw new Error(`dex list required, from: ${Object.keys(DEXES).join(",")}`);
    const E = edges["pump-fun"]!.lastDensePage!;
    const pagesFor = (d: string) => (d === "pump-fun" ? PUMP_SAMPLE : edges[d]!.lastDensePage!);
    const expected = which.reduce((s, d) => s + pagesFor(d), 0);
    const used = client.usage().byQuestion.snap ?? 0;
    console.log(`expected calls this run: ${expected} (${which.map((d) => `${d} ${pagesFor(d)}`).join(" + ")}); snap used ${used}/${SUB_BUDGETS.snap}`);
    if (used + expected > SUB_BUDGETS.snap) throw new Error(`STOP: ${used} + ${expected} > ${SUB_BUDGETS.snap}`);
    if (dry) { console.log("dry run: nothing fetched"); }
    else {
      const out = path.join(OUT_DIR, `cohorts-${DAY}.jsonl`);
      const sumFile = path.join(OUT_DIR, `cohorts-${DAY}.summary.json`);
      const seen = new Set<string>(fs.existsSync(out)
        ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).pool_id) : []);
      const summary = fs.existsSync(sumFile) ? JSON.parse(fs.readFileSync(sumFile, "utf8"))
        : { edges_file: arg, per_launchpad: {} as Record<string, any> };
      const save = () => {
        summary.total_unique_pools = seen.size;
        fs.writeFileSync(sumFile, JSON.stringify(summary, null, 2));
      };
      for (const dex of which) {
        if (summary.per_launchpad[dex]?.complete) throw new Error(`${dex} already captured`);
        let pages: number[];
        if (dex === "pump-fun") {
          // Uniform sample without replacement of PUMP_SAMPLE pages from 1..E (partial Fisher-Yates
          // with node:crypto randomInt), saved BEFORE fetching and fetched in that random order.
          const sampleFile = path.join(OUT_DIR, `pumpfun-sample-pages-${DAY}.json`);
          if (fs.existsSync(sampleFile)) throw new Error(`${sampleFile} exists`);
          const all = Array.from({ length: E }, (_, i) => i + 1);
          for (let i = 0; i < PUMP_SAMPLE; i++) { const j = randomInt(i, E); [all[i], all[j]] = [all[j]!, all[i]!]; }
          pages = all.slice(0, PUMP_SAMPLE);
          fs.writeFileSync(sampleFile, JSON.stringify({ population_pages: E, sample: pages, drawn_at: new Date().toISOString() }));
        } else pages = Array.from({ length: edges[dex]!.lastDensePage! }, (_, i) => i + 1);
        const s = (summary.per_launchpad[dex] = {
          method: dex === "pump-fun" ? `uniform sample of ${PUMP_SAMPLE} pages without replacement from 1..${E}, random fetch order`
            : `full enumeration of pages 1..${pages.length}`,
          lastDensePage: edges[dex]!.lastDensePage, maxSpanMin: DEXES[dex]!.maxSpanMin, pages_requested: pages.length, pages_fetched: 0,
          pages_discarded_not_dense: [] as { page: number; n: number; spanMin: number | null; rawFile: string }[],
          pools_seen: 0, duplicates_discarded: 0, n: 0, created_min: null as string | null, created_max: null as string | null,
          started_at: new Date().toISOString(), finished_at: null as string | null, complete: false, pools_per_hour: null as unknown });
        try {
          for (const page of pages) {
            const pg = await fetchPage(dex, page);
            s.pages_fetched++;
            if (!isDense(pg, dex)) { s.pages_discarded_not_dense.push({ page, n: pg.pools.length, spanMin: pg.spanMin, rawFile: pg.rawFile }); continue; }
            const lines: string[] = [];
            for (const p of pg.pools) {
              s.pools_seen++;
              if (seen.has(p.id)) { s.duplicates_discarded++; continue; }
              seen.add(p.id);
              const a = p.attributes;
              lines.push(JSON.stringify({
                pool_id: p.id, pool_address: a.address,
                base_token_mint: p.relationships.base_token.data.id.replace(/^solana_/, ""),
                dex: p.relationships.dex.data.id, pool_created_at: a.pool_created_at,
                reserve_in_usd_at_capture: a.reserve_in_usd,
                launchpad_details: a.launchpad_details ?? null, // megafilter does not return it (checked 2026-12-02)
                page, raw_file: pg.rawFile, captured_at: pg.fetchedAt,
              }));
              s.n++;
              if (!s.created_min || a.pool_created_at < s.created_min) s.created_min = a.pool_created_at;
              if (!s.created_max || a.pool_created_at > s.created_max) s.created_max = a.pool_created_at;
            }
            if (lines.length) fs.appendFileSync(out, lines.join("\n") + "\n");
          }
          s.complete = true;
        } finally {
          s.finished_at = new Date().toISOString();
          if (s.created_min && s.created_max) {
            const hours = (Date.parse(s.created_max) - Date.parse(s.created_min)) / 3_600_000;
            s.pools_per_hour = dex === "pump-fun"
              ? { note: "sample: population estimated as lastDensePage*20 over the sample's created range", est_per_hour: Math.round((E * 20) / hours) }
              : Math.round((s.n / hours) * 10) / 10;
          }
          save();
          console.log(`${dex}: complete=${s.complete} n=${s.n} pages=${s.pages_fetched}/${pages.length} discarded=${s.pages_discarded_not_dense.length} dups=${s.duplicates_discarded} ${s.created_min}..${s.created_max}`);
        }
      }
      console.log(`${out}: ${seen.size} unique pools so far`);
    }
  } else throw new Error("usage: edges | capture <edges.json> <dex,...> [--dry]");
} finally {
  client.close();
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
