// Revivals at matched age (FINDINGS F4): the megafilter 30 d tail cut to the hours since creation the cohort has. No network.
//   node --import tsx scripts/pipeline/revivals-age.ts [--lote test]
// Rebuilds each tail token's hourly series from the OHLCV already saved by naive.ts (curve until the completion hour + destination
// from it, same as `naive.ts analyze`), checks it reproduces naive-summary.json at the full horizon, then applies deathOf with
// lastObservedHour = the cohort's max / median observed hour (all launchpads, and pump-fun only). The cohort side uses
// data/derived/<lote>/tokens.jsonl + series.jsonl cut to the same hours. Writes data/derived/<lote>/revivals-age.json.
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { deathOf, QUIET_H } from "../../src/survival/death.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";

const lote = process.argv[2] === "--lote" && process.argv[3] ? process.argv[3] : "test";
const dir = path.join(REPO_ROOT, "data/derived", lote);
const H = 3600;
const rd = (f: string) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, f), "utf8"));
const jsonl = (f: string) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2; };

// --- tail series (same reconstruction as naive.ts analyze) ---
const NAIVE = "data/raw/pipeline/naive";
const F = rd(`${NAIVE}/naive-fetch.json`), Sm = rd(`${NAIVE}/naive-summary.json`);
const oh = new Map<string, any>(F.ohlcv.map((o: any) => [o.pool_address, o]));
const candles = (o: any): number[][] => (o?.status === 200 ? rd(o.rawFile).data.attributes.ohlcv_list : []);
const fetchT = (f: string) => { const m = path.basename(f).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/)!;
  return Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) / 1000; };
const tail: { mint: string; v: number[]; loh: number }[] = Sm.rows.filter((r: any) => r.ohlcv && r.dex === "pump-fun").map((r: any) => {
  const oc = oh.get(r.pool_address), od = r.destination ? oh.get(r.destination) : undefined;
  const h0 = Math.floor(Date.parse(r.pool_created_at) / 1000 / H) * H;
  const fetch = Math.min(...[oc, od].filter(Boolean).map((o: any) => fetchT(o.rawFile)));
  const loh = (Math.floor(fetch / H) * H - H - h0) / H;
  const hc = r.completed_at ? Math.floor(Date.parse(r.completed_at) / 1000 / H) * H : Infinity;
  const v = new Array<number>(loh + 1).fill(0);
  const add = (cs: number[][], keep: (t: number) => boolean) => { for (const c of cs) { const i = (c[0]! - h0) / H; if (i >= 0 && i <= loh && keep(c[0]!)) v[i]! += c[5]!; } };
  add(candles(oc), (t) => t <= hc);
  if (od) add(candles(od), (t) => t >= hc);
  const full = deathOf(v, loh), a = r.activity;
  if (loh !== a.lastObservedHour || full.status !== a.status || full.T !== a.T || full.h_star !== a.h_star || full.revivals !== a.revivals)
    throw new Error(`series of ${r.pool_address} does not reproduce naive-summary.json`);
  return { mint: r.base_token_mint, v, loh };
});
if (tail.length !== 50) throw new Error(`expected 50 tail tokens with OHLCV, got ${tail.length}`);

// --- cohort ---
const tokens = jsonl(path.join(dir, "tokens.jsonl"));
const series = new Map(jsonl(path.join(dir, "series.jsonl")).map((s: any) => [s.mint, s]));
const cohort = (lp: string | null) => tokens.filter((t: any) => lp === null || t.launchpad === lp)
  .map((t: any) => ({ mint: t.mint, v: (series.get(t.mint) as any).volumes as number[], loh: t.lastObservedHour as number }));
const all = cohort(null), pf = cohort("pump-fun");

// Revivals with observation cut at hour L (a token observed less than L keeps its own horizon).
const at = (xs: { v: number[]; loh: number }[], L: number | null) => {
  const d = xs.map((x) => deathOf(x.v, L === null ? x.loh : Math.min(L, x.loh)));
  const risk = d.filter((r, i) => r.status === "dead" && (L === null ? xs[i]!.loh : Math.min(L, xs[i]!.loh)) > r.h_star + QUIET_H);
  return { n: xs.length, status: d.reduce((m: any, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}),
    at_risk: risk.length, revived: risk.filter((r) => r.revivals > 0).length,
    revival_hours_total: risk.reduce((s, r) => s + r.revivals, 0) };
};

