// data/findings/{km,naive,signals,chain}.json (what the web reads) from the derived lotes, with NO network call:
//   node --import tsx scripts/pipeline/publish.ts --lotes 1,2              (dry-run: computes, validates, writes nothing)
//   node --import tsx scripts/pipeline/publish.ts --lotes 1,2 --write      (writes data/findings/, only from a clean tree)
//   node --import tsx scripts/pipeline/publish.ts --lotes test --out <dir> --write   (the test lote, never to data/findings)
// Reads data/derived/<lote>/{tokens,series}.jsonl (+ the rule params of its km.json) and the same global inputs as
// derive-signals.ts (census, spike f, contrast (b), run/test datum of Q2) and naive-counts.json.
// The lotes are NEVER combined through their results: KM, the page bootstrap, the log-rank and chain are recomputed on the
// union of the ROWS with the same builders (buildKm, buildSignals, buildChain). naive.json keeps one confusion set per lote
// (each lote has its own download time); megafilter by age is one snapshot, copied once.
// Any failed check → nothing is written.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SCHEMAS, type ChainFile, type KmFile, type NaiveFile, type SignalsFile } from "../../web/lib/schemas.js";
import { REPO_ROOT } from "../lib/budget.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";
import { loadMegafilter, naiveLabel, NOT_STUDY_LOTES } from "./derive.js";
import { type CensusSet, excludedBeforeTesting, loadCensus, q2OverlapDatum } from "./derive-signals.js";
import { buildKm, buildNaive, checkSamplingFractions, downloadRange, ruleParams, type MegafilterSnapshot } from "./lib/findings-out.js";
import { buildChain, buildSignals, M_TESTS, MIN_GROUP, P1_HORIZON_H, P2_HORIZON_H, P2_SECONDARY_H, SIGNAL_BOOTSTRAP, SIGNAL_DEFS,
  signalInputs, type CensusRow, type ContrastFRow } from "./lib/signals-out.js";
import { MARGIN_H, type TokenRow } from "./lib/tokens.js";
import { MAX_AGE_MS } from "./lib/population.js";

export interface SeriesLine { mint: string; h0: number; volumes: number[] }
export interface LoteInput { lote: string; tokens: TokenRow[]; series: SeriesLine[]; params: Record<string, unknown>; derived_at: string }
export interface Pilots { mints: ReadonlySet<string>; pools: ReadonlySet<string>; listed: number }
export interface Context {
  census: CensusSet;
  spikeF: unknown;
  contrastF: { source: string; rows: ContrastFRow[] };
  q2Datum: string;
  megafilter: MegafilterSnapshot;
  pilots: Pilots;
  code: { commit: string; dirty: boolean };
  generated_at: string;
}
/** Lotes that are not the study (derive.ts marks them): never combined, never in data/findings/. */
export { NOT_STUDY_LOTES };

export interface Findings { km: KmFile; naive: NaiveFile; signals: SignalsFile; chain: ChainFile }

/** Rule parameters every lote must share with the current code (else: re-run derive.ts on that lote). */
export const RULE_KEYS = ["margin_h", "active_hour_usd", "sustain_window_h", "quiet_h", "min_at_risk"] as const;
const currentRule = (): Record<string, unknown> => ({ ...ruleParams, margin_h: MARGIN_H });

const listOf = (xs: readonly string[]) => `${xs.length} (${xs.slice(0, 10).join(", ")}${xs.length > 10 ? ", …" : ""})`;
const poolsOf = (t: TokenRow) => [t.curve, ...(t.destination ? [t.destination] : []), ...t.extra_pools];

/** A pool held by two study tokens: the extra pool of its base token and the curve or destination of the other leg. */
export interface SharedPool { pool: string; base_mint: string; other_mint: string; other_role: "curve" | "destination" }

/**
 * Every check that does not need the census. Throws on the first failure, with counts and the first examples.
 * A pool may be in two tokens ONLY when both legs are study tokens: it is an extra pool of one (extraPools keeps only pools
 * whose base is that token) and the curve or destination of the other (one of its legs). Any other sharing (two curves or
 * destinations, two extras, three tokens) fails. The allowed ones are returned, to be published.
 */
