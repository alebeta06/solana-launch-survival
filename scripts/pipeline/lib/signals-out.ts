// signals.json and chain.json (web/lib/schemas.ts) from tokens.jsonl + the on-chain census + the hourly series. Pure
// builders; scripts/pipeline/derive-signals.ts reads the files, validates with SCHEMAS and writes. Plan and decisions:
// docs/signals-plan.md (6-dic). One test per (signal, launchpad): launchpads are never pooled.
//   P1 (survive the first hour): only what is known at creation → census (program, extensions fixed at mint init).
//   P2 (landmark +1 h, reach 7 d; 14 d descriptive): only hour 0 of the series. Q2 graduated_1h was dropped before seeing
//   the real data (redundant with Q1, decision 10): its value function stays, only to measure that overlap.
// A mint missing from the census (or a token without series) has the signal null = "no data", never 0.
import { clusterBootstrapDiffS, sAt, type GroupedClusterObs } from "../../../src/survival/bootstrap.js";
import { kaplanMeier, MIN_AT_RISK, type SurvivalAt } from "../../../src/survival/km.js";
import { landmark, LANDMARK_H } from "../../../src/survival/landmark.js";
import { signalTable, type SignalRow } from "../../../src/survival/signals.js";
import type { ChainFile, SignalsFile } from "../../../web/lib/schemas.js";
import { ALPHA, PAGE_SAMPLED } from "./findings-out.js";
import type { TokenRow } from "./tokens.js";

type Meta = SignalsFile["meta"];
type Entry = SignalsFile["signals"][number];
type Value = 0 | 1 | null;

export const P1_HORIZON_H = 1;
/** P2 horizons in hours since creation; on the landmark set they are shifted by LANDMARK_H (168 → 167). */
export const P2_HORIZON_H = 168, P2_SECONDARY_H = 336;
/** P2, DESCRIPTIVE only (13-dic): S with / without 24 h after the landmark (25 h since creation). Not a test: m and every status unchanged. */
export const P2_EARLY_SINCE_LANDMARK_H = 24;
/** A pair is testable with at least this many tokens with AND without the signal. */
export const MIN_GROUP = MIN_AT_RISK;
export const SIGNAL_BOOTSTRAP = { B: 4000, seed: 20261207 } as const;

export interface CensusRow {
  mint: string; dex?: string; slot?: number | null; exists: boolean; program?: string | null; parsed_type?: string | null;
  mintAuthority?: string | null; freezeAuthority?: string | null;
  extensions?: { extension: string; olderBps?: number | null; newerBps?: number | null }[];
}
/** What a signal may see of a token: the census row and hour 0. Nothing later than +1 h ever enters here. */
export interface SignalInputs { census: CensusRow | null; h0: number | null; vol0: number | null }

/** The only door from the data to the signals: census row, start of hour 0 and the volume of hour 0. */
export function signalInputs(tokens: readonly TokenRow[], series: ReadonlyMap<string, { h0: number; volumes: readonly number[] }>,
  census: ReadonlyMap<string, CensusRow>): Map<string, SignalInputs> {
  return new Map(tokens.map((t) => {
    const s = series.get(t.mint);
    return [t.mint, { census: census.get(t.mint) ?? null, h0: s ? s.h0 : null, vol0: s && s.volumes.length ? s.volumes[0]! : null }];
  }));
}

export interface SignalDef { id: string; label: string; question: "P1" | "P2"; launchpads: readonly string[] }
export const SIGNAL_DEFS: readonly SignalDef[] = [
  { id: "token2022", label: "Mint on the Token-2022 program", question: "P1", launchpads: ["meteora-dbc", "raydium-launchlab", "pump-fun"] },
  { id: "transfer_fee", label: "Token-2022 transfer fee > 0 bps", question: "P1", launchpads: ["stonkfun", "raydium-launchlab", "meteora-dbc"] },
  { id: "vol_h0_high", label: "Hour-0 volume above the launchpad median (median over the tokens alive at +1 h)", question: "P2",
    launchpads: ["pump-fun", "meteora-dbc", "raydium-launchlab", "letsbonk-fun", "stonkfun", "bags-fm"] },
];
/** Q2, out before testing (decision 10): launchpads where it would have been testable. */
export const Q2_LAUNCHPADS = ["meteora-dbc", "bags-fm"] as const;
/** Number of tests (signal, launchpad) fixed before computing anything: m of the Bonferroni threshold. */
export const M_TESTS = SIGNAL_DEFS.reduce((s, d) => s + d.launchpads.length, 0);

