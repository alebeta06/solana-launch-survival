// `o` by launchpad (docs/pipeline-plan.md § H-TM), with no call: reads the checkpoints of the end-to-end test
// (data/raw/pipeline/run/test) and of the H-TM sample (data/raw/pipeline/run/htm/htm.jsonl).
//   node --import tsx scripts/pipeline/o-measure.ts
// Writes data/derived/htm/o-by-launchpad.json (+ .md). run.ts --dry-run reads the json for its estimates.
// o = extra pools per token (token as BASE, neither curve nor destination) according to tokens/{mint}/pools.
// It is measured only on the end-to-end tokens (50 random per launchpad); the H-TM sample is forced towards
// extra pools, so it only enters the count of NOT graduated tokens with extra pools (reported apart).
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { Checkpoint, writeJsonAtomic } from "./lib/checkpoint.js";
import { extraPools, LAUNCHPADS, type PoolRec, type TokenMultiRec } from "./lib/cg-parse.js";
import { clopperPearson } from "./lib/htm.js";
import type { PopulationRow } from "./lib/population.js";
import { loteView } from "./lib/run-lote.js";

const E2E_DIR = path.join(REPO_ROOT, "data/raw/pipeline/run/test");
const HTM_DIR = path.join(REPO_ROOT, "data/raw/pipeline/run/htm");
const POP_ALL = path.join(REPO_ROOT, "data/raw/pipeline/run/all/population.summary.json");
const OUT = path.join(REPO_ROOT, "data/derived/htm/o-by-launchpad");
/** [inferido] docs/pipeline-plan.md § b: captures 3 and 4 (224,6 pools/h × 96 h and × 72 h), split by the 12-04 mix. */
const INFERRED_CAPTURES = { cap3: 21_564, cap4: 16_172 } as const;

const readJsonl = <T>(f: string) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

// ---- end-to-end (random) -----------------------------------------------------------------------------------------
const rows = readJsonl<PopulationRow>(path.join(E2E_DIR, "run-rows.jsonl"));
const view = loteView(E2E_DIR, rows);
const poolsCp = new Checkpoint(path.join(E2E_DIR, "pools.jsonl"), () => {});
poolsCp.load({ readOnly: true });

interface Tok { mint: string; launchpad: string; graduated: boolean; extras: string[]; extras_with_volume: string[]; tp_pages: number }
const e2e: Tok[] = view.map((t) => {
  if (!t.tp) throw new Error(`e2e token ${t.mint} without tokens/{mint}/pools answer`);
  const extras = extraPools(t.mint, t.tp, t.curve, t.destination).map((e) => e.address);
  const pages = (poolsCp.get(`tp:${t.mint}`)?.pages as number | undefined) ?? 1;
  return { mint: t.mint, launchpad: t.launchpad, graduated: t.destination !== null, extras,
    extras_with_volume: extras.filter((a) => { const v = t.volume.get(a); return v === undefined || v === null || v > 0; }), tp_pages: pages };
});

const byLp = Object.fromEntries(LAUNCHPADS.map((lp) => {
  const ts = e2e.filter((t) => t.launchpad === lp);
  const n = ts.length, withExtra = ts.filter((t) => t.extras.length > 0);
  const k = withExtra.length, pools = ts.reduce((s, t) => s + t.extras.length, 0);
  const [lo, hi] = clopperPearson(k, n);
  const perTokenWithExtra = k ? pools / k : 0;
  return [lp, {
    n, k_with_extra: k, share_with_extra: round(k / n), share_ci95: [round(lo), round(hi)],
    extra_pools: pools, o: round(pools / n),
    /** [inferido] upper estimate: CP upper of "has some extra pool" × extra pools per token that has some (≥ 1) */
    o_high: round(hi * Math.max(1, perTokenWithExtra)),
    k_with_extra_volume: ts.filter((t) => t.extras_with_volume.length > 0).length,
    graduated: ts.filter((t) => t.graduated).length,
    with_extra_not_graduated: withExtra.filter((t) => !t.graduated).length,
    with_extra_graduated: withExtra.filter((t) => t.graduated).length,
    tp_extra_pages: ts.reduce((s, t) => s + (t.tp_pages - 1), 0),
    tokens_with_extra: withExtra.map((t) => ({ mint: t.mint, graduated: t.graduated, extras: t.extras, with_volume: t.extras_with_volume })),
  }];
}));