export function checkLotes(lotes: readonly LoteInput[], pilots: Pilots): { shared_pools: SharedPool[] } {
  if (!lotes.length) throw new Error("--lotes: at least one lote");
  const names = lotes.map((l) => l.lote);
  if (new Set(names).size !== names.length) throw new Error(`lote listed twice: ${names.join(",")}`);
  const notStudy = names.filter((n) => NOT_STUDY_LOTES.has(n));
  if (notStudy.length && names.length > 1)
    throw new Error(`the ${notStudy.join(", ")} lote is never combined with another (not the study: its mints are in the study's lotes)`);
  const rule = currentRule();
  for (const l of lotes) {
    const bad = RULE_KEYS.filter((k) => l.params[k] !== rule[k]);
    if (bad.length) throw new Error(`lote ${l.lote}: derived with another rule (${bad.map((k) => `${k} ${String(l.params[k])} ≠ ${String(rule[k])}`).join(", ")}): re-run derive.ts --lote ${l.lote}`);
  }
  // duplicates: mint (within and across lotes), any pool in two tokens (but the study pairs above), a cohort in two lotes
  const mintAt = new Map<string, string>(), cohortAt = new Map<string, string>();
  const holders = new Map<string, { mint: string; role: "curve" | "destination" | "extra" }[]>();
  const dupMints: string[] = [], dupPools: string[] = [], dupCohorts: string[] = [];
  for (const l of lotes) {
    const cohorts = new Set(l.tokens.map((t) => t.cohort));
    for (const c of cohorts) { const prev = cohortAt.get(c); if (prev !== undefined) dupCohorts.push(`${c} (${prev}, ${l.lote})`); else cohortAt.set(c, l.lote); }
    for (const t of l.tokens) {
      const prev = mintAt.get(t.mint);
      if (prev !== undefined) { dupMints.push(`${t.mint} (${prev}, ${l.lote})`); continue; }
      mintAt.set(t.mint, l.lote);
      const roles = [{ p: t.curve, role: "curve" as const }, ...(t.destination ? [{ p: t.destination, role: "destination" as const }] : []),
        ...t.extra_pools.map((p) => ({ p, role: "extra" as const }))];
      for (const { p, role } of roles) {
        const hs = holders.get(p) ?? [];
        if (!hs.some((h) => h.mint === t.mint)) hs.push({ mint: t.mint, role });
        holders.set(p, hs);
      }
    }
  }
  const shared_pools: SharedPool[] = [];
  for (const [p, hs] of holders) {
    if (hs.length < 2) continue;
    const base = hs.filter((h) => h.role === "extra"), other = hs.filter((h) => h.role !== "extra");
    if (hs.length === 2 && base.length === 1 && other.length === 1)
      shared_pools.push({ pool: p, base_mint: base[0]!.mint, other_mint: other[0]!.mint, other_role: other[0]!.role as "curve" | "destination" });
    else dupPools.push(`${p} (${hs.map((h) => `${h.mint} as ${h.role}`).join(", ")})`);
  }
  if (dupMints.length) throw new Error(`duplicate mints: ${listOf(dupMints)}`);
  if (dupPools.length) throw new Error(`pools in two tokens: ${listOf(dupPools)}`);
  if (dupCohorts.length) throw new Error(`a cohort in two lotes: ${listOf(dupCohorts)}`);
  const pilotHits = lotes.flatMap((l) => l.tokens).filter((t) => pilots.mints.has(t.mint) || poolsOf(t).some((p) => pilots.pools.has(p)));
  if (pilotHits.length) throw new Error(`pilot tokens in the lotes (by mint or by pool): ${listOf(pilotHits.map((t) => t.mint))}`);
  for (const l of lotes) {
    const seriesMints = new Set(l.series.map((s) => s.mint));
    if (seriesMints.size !== l.series.length) throw new Error(`lote ${l.lote}: a mint twice in series.jsonl`);
  }
  shared_pools.sort((a, b) => (a.pool < b.pool ? -1 : a.pool > b.pool ? 1 : 0));
  return { shared_pools };
}

/** Canonical order of the union (launchpad, cohort, mint): the result never depends on the order of the lotes. */
export const canonical = (tokens: readonly TokenRow[]) =>
  [...tokens].sort((a, b) => a.launchpad.localeCompare(b.launchpad) || a.cohort.localeCompare(b.cohort) || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));