const validMint = (c: CensusRow | null) => c !== null && c.exists && c.parsed_type === "mint";
const ext = (c: CensusRow, name: string) => (c.extensions ?? []).find((e) => e.extension === name);

export function token2022Of(c: CensusRow | null): Value {
  if (!validMint(c)) return null;
  return c!.program === "spl-token-2022" ? 1 : c!.program === "spl-token" ? 0 : null;
}
/** Same definition as census-analyze.ts: transferFeeConfig with older or newer bps > 0. */
export function transferFeeOf(c: CensusRow | null): Value {
  if (!validMint(c)) return null;
  const e = ext(c!, "transferFeeConfig");
  return e && ((e.newerBps ?? 0) > 0 || (e.olderBps ?? 0) > 0) ? 1 : 0;
}
/** completed_at before the end of hour 0 (h0 = start of the creation candle, unix s). */
export function graduated1hOf(completedAt: string | null, h0: number | null): Value {
  if (h0 === null) return null;
  return completedAt !== null && Date.parse(completedAt) / 1000 < h0 + 3600 ? 1 : 0;
}
export function median(xs: readonly number[]): number | null {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : null;
}

/**
 * Signal values of one pair's population. P2 populations are the landmark set; the Q1 median is computed on it,
 * from hour 0 only (no outcome enters, beyond being alive at +1 h, which is known at the landmark).
 */
export function signalValues(id: string, pop: readonly TokenRow[], inputs: ReadonlyMap<string, SignalInputs>): Map<string, Value> {
  const inp = (t: TokenRow) => inputs.get(t.mint) ?? { census: null, h0: null, vol0: null };
  if (id === "token2022") return new Map(pop.map((t) => [t.mint, token2022Of(inp(t).census)]));
  if (id === "transfer_fee") return new Map(pop.map((t) => [t.mint, transferFeeOf(inp(t).census)]));
  if (id === "graduated_1h") return new Map(pop.map((t) => [t.mint, graduated1hOf(t.completed_at, inp(t).h0)]));
  if (id === "vol_h0_high") {
    const med = median(pop.map((t) => inp(t).vol0).filter((v): v is number => v !== null));
    return new Map(pop.map((t) => { const v = inp(t).vol0; return [t.mint, v === null || med === null ? null : v > med ? 1 : 0]; }));
  }
  throw new Error(`unknown signal ${id}`);
}

/** Tokens alive at +1 h with both Q1 and Q2 known, and how many of them have the same value in both (per launchpad). */
export function q1q2Overlap(tokens: readonly TokenRow[], inputs: ReadonlyMap<string, SignalInputs>, launchpads: readonly string[] = Q2_LAUNCHPADS) {
  return launchpads.map((lp) => {
    // alive at the landmark: in KM with T > L (the same filter as landmark())
    const pop = tokens.filter((t) => t.launchpad === lp && (t.status === "dead" || t.status === "censored") && t.T! > LANDMARK_H);
    const q1 = signalValues("vol_h0_high", pop, inputs), q2 = signalValues("graduated_1h", pop, inputs);
    const both = pop.filter((t) => q1.get(t.mint) !== null && q2.get(t.mint) !== null);
    return { launchpad: lp, n: both.length, same: both.filter((t) => q1.get(t.mint) === q2.get(t.mint)).length };
  });
}