// ---- H-TM sample (forced): only the graduation status of tokens with extra pools ---------------------------------
interface SampleEntry { mint: string; launchpad: string | null; group: string; curve: string; destination: string | null; graduated?: boolean }
const sampleDoc = JSON.parse(fs.readFileSync(path.join(HTM_DIR, "htm-sample.json"), "utf8")) as { tokens: SampleEntry[] };
const htmCp = new Checkpoint(path.join(HTM_DIR, "htm.jsonl"), () => {});
htmCp.load({ readOnly: true });
const inE2e = new Set(e2e.map((t) => t.mint));
const sample = sampleDoc.tokens.filter((s) => !inE2e.has(s.mint) && htmCp.get(`tp:${s.mint}`)?.status === "ok").map((s) => {
  const tp = htmCp.get(`tp:${s.mint}`)!.pools as PoolRec[];
  const curveRec = tp.find((p) => p.address === s.curve);
  // graduation as of 12-06 from the curve's launchpad_details in the same answer; else the sample's (spike § e)
  const ld = curveRec?.launchpad_details ?? null;
  const graduated = ld ? ld.completed : !!s.destination;
  const destination = ld ? (ld.completed ? ld.destination : null) : s.destination;
  return { mint: s.mint, launchpad: s.launchpad ?? "?", group: s.group, graduated, graduation_source: ld ? "tokens/{mint}/pools 12-06 (curve launchpad_details)" : "htm-sample.json (spike § e)",
    extras: extraPools(s.mint, tp, s.curve, destination).map((e) => e.address) };
});
interface SampleLp { n: number; with_extra: number; with_extra_not_graduated: number; tokens_with_extra_not_graduated: { mint: string; group: string; extras: string[]; graduation_source: string }[] }
const sampleByLp: Record<string, SampleLp> = Object.fromEntries([...LAUNCHPADS, "?"].map((lp) => {
  const ts = sample.filter((t) => t.launchpad === lp), w = ts.filter((t) => t.extras.length > 0);
  return [lp, { n: ts.length, with_extra: w.length, with_extra_not_graduated: w.filter((t) => !t.graduated).length,
    tokens_with_extra_not_graduated: w.filter((t) => !t.graduated).map((t) => ({ mint: t.mint, group: t.group, extras: t.extras, graduation_source: t.graduation_source })) }];
}).filter(([, v]) => (v as { n: number }).n > 0));

// ---- tokens/multi?include=top_pools: which pool is its (single) top pool? (H-TM tokens: e2e + sample) --------------
const tmOfSample = new Map<string, TokenMultiRec>();
for (const l of htmCp.withPrefix("tm:")) if (l.status === "ok") for (const [m, v] of Object.entries(l.tokens as Record<string, TokenMultiRec>)) tmOfSample.set(m, v);
const htmTokens = [
  ...view.map((t) => ({ mint: t.mint, launchpad: t.launchpad, set: "e2e", curve: t.curve, destination: t.destination, tm: t.tm ?? null, tp: t.tp! })),
  ...sampleDoc.tokens.filter((s) => !inE2e.has(s.mint) && htmCp.get(`tp:${s.mint}`)?.status === "ok")
    .map((s) => ({ mint: s.mint, launchpad: s.launchpad ?? "?", set: "sample", curve: s.curve, destination: s.destination, tm: tmOfSample.get(s.mint) ?? null, tp: htmCp.get(`tp:${s.mint}`)!.pools as PoolRec[] })),
].filter((t) => t.tm !== null);
const topRole = htmTokens.map((t) => {
  const id = t.tm!.top_pool_ids[0] ?? null;
  const rec = t.tp.find((p) => p.address === id);
  const base = t.tm!.pools.find((p) => p.address === id)?.base ?? rec?.base ?? null;
  const role = id === null ? "none" : id === t.curve ? "curve" : id === t.destination ? "destination" : base === t.mint ? "other, token as base" : base === null ? "other, base unknown" : "other, token as quote";
  const withR = t.tp.filter((p) => p.reserve_usd !== null);
  const maxR = withR.length ? withR.reduce((a, b) => (b.reserve_usd! > a.reserve_usd! ? b : a)).address : null;
  return { mint: t.mint, launchpad: t.launchpad, set: t.set, top_pool: id, top_pools_n: t.tm!.top_pool_ids.length, role, dex: rec?.dex ?? null, top_is_max_reserve_in_tp: maxR === null ? null : maxR === id };
});
const tmTop = {
  n: topRole.length, note: "same answers as data/derived/htm/htm-report.json (tokens/multi and tokens/{mint}/pools asked seconds to minutes apart: reserves can move in between)",
  single_top_pool: topRole.filter((t) => t.top_pools_n === 1).length,
  by_role: Object.fromEntries([...new Set(topRole.map((t) => t.role))].map((r) => [r, topRole.filter((t) => t.role === r).length])),
  top_is_max_reserve_in_tp: { yes: topRole.filter((t) => t.top_is_max_reserve_in_tp === true).length, no: topRole.filter((t) => t.top_is_max_reserve_in_tp === false).length },
  neither_curve_nor_destination: topRole.filter((t) => t.role.startsWith("other")),
};