/** The four findings files from the lotes. Pure: no fs, no git. Throws → nothing to write. */
export function combine(lotes: readonly LoteInput[], ctx: Context): { files: Findings; report: Record<string, unknown> } {
  const { shared_pools } = checkLotes(lotes, ctx.pilots);
  const union = canonical(lotes.flatMap((l) => l.tokens));
  const sampling = checkSamplingFractions(union); // over the UNION: throws when pump-fun fractions differ > 10 %
  const byMint = new Map(ctx.census.rows.map((c) => [c.mint, c]));
  const notInCensus = union.filter((t) => (t.status === "dead" || t.status === "censored") && !byMint.has(t.mint)).map((t) => t.mint);
  if (notInCensus.length) throw new Error(`tokens in KM without a census row (run the census first): ${listOf(notInCensus)}`);
  const series = new Map(lotes.flatMap((l) => l.series).map((s) => [s.mint, s]));
  const isTest = lotes.some((l) => NOT_STUDY_LOTES.has(l.lote));
  const lotesMeta = lotes.map((l) => ({ lote: l.lote, n: l.tokens.length, cohorts: [...new Set(l.tokens.map((t) => t.cohort))].sort(),
    derived_at: l.derived_at, download: downloadRange(l.tokens) ?? null }));
  const names = lotes.map((l) => l.lote).join(",");
  const base = { schema_version: 1 as const, generated_at: ctx.generated_at, generator: "scripts/pipeline/publish.ts" };
  // max_age_at_capture_h: a capture also takes the pools megafilter still lists that are younger than this (spike.md § Regla de análisis)
  const common = { lotes: lotesMeta, test_sample: isTest, code: ctx.code, margin_h: MARGIN_H, max_age_at_capture_h: MAX_AGE_MS / 3.6e6, pumpfun_fractions: sampling.by_cohort,
    pumpfun_fraction_spread: sampling.relative_spread, pilots_check: { listed: ctx.pilots.listed, matched: 0 },
    shared_pools: { n: shared_pools.length, rule: "a pool in two tokens only as the extra pool of its base token and the curve or destination of the other study token; its volume counts for both", pools: shared_pools } };
  const note = isTest ? "TEST SAMPLE, NOT THE STUDY. " : "";
  const query = `${note}union of the rows of data/derived/{${names}}/tokens.jsonl (deathOf, X = 10 USD; sensitivity X = 100 USD), recomputed together`;

  const km = SCHEMAS.km.parse(buildKm(union, { ...base, query, params: { ...common } }));
  const naive = SCHEMAS.naive.parse(buildNaive(lotes.map((l) => ({ lote: l.lote, label: naiveLabel(l.lote), tokens: canonical(l.tokens) })), ctx.megafilter,
    { ...base, query: `${note}one confusion set per batch (never pooled): data/derived/{${names}}/tokens.jsonl, reserve of the same pass`, params: { ...common } }));
  const signalsUnion = buildSignals(union, signalInputs(union, series, byMint),
    excludedBeforeTesting(ctx.census, ctx.spikeF, ctx.q2Datum), {
      ...base, query: `${query} + series hour 0 + pools/multi completed_at + on-chain census (${ctx.census.files.join(", ")})`,
      params: { ...common, landmark_h: 1, horizons_h: { P1: P1_HORIZON_H, P2: P2_HORIZON_H, P2_descriptive: P2_SECONDARY_H }, min_group: MIN_GROUP, m: M_TESTS,
        page_bootstrap: { ...SIGNAL_BOOTSTRAP, launchpads: ["pump-fun"] }, pairs: SIGNAL_DEFS.map((d) => ({ id: d.id, question: d.question, launchpads: d.launchpads })),
        plan: "docs/signals-plan.md" } });
  const signals = SCHEMAS.signals.parse(lotes.length > 1 ? { ...signalsUnion, by_lote: signalsByLote(lotes, signalsUnion, series, byMint) } : signalsUnion);
  const chain = SCHEMAS.chain.parse(buildChain(ctx.census.rows, ctx.contrastF.rows, {
    ...base, query: `getMultipleAccounts (Helius, jsonParsed) of every mint in the cohort snapshots: ${ctx.census.files.join(", ")}; contrast (b): ${ctx.contrastF.source} vs the census`,
    params: { census_files: ctx.census.files, contrast_source: ctx.contrastF.source, includes_pilot_mints: true, code: ctx.code } }));

  const v = km.variants.find((x) => x.main)!;
  const report = {
    lotes: lotesMeta, tokens: union.length, code: ctx.code,
    checks: { duplicates: 0, shared_pools, pilots: 0, pumpfun_fractions: sampling.by_cohort, pumpfun_fraction_spread: sampling.relative_spread,
      census_files: ctx.census.files, in_km_without_census: 0, rule: Object.fromEntries(RULE_KEYS.map((k) => [k, currentRule()[k]])) },
    km: { n: km.meta.n, launchpads: v.launchpads.map((l) => ({ launchpad: l.launchpad, n_tokens: l.n_tokens, n_in_km: l.n_in_km, n_out_of_km: l.n_out_of_km,
      n_dead_T0: l.n_dead_T0, sampling_fraction: l.sampling_fraction })) },
    naive: { n: naive.meta.n, sets: naive.confusion_sets.map((s) => ({ label: s.label, download: s.download ?? null, n: s.rows.filter((r) => r.reserve_threshold_usd === 0).reduce((a, r) => a + r.n, 0) })),
      excluded: naive.meta.params.excluded, megafilter_t0: ctx.megafilter.t0 },
    signals: { n: signals.meta.n, tested: signals.multiple_testing.signals_tested, kept: signals.signals.filter((s) => s.status === "kept").length,
      bonferroni_threshold: signals.multiple_testing.bonferroni_threshold },
    chain: { n: chain.meta.n, slot_range: chain.slot_range },
  };
  return { files: { km, naive, signals, chain }, report };
}