const sOf = (s: SurvivalAt) => (s.noData ? null : s.S);
/** Rows of a group still at risk after the horizon (the count behind a "fewer than 30 at risk" S). */
const atRiskOf = (s: SurvivalAt) => s.atRiskRows;
/** Sign of a difference as the direction of S with the signal vs without: > 0 higher, < 0 lower. */
const direction = (x: number): "higher" | "lower" | "none" => (x > 0 ? "higher" : x < 0 ? "lower" : "none");
/**
 * First hour at which S_with − S_without changes sign (zeros ignored), walking whole hours in (landmark, horizon], i.e. 1..horizon on
 * the pair's time scale (P2: hours since the landmark; P1: since creation, so with its 1 h horizon P1 never crosses: hour 0, the deaths
 * at T = 0, is not part of the walk), ONLY at hours where both groups have ≥ minAtRisk rows at risk after that hour (the "no data"
 * rule: no S it withholds is ever used). No minimum |ΔS|. null = no change of sign. (Decision of 12-dic, option b.)
 */
export function crossingHour(withRows: readonly { T: number; event: 0 | 1 }[], withoutRows: readonly { T: number; event: 0 | 1 }[],
  horizon: number, minAtRisk = MIN_AT_RISK): { first_h: number } | null {
  const kw = kaplanMeier(withRows).steps, kn = kaplanMeier(withoutRows).steps;
  let prev = 0;
  for (let h = 1; h <= horizon; h++) {
    if (withRows.filter((r) => r.T > h).length < minAtRisk || withoutRows.filter((r) => r.T > h).length < minAtRisk) continue;
    const d = sAt(kw, h) - sAt(kn, h), sign = d > 0 ? 1 : d < 0 ? -1 : 0;
    if (sign === 0) continue;
    if (prev !== 0 && sign !== prev) return { first_h: h };
    prev = sign;
  }
  return null;
}
/** Log-rank O − E of the "with" group (groups are passed as { with, without }): < 0 = fewer deaths than expected. */
export function oMinusEWith(lr: { groups: string[]; observed: number[]; expected: number[] }): number {
  const i = lr.groups.indexOf("with");
  if (i < 0) throw new Error("log-rank without a 'with' group");
  return lr.observed[i]! - lr.expected[i]!;
}
const period = (rows: readonly TokenRow[]) => {
  const ts = rows.map((t) => t.pool_created_at).sort();
  return { from: ts[0]!, to: ts.at(-1)! };
};
const fmt = (x: number, d = 4) => Number(x.toPrecision(d)).toString();