// ---- o weighted by each lote's population ------------------------------------------------------------------------
const pop = (JSON.parse(fs.readFileSync(POP_ALL, "utf8")) as { written_per_cohort_launchpad: Record<string, Record<string, number>> }).written_per_cohort_launchpad;
const c1 = pop["2026-12-02"]!, c2 = pop["2026-12-04"]!;
const tot2 = Object.values(c2).reduce((s, x) => s + x, 0);
const inferred = (lp: string) => (INFERRED_CAPTURES.cap3 + INFERRED_CAPTURES.cap4) * (c2[lp]! / tot2);
const weighted = (N: (lp: string) => number) => {
  const n = LAUNCHPADS.reduce((s, lp) => s + N(lp), 0);
  const f = (k: "o" | "o_high") => round(LAUNCHPADS.reduce((s, lp) => s + N(lp) * byLp[lp]![k], 0) / n);
  return { tokens: Math.round(n), o: f("o"), o_high: f("o_high"), extra_ohlcv_calls: Math.round(LAUNCHPADS.reduce((s, lp) => s + N(lp) * byLp[lp]!.o, 0)) };
};

const report = {
  generated_at: new Date().toISOString(),
  generator: "scripts/pipeline/o-measure.ts",
  calls: 0,
  inputs: { e2e: "data/raw/pipeline/run/test/{run-rows,pm,pools,ohlcv}.jsonl", sample: "data/raw/pipeline/run/htm/{htm-sample.json,htm.jsonl}", population: "data/raw/pipeline/run/all/population.summary.json" },
  definitions: {
    o: "extra pools per token: pools of tokens/{mint}/pools?include_inactive_source=true where the token is the BASE and the pool is neither the curve nor the graduation destination (pools/multi launchpad_details); e2e tokens only (50 random per launchpad, cohort 12-02, pilots excluded)",
    share_ci95: "Clopper-Pearson 95 % of 'has some extra pool'",
    o_high: "[inferido] CP upper × extra pools per token among those that have some (≥ 1)",
    with_volume: "extra pool with OHLCV hour volume > 0 (unknown counted as volume)",
    graduated: "e2e: pools/multi of the curve (run/test pm.jsonl, 12-06); sample: curve launchpad_details in its 12-06 tokens/{mint}/pools answer when present, else htm-sample.json (spike § c/e; see sample_forced.graduation_source)",
  },
  e2e: { n: e2e.length, by_launchpad: byLp, total: { k_with_extra: e2e.filter((t) => t.extras.length).length, extra_pools: e2e.reduce((s, t) => s + t.extras.length, 0),
    with_extra_not_graduated: e2e.filter((t) => t.extras.length && !t.graduated).length,
    not_graduated: (() => { const ng = e2e.filter((t) => !t.graduated), k = ng.filter((t) => t.extras.length).length; const [lo, hi] = clopperPearson(k, ng.length); return { n: ng.length, k_with_extra: k, share_ci95: [round(lo), round(hi)] }; })() } },
  sample_forced: { n: sample.length, note: "forced towards extra pools (htm-sample.ts groups A–D): not a rate", by_launchpad: sampleByLp,
    graduation_source: Object.fromEntries([...new Set(sample.map((t) => t.graduation_source))].map((k) => [k, sample.filter((t) => t.graduation_source === k).length])),
    total: { with_extra: sample.filter((t) => t.extras.length).length, with_extra_not_graduated: sample.filter((t) => t.extras.length && !t.graduated).length } },
  tokens_multi_top_pool: tmTop,
  weighted: {
    lote1: { cohorts: ["2026-12-02"], source: "[medido] population 12-02", ...weighted((lp) => c1[lp]!) },
    lote2: { cohorts: ["2026-12-04", "cap3", "cap4"], source: "[medido] 12-04 + [inferido] cap3 21.564 and cap4 16.172 split by the 12-04 launchpad mix", ...weighted((lp) => c2[lp]! + inferred(lp)),
      population_by_launchpad: Object.fromEntries(LAUNCHPADS.map((lp) => [lp, Math.round(c2[lp]! + inferred(lp))])) },
  },
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
writeJsonAtomic(`${OUT}.json`, report);

const pc = (x: number) => `${(100 * x).toFixed(1)} %`;
const md = [
  "# `o` por launchpad (pools extra por token, `tokens/{mint}/pools`)", "",
  `Generado por \`scripts/pipeline/o-measure.ts\` el ${report.generated_at}, sin llamadas. Datos: \`data/derived/htm/o-by-launchpad.json\`.`, "",
  "| launchpad | n | con pool extra (k) | % [IC 95 % CP] | pools extra | `o` | `o` alto [inf] | con volumen | graduados | k sin graduar | páginas 2+ de tp |",
  "|---|---|---|---|---|---|---|---|---|---|---|",
  ...LAUNCHPADS.map((lp) => { const x = byLp[lp]!; return `| ${lp} | ${x.n} | ${x.k_with_extra} | ${pc(x.share_with_extra)} [${pc(x.share_ci95[0]!)} – ${pc(x.share_ci95[1]!)}] | ${x.extra_pools} | ${x.o.toFixed(3)} | ${x.o_high.toFixed(3)} | ${x.k_with_extra_volume} | ${x.graduated} | ${x.with_extra_not_graduated} | ${x.tp_extra_pages} |`; }),
  "", "Muestra forzada de H-TM (no es una tasa): tokens con pools extra y sin graduar, por launchpad:", "",
  "| launchpad | n | con pool extra | sin graduar |", "|---|---|---|---|",
  ...Object.entries(sampleByLp).map(([lp, x]) => `| ${lp} | ${x.n} | ${x.with_extra} | ${x.with_extra_not_graduated} |`),
  "", `No graduados de punta a punta con algún pool extra: ${report.e2e.total.not_graduated.k_with_extra} de ${report.e2e.total.not_graduated.n} (IC 95 % CP ${pc(report.e2e.total.not_graduated.share_ci95[0]!)} – ${pc(report.e2e.total.not_graduated.share_ci95[1]!)}).`,
  "", `tokens/multi: 1 solo top_pool en ${tmTop.single_top_pool} de ${tmTop.n}; papel de ese pool: ${Object.entries(tmTop.by_role).map(([k, v]) => `${k} ${v}`).join(" · ")}; coincide con el de mayor reserve_in_usd de tokens/{mint}/pools en ${tmTop.top_is_max_reserve_in_tp.yes} de ${tmTop.n}.`,
  "", `\`o\` ponderado: lote 1 ${report.weighted.lote1.o.toFixed(4)} (alto ${report.weighted.lote1.o_high.toFixed(4)}) sobre ${report.weighted.lote1.tokens} tokens · lote 2 ${report.weighted.lote2.o.toFixed(4)} (alto ${report.weighted.lote2.o_high.toFixed(4)}) sobre ${report.weighted.lote2.tokens} [inf].`,
];
fs.writeFileSync(`${OUT}.md`, md.join("\n") + "\n");
console.log(md.join("\n"));