/**
 * DESCRIPTIVE table of the signals by lote: the same builder on each lote's rows alone (its own landmark median, its own page
 * bootstrap), then the union's published tests. Shows whether an effect holds across weekly cohorts; never a test (m unchanged).
 */
export function signalsByLote(lotes: readonly LoteInput[], union: SignalsFile, series: ReadonlyMap<string, SeriesLine>, byMint: ReadonlyMap<string, CensusRow>) {
  const meta = { schema_version: 1 as const, generated_at: union.meta.generated_at, generator: union.meta.generator, query: "by lote", params: {} };
  const sorted = [...lotes].sort((x, y) => x.lote.localeCompare(y.lote)); // the table never depends on the order of --lotes
  const runs = [...sorted.map((l) => { const ts = canonical(l.tokens); return { lote: l.lote, file: buildSignals(ts, signalInputs(ts, series, byMint), [], meta) }; }),
    { lote: "union", file: union }];
  return {
    note: "descriptive: each lote alone and the union, same builder; the tests are the union's (signals), and these rows do not count in m. " +
      "vol_h0_high uses the median hour-0 volume of each lote's own population, so in its rows the threshold of a lote differs from the union's",
    lotes: runs.map((r) => r.lote),
    rows: union.signals.map((s) => ({ id: s.id, per: runs.map((r) => {
      const e = r.file.signals.find((x) => x.id === s.id)!;
      return { lote: r.lote, status: e.status, p: e.logrank.p, n: e.n, effect: e.effect?.direction ?? null };
    }) })),
  };
}

// ---- I/O ---------------------------------------------------------------------------------------------------------
const jsonl = <T>(f: string): T[] => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);

export function readLote(root: string, lote: string): LoteInput {
  if (!/^[A-Za-z0-9_-]+$/.test(lote)) throw new Error(`bad lote name: ${lote}`);
  const dir = path.join(root, "data/derived", lote);
  for (const f of ["tokens.jsonl", "series.jsonl", "km.json"])
    if (!fs.existsSync(path.join(dir, f))) throw new Error(`lote ${lote}: missing data/derived/${lote}/${f} (run derive.ts --lote ${lote})`);
  const km = JSON.parse(fs.readFileSync(path.join(dir, "km.json"), "utf8")) as { meta: { generated_at: string; params: Record<string, unknown> } };
  return { lote, tokens: jsonl<TokenRow>(path.join(dir, "tokens.jsonl")), series: jsonl<SeriesLine>(path.join(dir, "series.jsonl")),
    params: km.meta.params, derived_at: km.meta.generated_at };
}