export function buildSignals(tokens: readonly TokenRow[], inputs: ReadonlyMap<string, SignalInputs>,
  excluded: NonNullable<SignalsFile["excluded_before_testing"]>, meta: Omit<Meta, "n">): SignalsFile {
  const inKm = tokens.filter((t) => t.status === "dead" || t.status === "censored");
  if (!inKm.length) throw new Error("signals: no token in KM (nothing to test, and no period to publish)");
  const thr = ALPHA / M_TESTS;
  const signals: Entry[] = [];
  for (const def of SIGNAL_DEFS) for (const lp of def.launchpads) {
    const lpRows = inKm.filter((t) => t.launchpad === lp);
    const p2 = def.question === "P2";
    // Unweighted, like km.json: logRank treats weights as frequency weights, so pump-fun's sampling weight (1/fraction)
    // would multiply n and shrink p. Within a launchpad the weight is constant per cohort (see the plan, open point).
    const obs = lpRows.map((t) => ({ t, T: t.T!, event: (t.status === "dead" ? 1 : 0) as 0 | 1 }));
    const pop = p2 ? landmark(obs, LANDMARK_H) : obs;
    const values = signalValues(def.id, pop.map((o) => o.t), inputs);
    const rows: (SignalRow & { t: TokenRow })[] = pop.map((o) => ({ ...o, signals: { [def.id]: values.get(o.t.mint) ?? null } }));
    const horizon = p2 ? P2_HORIZON_H - LANDMARK_H : P1_HORIZON_H;
    const main = signalTable(rows, [def.id], horizon, { alpha: ALPHA }).signals[0]!;
    const known = rows.filter((r) => r.signals[def.id] !== null);
    const nWith = main.n_with_signal, nWithout = main.n - nWith;
    const testable = nWith >= MIN_GROUP && nWithout >= MIN_GROUP;
    const lr = main.logrank;
    const passes = testable && lr ? lr.p < thr : null;
    const km = { with: sOf(main.km.with), without: sOf(main.km.without) };
    const entry: Entry = {
      id: `${def.id}@${lp}`, label: def.label, question: def.question, status: "discarded", discard_reason: null,
      horizon_h: p2 ? P2_HORIZON_H : P1_HORIZON_H, n: main.n, n_positive: nWith, precision: main.precision, recall: main.recall,
      excluded_censored: main.excluded_censored,
      period: period(known.length ? known.map((r) => r.t) : lpRows.length ? lpRows : inKm),
      // Not testable (< MIN_GROUP in a group): no χ² and no p are published (decision 9), only the reason.
      logrank: testable && lr ? { chi2: lr.chi2, df: lr.df, p: lr.p } : { chi2: null, df: 0, p: null },
      passes_bonferroni: passes, launchpad: lp, km, km_at_risk: { with: atRiskOf(main.km.with), without: atRiskOf(main.km.without) },
      // Direction of the effect: sign of O − E of the "with" group (fewer deaths than expected = higher survival); for pump-fun it
      // is replaced below by the sign of the page bootstrap's diff_S. Not testable → null (no statistic is published, decision 9).
      effect: testable && lr ? { direction: direction(-oMinusEWith(lr)), source: "logrank_o_minus_e", o_minus_e: oMinusEWith(lr) } : null,
    };
    if (p2) {
      const sec = signalTable(rows, [def.id], P2_SECONDARY_H - LANDMARK_H, { alpha: ALPHA }).signals[0]!;
      entry.secondary_horizon = { horizon_h: P2_SECONDARY_H, n: sec.n, precision: sec.precision, recall: sec.recall,
        excluded_censored: sec.excluded_censored, km: { with: sOf(sec.km.with), without: sOf(sec.km.without) },
        km_at_risk: { with: atRiskOf(sec.km.with), without: atRiskOf(sec.km.without) } };
      const early = signalTable(rows, [def.id], P2_EARLY_SINCE_LANDMARK_H, { alpha: ALPHA }).signals[0]!;
      entry.early_horizon = { since_landmark_h: P2_EARLY_SINCE_LANDMARK_H, horizon_h: LANDMARK_H + P2_EARLY_SINCE_LANDMARK_H, n: early.n,
        km: { with: sOf(early.km.with), without: sOf(early.km.without) }, km_at_risk: { with: atRiskOf(early.km.with), without: atRiskOf(early.km.without) } };
    }
    let keep = passes === true;
    if (PAGE_SAMPLED.has(lp)) {
      entry.logrank_assumes_independence = true;
      // The decision uses the raw KM S of each group (testable already means ≥ MIN_GROUP tokens per group): the "no data"
      // rule (< 30 at risk AFTER the horizon) would blank a group where almost all die, i.e. exactly a strong signal.
      // The published km.with / km.without keep the "no data" rule.
      const grp = (v: 0 | 1) => known.filter((r) => r.signals[def.id] === v);
      const diff = testable ? sAt(kaplanMeier(grp(1)).steps, horizon) - sAt(kaplanMeier(grp(0)).steps, horizon) : null;
      const level = 1 - thr;
      let boot = { lower: null as number | null, upper: null as number | null, invalid: 0 };
      if (testable && diff !== null) {
        const g: GroupedClusterObs[] = known.map((r) => ({ T: r.T, event: r.event, cluster: r.t.cluster ?? r.t.mint, group: r.signals[def.id] as 0 | 1 }));
        boot = clusterBootstrapDiffS(g, horizon, { ...SIGNAL_BOOTSTRAP, alpha: thr });
      }
      const excludesZero = boot.lower === null || boot.upper === null ? null : boot.lower > 0 || boot.upper < 0;
      entry.cluster_bootstrap = { level, ...SIGNAL_BOOTSTRAP, diff_S: diff, ci_low: boot.lower, ci_high: boot.upper, excludes_zero: excludesZero, invalid_resamples: boot.invalid };
      entry.effect = diff === null ? null : { direction: direction(diff), source: "page_bootstrap_diff_S", o_minus_e: null };
      keep = testable && excludesZero === true;
      if (!keep) entry.discard_reason = !testable || diff === null ? null
        : excludesZero === null ? "page bootstrap without valid resamples"
          : `page-bootstrap CI of S_with − S_without at ${fmt(level * 100, 5)}% = [${fmt(boot.lower!)}, ${fmt(boot.upper!)}] includes 0`;
    } else if (!keep && testable) {
      entry.discard_reason = lr ? `log-rank p = ${fmt(lr.p)} ≥ Bonferroni threshold ${fmt(thr)}` : "log-rank undefined (no event in the pair)";
    }
    // Do the curves cross before the horizon? (shown next to the direction; a crossing makes a whole-curve direction partial)
    if (entry.effect) entry.effect.crosses = crossingHour(known.filter((r) => r.signals[def.id] === 1), known.filter((r) => r.signals[def.id] === 0), horizon);
    if (!testable) entry.discard_reason = `not testable: ${nWith} with the signal and ${nWithout} without (minimum ${MIN_GROUP} in each group)`
      + (main.n_missing_signal ? `; ${main.n_missing_signal} without data` : "");
    if (keep) { entry.status = "kept"; entry.discard_reason = null; }
    signals.push(entry);
  }
  return {
    meta: { ...meta, n: inKm.length, params: { ...meta.params, min_at_risk: MIN_AT_RISK } }, kind: "signals",
    multiple_testing: { signals_tested: signals.length, alpha: ALPHA, bonferroni_threshold: ALPHA / signals.length },
    signals, excluded_before_testing: excluded,
  };
}

