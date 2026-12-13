// Stage 6 (minimal): km.json and naive.json from tokens.jsonl, in the web's format (web/lib/schemas.ts). Pure builders;
// derive.ts validates with SCHEMAS and writes. signals.json is the next step.
import { clusterBootstrapS, type ClusterObs } from "../../../src/survival/bootstrap.js";
import { ACTIVE_HOUR_USD, lastSustainedCensoring, QUIET_H, SUSTAIN_USD, SUSTAIN_WINDOW_H } from "../../../src/survival/death.js";
import { kaplanMeier, MIN_AT_RISK, survivalAt, type SurvObs } from "../../../src/survival/km.js";
import type { KmFile, NaiveFile } from "../../../web/lib/schemas.js";
import { LAUNCHPADS } from "./cg-parse.js";
import { atSustain, SENSITIVITY_USD, type TokenRow } from "./tokens.js";

export const HORIZONS_H = [1, 6, 24, 168, 336] as const;
export const RESERVE_THRESHOLDS_USD = [0, 100, 1000] as const;
export const ALPHA = 0.05;
export const BOOTSTRAP = { B: 2000, seed: 20261206 } as const;
/** Launchpads sampled by megafilter page (bootstrap by page); the rest are full enumerations (Greenwood). */
export const PAGE_SAMPLED = new Set(["pump-fun"]);

/** Max relative spread (max − min) / min of the pump-fun sampling fractions for unweighted rows (docs/signals-plan.md, decision 8). */
export const MAX_FRACTION_SPREAD = 0.1;

/**
 * KM and the signals use unweighted rows. That is only valid while every capture in the lote sampled pump-fun at about the same
 * fraction. Fraction of a token = 1 / weight. Throws (never weights in silence) when the spread exceeds MAX_FRACTION_SPREAD.
 */
export function checkSamplingFractions(tokens: readonly TokenRow[]): { by_cohort: Record<string, number>; relative_spread: number } {
  const by_cohort: Record<string, number> = {};
  for (const t of tokens) {
    if (!PAGE_SAMPLED.has(t.launchpad)) continue;
    const f = 1 / t.weight;
    const prev = by_cohort[t.cohort];
    if (prev !== undefined && Math.abs(prev - f) > 1e-12) throw new Error(`sampling: cohort ${t.cohort} has two pump-fun fractions (${prev}, ${f})`);
    by_cohort[t.cohort] = f;
  }
  const fs = Object.values(by_cohort);
  const relative_spread = fs.length ? (Math.max(...fs) - Math.min(...fs)) / Math.min(...fs) : 0;
  if (relative_spread > MAX_FRACTION_SPREAD + 1e-9) // float tolerance: exactly 10 % passes
    throw new Error(`sampling: pump-fun fractions differ by ${(100 * relative_spread).toFixed(1)} % relative between captures `
      + `(${JSON.stringify(by_cohort)}) > ${100 * MAX_FRACTION_SPREAD} %: unweighted KM and signals are not valid; weight km.json and the signals (decision 8 of docs/signals-plan.md)`);
  return { by_cohort, relative_spread };
}

/**
 * Sampling fraction of a launchpad over all its cohorts: n / Σ weight (weight = 1 / fraction of the token's cohort). With one
 * cohort it is that cohort's fraction. Only a published figure: the KM rows stay UNWEIGHTED (checkSamplingFractions bounds the
 * spread); the per-cohort fractions go in meta.params.pumpfun_fractions.
 */
export function pooledFraction(rows: readonly Pick<TokenRow, "weight">[]): number {
  return rows.length / rows.reduce((s, r) => s + r.weight, 0);
}

type Meta = KmFile["meta"];
type KmPoint = KmFile["variants"][number]["launchpads"][number]["curve"][number];

/** Exact binomial bounds where Greenwood is undefined: S = 1 with n at risk and no death, or S = 0. */
export function exactEdgeCi(S: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  if (S >= 1) return [Math.pow(ALPHA / 2, 1 / n), 1];
  if (S <= 0) return [0, 1 - Math.pow(ALPHA / 2, 1 / n)];
  throw new Error("exactEdgeCi only for S ∈ {0, 1}");
}

export interface KmStats { ci_exact_edges: number; ci_widened_to_include_S: number }