export function readPilots(root: string): Pilots {
  const p = JSON.parse(fs.readFileSync(path.join(root, "data/raw/pilot/pilot-tokens.json"), "utf8")) as { tokens: { base_token_mint: string; pool_address: string }[] };
  return { mints: new Set(p.tokens.map((t) => t.base_token_mint)), pools: new Set(p.tokens.map((t) => t.pool_address)), listed: p.tokens.length };
}

export function gitState(root: string): { commit: string; dirty: boolean } {
  const git = (...a: string[]) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8" }).trim();
  return { commit: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain").length > 0 };
}

export const FINDINGS_DIR = "data/findings";

export interface MainDeps { root?: string; now?: () => Date; code?: (root: string) => { commit: string; dirty: boolean }; log?: (s: string) => void }

export function main(argv: string[], deps: MainDeps = {}) {
  const root = deps.root ?? REPO_ROOT, log = deps.log ?? console.log;
  let lotes: string[] = [], out = FINDINGS_DIR, write = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--lotes" && argv[i + 1]) lotes = argv[++i]!.split(",").filter(Boolean);
    else if (a === "--out" && argv[i + 1]) out = argv[++i]!;
    else if (a === "--write") write = true;
    else if (a === "--dry-run") write = false;
    else throw new Error(`unknown argument: ${a}`);
  }
  const outDir = path.resolve(root, out), findings = path.resolve(root, FINDINGS_DIR);
  const code = (deps.code ?? gitState)(root);
  if (write && code.dirty) throw new Error("--write refuses a dirty working tree (meta.params.code must name a commit that has this code): commit first");
  const notStudy = lotes.filter((l) => NOT_STUDY_LOTES.has(l));
  if (write && outDir === findings && notStudy.length) throw new Error(`the ${notStudy.join(", ")} lote is never written to data/findings/`);
  const raw = path.join(root, "data/raw");
  if (write && (outDir + path.sep).startsWith(raw + path.sep)) throw new Error(`refusing to write under data/raw/: ${outDir}`);

  const loaded = lotes.map((l) => readLote(root, l));
  const contrast = JSON.parse(fs.readFileSync(path.join(root, "data/raw/rpc/census-union.summary.json"), "utf8")).contrast_f as { source: string; rows: ContrastFRow[] };
  const ctx: Context = {
    census: loadCensus(root), spikeF: JSON.parse(fs.readFileSync(path.join(root, "data/raw/spike/f/summary.json"), "utf8")),
    contrastF: { source: contrast.source, rows: contrast.rows }, q2Datum: q2OverlapDatum(root), megafilter: loadMegafilter(root),
    pilots: readPilots(root), code, generated_at: (deps.now ?? (() => new Date()))().toISOString(),
  };
  const { files, report } = combine(loaded, ctx);
  const changes = Object.fromEntries((Object.keys(files) as (keyof Findings)[]).map((k) => {
    const f = path.join(outDir, `${k}.json`);
    if (!fs.existsSync(f)) return [k, "new"];
    const strip = (x: any) => JSON.stringify({ ...x, meta: { ...x.meta, generated_at: null } });
    return [k, strip(JSON.parse(fs.readFileSync(f, "utf8"))) === strip(files[k]) ? "unchanged" : "changed"];
  }));
  log(JSON.stringify({ mode: write ? "write" : "dry-run", out: path.relative(root, outDir) || ".", changes, ...report }, null, 2));
  if (write) for (const k of Object.keys(files) as (keyof Findings)[]) writeJsonAtomic(path.join(outDir, `${k}.json`), files[k]);
  return { files, report, written: write, outDir };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const r = main(process.argv.slice(2)); console.error(`publish: ${r.written ? `wrote ${path.relative(REPO_ROOT, r.outDir)}/{km,naive,signals,chain}.json` : "dry-run, nothing written"} (0 calls)`); }
  catch (e) { console.error(`publish: ${(e as Error).message}`); process.exitCode = 1; }
}