// ---- chain.json (F1) ---------------------------------------------------------------------------------------------
export interface ContrastFRow { chain_found: boolean; chain_mint_authority: string | null; chain_freeze_authority: string | null;
  cg_mint_authority: string | null; cg_freeze_authority: string | null }

export function buildChain(census: readonly CensusRow[], contrastF: readonly ContrastFRow[], meta: Omit<Meta, "n">): ChainFile {
  const lps = [...new Set(census.map((c) => c.dex ?? "unknown"))].sort();
  const has = (c: CensusRow, n: string) => (ext(c, n) ? 1 : 0);
  const per_launchpad = lps.map((lp) => {
    const rows = census.filter((c) => (c.dex ?? "unknown") === lp);
    const sum = (f: (c: CensusRow) => number) => rows.reduce((s, c) => s + (validMint(c) ? f(c) : 0), 0);
    return { launchpad: lp, n_mints: rows.length, token2022: sum((c) => (c.program === "spl-token-2022" ? 1 : 0)),
      mint_or_freeze_active: sum((c) => (c.mintAuthority || c.freezeAuthority ? 1 : 0)), transfer_fee_gt0: sum((c) => transferFeeOf(c) ?? 0),
      transfer_hook: sum((c) => has(c, "transferHook")), permanent_delegate: sum((c) => has(c, "permanentDelegate")),
      mint_close_authority: sum((c) => has(c, "mintCloseAuthority")), default_account_state: sum((c) => has(c, "defaultAccountState")) };
  });
  const slots = census.map((c) => c.slot).filter((s): s is number => typeof s === "number");
  return {
    meta: { ...meta, n: census.length }, kind: "chain",
    slot_range: { from: Math.min(...slots), to: Math.max(...slots) }, per_launchpad,
    contrast_b: { n: contrastF.length,
      revoked_onchain: contrastF.filter((r) => r.chain_found && r.chain_mint_authority === null && r.chain_freeze_authority === null).length,
      coingecko_null: contrastF.filter((r) => r.cg_mint_authority === null && r.cg_freeze_authority === null).length },
  };
}