/** A token as one KM variant sees it: the old-rule variant has its own status ("no_info") and T. */
export type KmRow = Pick<TokenRow, "launchpad" | "T" | "cluster" | "mint" | "weight"> & { status: string };

/** n_out_of_km = every observed token the variant leaves out of KM (main: not_followed_48h; old rule: no_info). */
export function kmLaunchpad(lp: string, all: readonly KmRow[], stats: KmStats) {
  const rows = all.filter((t) => t.launchpad === lp);
  const inKm = rows.filter((t) => t.status === "dead" || t.status === "censored");
  const obs: (SurvObs & ClusterObs)[] = inKm.map((t) => ({ T: t.T!, event: t.status === "dead" ? 1 : 0, cluster: t.cluster ?? t.mint }));
  const km = kaplanMeier(obs);
  const sampled = PAGE_SAMPLED.has(lp);
  const times = [...new Set([...km.steps.map((s) => s.t), ...HORIZONS_H])].sort((a, b) => a - b);
  const boot = sampled && obs.length ? new Map(clusterBootstrapS(obs, times, { ...BOOTSTRAP, alpha: ALPHA }).map((c) => [c.t, c])) : null;
  const ci = (t: number, S: number, lower: number | null, upper: number | null, nRisk: number): [number, number] => {
    let lo: number, hi: number;
    if (boot) ({ lower: lo, upper: hi } = boot.get(t)!);
    else if (lower !== null && upper !== null) [lo, hi] = [lower, upper];
    else { stats.ci_exact_edges++; [lo, hi] = exactEdgeCi(S, nRisk); }
    if (lo > S || hi < S) { stats.ci_widened_to_include_S++; lo = Math.min(lo, S); hi = Math.max(hi, S); }
    return [lo, hi];
  };
  const after = (t: number) => obs.filter((o) => o.T > t).length;
  const curve: KmPoint[] = km.steps.map((s) => {
    const noData = after(s.t) < MIN_AT_RISK;
    const [lo, hi] = noData ? [null, null] : ci(s.t, s.S, s.lower, s.upper, s.atRiskRows);
    return { t_h: s.t, S: noData ? null : s.S, ci_low: lo, ci_high: hi, n_at_risk: s.atRiskRows, events: s.events, censored: s.censored, no_data: noData };
  });
  if (!curve.length) curve.push({ t_h: 0, S: null, ci_low: null, ci_high: null, n_at_risk: 0, events: 0, censored: 0, no_data: true });
  const horizons = HORIZONS_H.map((h) => {
    const s = survivalAt(km, obs, h, MIN_AT_RISK);
    const events = obs.filter((o) => o.event === 1 && o.T <= h).length, censored = obs.filter((o) => o.event === 0 && o.T <= h).length;
    if (s.noData) return { t_h: h, horizon_h: h, S: null, ci_low: null, ci_high: null, n_at_risk: s.atRiskRows, events, censored, no_data: true };
    const step = [...km.steps].reverse().find((x) => x.t <= h);
    const [lo, hi] = ci(h, s.S, s.lower, s.upper, step ? step.atRiskRows : obs.length);
    return { t_h: h, horizon_h: h, S: s.S, ci_low: lo, ci_high: hi, n_at_risk: s.atRiskRows, events, censored, no_data: false };
  });
  return {
    launchpad: lp, sampled, sampling_fraction: sampled && rows.length ? pooledFraction(rows) : null,
    n_tokens: rows.length, n_in_km: inKm.length, n_out_of_km: rows.filter((t) => t.status !== "dead" && t.status !== "censored" && t.status !== "unobserved").length,
    n_dead_T0: rows.filter((t) => t.status === "dead" && t.T === 0).length, curve, horizons,
  };
}

/** NOT publishable: S at each horizon with no minimum at risk (internal check of the curve's shape on small samples). */
export function rawHorizons(tokens: readonly TokenRow[]) {
  return LAUNCHPADS.filter((lp) => tokens.some((t) => t.launchpad === lp)).map((lp) => {
    const obs: SurvObs[] = tokens.filter((t) => t.launchpad === lp && (t.status === "dead" || t.status === "censored")).map((t) => ({ T: t.T!, event: t.status === "dead" ? 1 : 0 }));
    const km = kaplanMeier(obs);
    return { launchpad: lp, n_in_km: obs.length, dead: obs.filter((o) => o.event === 1).length, censored: obs.filter((o) => o.event === 0).length,
      horizons: HORIZONS_H.map((h) => { const s = survivalAt(km, obs, h, 1); return { horizon_h: h, S: s.noData ? null : s.S, at_risk_after: s.atRiskRows, publishable: s.atRiskRows >= MIN_AT_RISK }; }) };
  });
}