const lohAll = all.map((x) => x.loh), lohPf = pf.map((x) => x.loh);
const H_ = { cohort_all_max: Math.max(...lohAll), cohort_all_median: Math.floor(median(lohAll)),
  cohort_pumpfun_max: Math.max(...lohPf), cohort_pumpfun_median: Math.floor(median(lohPf)) };
const horizons = Object.fromEntries(Object.entries(H_).map(([k, L]) => [k, { L,
  tail_pumpfun_30d: at(tail, L), cohort_all: at(all, L), cohort_pumpfun: at(pf, L) }]));

// Fisher's exact test, two-sided (sum of the tables no more likely than the observed one, relative tolerance 1e-7 as R's fisher.test).
// Table: [[a, b], [c, d]] = [[revived, not revived] of group 1, [revived, not revived] of group 2].
const lnF: number[] = [0]; const lnFact = (n: number) => { while (lnF.length <= n) lnF.push(lnF[lnF.length - 1]! + Math.log(lnF.length)); return lnF[n]!; };
export function fisherTwoSided(a: number, b: number, c: number, d: number): number {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
  const p = (x: number) => Math.exp(lnFact(r1) + lnFact(r2) + lnFact(c1) + lnFact(n - c1) - lnFact(n) - lnFact(x) - lnFact(r1 - x) - lnFact(c1 - x) - lnFact(r2 - c1 + x));
  const pObs = p(a);
  let s = 0;
  for (let x = Math.max(0, c1 - r2); x <= Math.min(r1, c1); x++) { const px = p(x); if (px <= pObs * (1 + 1e-7)) s += px; }
  return Math.min(1, s);
}
const fisher = (label: string, g1: string, x: ReturnType<typeof at>, g2: string, y: ReturnType<typeof at>, L: number) => {
  const table = [[x.revived, x.at_risk - x.revived], [y.revived, y.at_risk - y.revived]];
  return { label, L, groups: [g1, g2], table_revived_not: table, p_two_sided: fisherTwoSided(table[0]![0]!, table[0]![1]!, table[1]![0]!, table[1]![1]!) };
};
const hm = horizons.cohort_all_median!, hp = horizons.cohort_pumpfun_median!;
const fisher_tests = [
  fisher("main: matched at the cohort's median observed hour", "tail_pumpfun_30d", hm.tail_pumpfun_30d, "cohort_all", hm.cohort_all, hm.L),
  fisher("pump-fun vs pump-fun: matched at the pump-fun cohort's median observed hour", "tail_pumpfun_30d", hp.tail_pumpfun_30d, "cohort_pumpfun", hp.cohort_pumpfun, hp.L),
];
// Known answer (Fisher's tea tasting, [[3,1],[1,3]] → 0.4857): the run fails if the function drifts.
if (Math.abs(fisherTwoSided(3, 1, 1, 3) - 0.48571) > 1e-4) throw new Error("fisherTwoSided self-check failed");

const out = { generated_at: new Date().toISOString(), generator: "scripts/pipeline/revivals-age.ts", calls: 0,
  sources: [`${NAIVE}/naive-fetch.json (+ raw OHLCV it lists)`, `${NAIVE}/naive-summary.json`, `data/derived/${lote}/{tokens,series}.jsonl`],
  definition: `revival = sustained hour after h* + ${QUIET_H}; at risk = dead with more than ${QUIET_H} h observed after h*; ` +
    "L = last observed hour since creation (h = 0 = creation candle); a token observed less than L keeps its own horizon; margin 0; X = $10",
  check: "tail series rebuilt from raw OHLCV reproduce status, T, h*, revivals of naive-summary.json for 50/50 at the full horizon",
  cohort_observed_hours: { all: { n: lohAll.length, min: Math.min(...lohAll), median: median(lohAll), max: Math.max(...lohAll) },
    pumpfun: { n: lohPf.length, min: Math.min(...lohPf), median: median(lohPf), max: Math.max(...lohPf) },
    tail_pumpfun_30d: { n: tail.length, min: Math.min(...tail.map((x) => x.loh)), max: Math.max(...tail.map((x) => x.loh)) } },
  full_horizon: { tail_pumpfun_30d: at(tail, null), cohort_all: at(all, null), cohort_pumpfun: at(pf, null) },
  horizons, fisher_tests };
writeJsonAtomic(path.join(dir, "revivals-age.json"), out);
console.log(JSON.stringify(out, null, 1));
