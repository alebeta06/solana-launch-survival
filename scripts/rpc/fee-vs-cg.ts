// Does CoinGecko's token info flag the Token-2022 powers seen on-chain? (FINDINGS F1). No network.
//   node --import tsx scripts/rpc/fee-vs-cg.ts
// Spike f sample (120 tokens, CoinGecko token info read 2026-12-03): each token is put in a group by the census union —
// "fee_or_hook" = transferFeeConfig with bps > 0 OR transferHook, "none" = neither — and its is_honeypot, gt_score and
// gt_verified are tabulated per launchpad and group. Groups with n < 10 are flagged: no conclusion is drawn from them.
// Reads data/raw/rpc/census-*.jsonl (union, oldest read kept) and the f rows of data/raw/rpc/census-union.summary.json.
// Writes data/raw/rpc/fee-vs-cg.json.
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { unionCensus, type CensusFile } from "./lib/census-lib.js";

const DIR = path.join(REPO_ROOT, "data/raw/rpc"), MIN_N = 10;
const files: CensusFile[] = fs.readdirSync(DIR).filter((f) => /^census-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort()
  .map((f) => ({ day: f.slice(7, 17), rows: fs.readFileSync(path.join(DIR, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) }));
const byMint = new Map(unionCensus(files).rows.map((r) => [r.mint, r]));
const S = JSON.parse(fs.readFileSync(path.join(DIR, "census-union.summary.json"), "utf8")).contrast_f;
const ext = (r: any, n: string) => (r.extensions ?? []).find((e: any) => e.extension === n);
const count = (xs: unknown[]) => xs.reduce((m: Record<string, number>, x) => ((m[String(x)] = (m[String(x)] ?? 0) + 1), m), {});
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : null; };

const rows = S.rows.map((x: any) => {
  const a = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, x.cg_rawFile), "utf8")).data.attributes;
  const c = byMint.get(x.mint);
  if (!c) throw new Error(`${x.mint} not in the census`);
  const fee = ext(c, "transferFeeConfig"), hook = ext(c, "transferHook");
  const feeGt0 = !!fee && ((fee.newerBps ?? 0) > 0 || (fee.olderBps ?? 0) > 0);
  return { mint: x.mint, dex: x.dex, fee_bps_gt_0: feeGt0, transfer_hook: !!hook, group: feeGt0 || hook ? "fee_or_hook" : "none",
    is_honeypot: a.is_honeypot ?? null, gt_score: typeof a.gt_score === "number" ? a.gt_score : null, gt_verified: a.gt_verified ?? null, cg_rawFile: x.cg_rawFile };
});
const table = (xs: any[]) => ({ n: xs.length, small_n: xs.length < MIN_N, is_honeypot: count(xs.map((r) => r.is_honeypot)),
  gt_score_median: median(xs.map((r) => r.gt_score).filter((v: number | null): v is number => v !== null)), gt_verified: count(xs.map((r) => r.gt_verified)) });
const dexes = [...new Set(rows.map((r: any) => r.dex))].sort() as string[];
const out = { generated_at: new Date().toISOString(), generator: "scripts/rpc/fee-vs-cg.ts", calls: 0, source_f: S.source,
  census_files: files.map((f) => `data/raw/rpc/census-${f.day}.jsonl`), min_n: MIN_N,
  definition: "fee_or_hook = transferFeeConfig with olderBps or newerBps > 0, or transferHook (census union); none = neither",
  by_launchpad: Object.fromEntries(dexes.map((d) => [d, { fee_or_hook: table(rows.filter((r: any) => r.dex === d && r.group === "fee_or_hook")),
    none: table(rows.filter((r: any) => r.dex === d && r.group === "none")) }])),
  all: { fee_or_hook: table(rows.filter((r: any) => r.group === "fee_or_hook")), none: table(rows.filter((r: any) => r.group === "none")) },
  with_hook: rows.filter((r: any) => r.transfer_hook).length, rows };
fs.writeFileSync(path.join(DIR, "fee-vs-cg.json"), JSON.stringify(out, null, 2));
console.log("saved data/raw/rpc/fee-vs-cg.json");
for (const [d, g] of Object.entries({ ...out.by_launchpad, ALL: out.all }))
  for (const k of ["fee_or_hook", "none"] as const) { const t = (g as any)[k];
    if (t.n) console.log(`${d} ${k}: n ${t.n}${t.small_n ? " (n < 10)" : ""} · is_honeypot ${JSON.stringify(t.is_honeypot)} · gt_score median ${t.gt_score_median?.toFixed(2)} · gt_verified ${JSON.stringify(t.gt_verified)}`); }
console.log(`with transferHook: ${out.with_hook}`);