/** What n_out_of_km counts in the variants censored at download − 48 h. */
export const OUT_OF_KM_ADMIN = "not followed 48 h: fewer than 48 h observed and not dead (C = lastObservedHour − 48 < 0)";

/** km.json's note on the old-rule variant (sensitivity only). */
export const LAST_SUSTAINED_NOTE = "censoring at the last sustained hour is informative (censored tokens are the ones that went quiet); the main variant censors every token at download − 48 h";
export const OUT_OF_KM_LAST_SUSTAINED = "no info (rule before 13 Dec): h* = −1 and fewer than 48 h observed";

/** The token under the rule before 13-dic (censored at its last sustained hour h*), X = 10 USD. Unobserved stays so. */
export function atLastSustained(t: TokenRow): KmRow {
  if (t.status === "unobserved") return t;
  if (t.h_star === null) throw new Error(`token ${t.mint}: ${t.status} without h_star`);
  return { ...t, ...lastSustainedCensoring({ status: t.status, T: t.T, h_star: t.h_star }) };
}

export const ruleParams = { active_hour_usd: ACTIVE_HOUR_USD, sustain_window_h: SUSTAIN_WINDOW_H, quiet_h: QUIET_H, min_at_risk: MIN_AT_RISK, ci_level: 1 - ALPHA };

export function buildKm(tokens: readonly TokenRow[], meta: Omit<Meta, "n">): KmFile {
  const stats: KmStats = { ci_exact_edges: 0, ci_widened_to_include_S: 0 };
  const lps = LAUNCHPADS.filter((lp) => tokens.some((t) => t.launchpad === lp));
  const variant = (usd: number) => { const ts = tokens.map((t) => atSustain(t, usd)); return lps.map((lp) => kmLaunchpad(lp, ts, stats)); };
  const admin = { censoring: "download_minus_48h" as const, out_of_km: OUT_OF_KM_ADMIN, note: null };
  const variants = [{ sustain_usd: SUSTAIN_USD, main: true, ...admin, launchpads: variant(SUSTAIN_USD) },
    { sustain_usd: SENSITIVITY_USD, main: false, ...admin, launchpads: variant(SENSITIVITY_USD) },
    { sustain_usd: SUSTAIN_USD, main: false, censoring: "last_sustained_hour" as const, out_of_km: OUT_OF_KM_LAST_SUSTAINED, note: LAST_SUSTAINED_NOTE,
      launchpads: lps.map((lp) => kmLaunchpad(lp, tokens.map(atLastSustained), stats)) }]; // before meta: it fills stats
  return {
    meta: { ...meta, n: tokens.length, params: { ...meta.params, ...ruleParams, horizons_h: [...HORIZONS_H],
      ci: "Greenwood log-log; pump-fun: percentile bootstrap by megafilter page; where Greenwood is undefined (S = 0 or 1): exact binomial on the rows at risk",
      bootstrap: { ...BOOTSTRAP, launchpads: [...PAGE_SAMPLED] }, ...stats,
      not_in_km: tokens.filter((t) => t.status === "unobserved").length } },
    kind: "km",
    variants,
  };
}

type Cells = NaiveFile["confusion_sets"][number]["rows"][number]["rule"];
const cells = (xs: readonly { r: boolean; a: boolean }[]): Cells => ({
  reserve_alive_activity_alive: xs.filter((x) => x.r && x.a).length, reserve_alive_activity_dead: xs.filter((x) => x.r && !x.a).length,
  reserve_dead_activity_alive: xs.filter((x) => !x.r && x.a).length, reserve_dead_activity_dead: xs.filter((x) => !x.r && !x.a).length,
});
const aliveByReserve = (usd: number, t: number) => (t === 0 ? usd > 0 : usd >= t);

export interface MegafilterWindow { dex: string; age_d: number; n: number; window_from: string; window_to: string }

/** One group = one lote: its tokens were downloaded together, so "active now", the rule and the reserve refer to that download. */
export interface NaiveGroup { lote: string; label: string; tokens: readonly TokenRow[] }

/** First to last OHLCV request of the tokens (UTC), or undefined when none was downloaded. */
export function downloadRange(tokens: readonly TokenRow[]): { from: string; to: string } | undefined {
  const a = tokens.map((t) => t.t_ohlcv_first).filter((x): x is string => !!x).sort(), b = tokens.map((t) => t.t_ohlcv_last).filter((x): x is string => !!x).sort();
  return a.length && b.length ? { from: a[0]!, to: b.at(-1)! } : undefined;
}

/** Megafilter by age: ONE snapshot (naive.ts), copied as is and never combined; t0 = the moment the ages are counted from. */
export interface MegafilterSnapshot { t0: string | null; source: string; windows: readonly MegafilterWindow[] }

/**
 * naive.json: one confusion set per (group, reserve kind). Groups are never pooled (decision of 7-dic: each lote apart, with its
 * download range). meta.n = usable tokens over all groups; exclusions per group.
 */
export function buildNaive(groups: readonly NaiveGroup[], megafilter: MegafilterSnapshot, meta: Omit<Meta, "n">): NaiveFile {
  const usableOf = (tokens: readonly TokenRow[]) => tokens.filter((t) => (t.status === "dead" || t.status === "censored") && !t.pm_gap_flag && t.reserve.curve_usd !== null
    && (t.destination === null || t.reserve.destination_usd !== null));
  const sets = groups.flatMap(({ lote, label, tokens }) => {
    const lps = LAUNCHPADS.filter((lp) => tokens.some((t) => t.launchpad === lp));
    const usable = usableOf(tokens);
    const download = downloadRange(tokens);
    return ([["curve", "curve reserve"], ["curve+destination", "curve + destination reserve"]] as const).map(([kind, what]) => ({
      population: "cohort" as const,
      label: `${label} · ${what}`,
      lote,
      reserve: kind,
      ...(download ? { download } : {}),
      rows: lps.flatMap((lp) => RESERVE_THRESHOLDS_USD.map((th) => {
        const xs = usable.filter((t) => t.launchpad === lp);
        const res = (t: TokenRow) => t.reserve.curve_usd! + (kind === "curve" ? 0 : t.reserve.destination_usd ?? 0);
        return { launchpad: lp, reserve_threshold_usd: th, n: xs.length,
          rule: cells(xs.map((t) => ({ r: aliveByReserve(res(t), th), a: t.status === "censored" }))),
          active_now: cells(xs.map((t) => ({ r: aliveByReserve(res(t), th), a: t.active_now }))),
          revivals: { k: xs.filter((t) => t.revivals > 0).length, n: xs.length } };
      })),
      not_followed_48h: lps.map((lp) => ({ launchpad: lp, n: tokens.filter((t) => t.launchpad === lp && t.status === "not_followed_48h").length })),
    }));
  });
  const excluded = (tokens: readonly TokenRow[]) => ({ pm_gap_over_1h: tokens.filter((t) => t.pm_gap_flag).length,
    reserve_unknown: tokens.filter((t) => t.reserve.curve_usd === null || (t.destination !== null && t.reserve.destination_usd === null)).length,
    unobserved: tokens.filter((t) => t.status === "unobserved").length });
  return {
    meta: { ...meta, n: groups.reduce((s, g) => s + usableOf(g.tokens).length, 0), params: { ...meta.params, ...ruleParams, reserve_thresholds_usd: [...RESERVE_THRESHOLDS_USD],
      alive_by_rule: "deathOf censored: still at risk at C = the token's own download − 48 h; dead = an event; not_followed_48h (C < 0) outside the matrix", active_now: "some sustained hour in the last 48 observed hours",
      excluded: Object.fromEntries(groups.map((g) => [g.label, excluded(g.tokens)])),
      megafilter_by_age_source: megafilter.source, megafilter_by_age_t0: megafilter.t0 } },
    kind: "naive",
    confusion_sets: sets,
    megafilter_by_age: megafilter.windows.map((w) => ({ dex: w.dex, age_d: w.age_d, n: w.n, window_from: w.window_from, window_to: w.window_to })),
  };
}
