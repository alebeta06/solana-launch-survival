// Runtime schemas for data/findings/*.json. Every file carries its provenance (meta): the query, the parameters, the
// timestamp and n. A file that does not validate is treated as missing ("no data"), never patched.
import { z } from "zod";

const int = z.number().int().nonnegative();
const prob = z.number().min(0).max(1);
const ts = z.iso.datetime();

export const Meta = z.object({
  schema_version: z.literal(1),
  generated_at: ts,
  /** Script that wrote the file, e.g. scripts/analysis/km.ts. */
  generator: z.string().min(1),
  /** The query / data source the figures come from. */
  query: z.string().min(1),
  params: z.record(z.string(), z.unknown()),
  n: int,
  /** Development fixtures only. Must never reach a published build (scripts/check-no-synthetic.mjs). */
  synthetic: z.boolean().optional(),
  /** Present when the file belongs to the frozen snapshot used without an API key. */
  snapshot: z.object({ frozen_at: ts, note: z.string() }).optional(),
});
export type Meta = z.infer<typeof Meta>;

// ---- Kaplan-Meier per launchpad ----------------------------------------------------------------------------------
export const KmPoint = z
  .object({
    t_h: z.number().nonnegative(),
    S: prob.nullable(),
    ci_low: prob.nullable(),
    ci_high: prob.nullable(),
    n_at_risk: int,
    events: int,
    censored: int,
    /** true when fewer than the minimum at risk: S and its CI are not published ("no data"). */
    no_data: z.boolean(),
  })
  .refine((p) => (p.no_data ? p.S === null && p.ci_low === null && p.ci_high === null
    : p.S !== null && p.ci_low !== null && p.ci_high !== null && p.ci_low <= p.S && p.S <= p.ci_high),
  { message: "no_data ⇔ S/CI null; otherwise ci_low ≤ S ≤ ci_high" });

export const KmLaunchpad = z.object({
  launchpad: z.string().min(1),
  /** pump-fun is a page sample; the others are full enumerations. Never summed as if all were samples. */
  sampled: z.boolean(),
  sampling_fraction: z.number().gt(0).max(1).nullable(),
  n_tokens: int,
  n_in_km: int,
  /** Out of KM, counted apart; what it counts is the variant's `out_of_km` (main: not followed 48 h). */
  n_out_of_km: int,
  n_dead_T0: int,
  curve: z.array(KmPoint).min(1),
  horizons: z.array(KmPoint.and(z.object({ horizon_h: z.number().positive() }))),
}).refine((l) => l.n_in_km + l.n_out_of_km <= l.n_tokens, { message: "n_in_km + n_out_of_km ≤ n_tokens" })
  .refine((l) => l.sampled === (l.sampling_fraction !== null), { message: "sampling_fraction iff sampled" });

export const KmFile = z.object({
  meta: Meta,
  kind: z.literal("km"),
  /**
   * One variant per (sustained-hour threshold, censoring). Main: X = 10 USD, censored at download − 48 h. censoring
   * "last_sustained_hour" is the rule before 13-dic, published only as sensitivity (informative censoring; `note` says why).
   */
  variants: z.array(z.object({ sustain_usd: z.number().positive(), main: z.boolean(),
    censoring: z.enum(["download_minus_48h", "last_sustained_hour"]), out_of_km: z.string().min(1), note: z.string().min(1).nullable(),
    launchpads: z.array(KmLaunchpad) })).min(1),
}).refine((f) => f.variants.filter((v) => v.main).length === 1, { message: "exactly one main variant" })
  .refine((f) => f.variants.every((v) => !v.main || v.censoring === "download_minus_48h"), { message: "the main variant censors at download − 48 h" });
export type KmFile = z.infer<typeof KmFile>;

// ---- Signals P1 / P2 ---------------------------------------------------------------------------------------------
const AtRisk = z.object({ with: int, without: int });
export const Signal = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  question: z.enum(["P1", "P2"]),
  status: z.enum(["kept", "discarded"]),
  discard_reason: z.string().nullable(),
  horizon_h: z.number().positive(),
  n: int,
  n_positive: int,
  precision: prob.nullable(),
  recall: prob.nullable(),
  period: z.object({ from: ts, to: ts }),
  logrank: z.object({ chi2: z.number().nonnegative().nullable(), df: int, p: prob.nullable() }),
  passes_bonferroni: z.boolean().nullable(),
  /** Launchpad the test runs in (launchpads are never pooled). */
  launchpad: z.string().min(1).optional(),
  /** S(horizon) with and without the signal (KM; null = fewer than min_at_risk at risk after the horizon). */
  km: z.object({ with: prob.nullable(), without: prob.nullable() }).optional(),
  /** Rows of each group at risk after the horizon (the k of "fewer than 30 at risk (k)"). */
  km_at_risk: AtRisk.optional(),
  /** Precision and recall are on complete cases: this many tokens censored before the horizon are excluded from them. */
  excluded_censored: int.optional(),
  /** Direction of S with vs without the signal: sign of −(O − E) of the "with" group in the log-rank; pump-fun: sign of the page
   *  bootstrap's diff_S. null when the pair is not testable. */
  effect: z.object({ direction: z.enum(["higher", "lower", "none"]), source: z.enum(["logrank_o_minus_e", "page_bootstrap_diff_S"]),
    o_minus_e: z.number().nullable(),
    /** First whole hour in (landmark, horizon] (P2: hours since the landmark; P1: always null, its horizon is 1 h) at which
     *  S_with − S_without changes sign, using only hours where both groups have ≥ min_at_risk at risk; null = no crossing. */
    crosses: z.object({ first_h: z.number().int().positive() }).nullable().optional() }).nullable().optional(),
  /** Descriptive second horizon (P2: 14 d). Not a test: it does not count in signals_tested. */
  secondary_horizon: z.object({ horizon_h: z.number().positive(), n: int, precision: prob.nullable(), recall: prob.nullable(),
    excluded_censored: int.optional(), km: z.object({ with: prob.nullable(), without: prob.nullable() }), km_at_risk: AtRisk.optional() }).optional(),
  /** DESCRIPTIVE early horizon (P2, 13-dic): S with / without `since_landmark_h` after the landmark (`horizon_h` since creation), with
   *  the same minimum at risk. Not a test: no p, does not count in signals_tested, never changes a status. */
  early_horizon: z.object({ since_landmark_h: z.number().positive(), horizon_h: z.number().positive(), n: int,
    km: z.object({ with: prob.nullable(), without: prob.nullable() }), km_at_risk: AtRisk }).optional(),
  /** true when the log-rank p assumes independent tokens but the sample is clustered (pump-fun pages). */
  logrank_assumes_independence: z.boolean().optional(),
  /** Page (cluster) bootstrap CI of S_with − S_without at the horizon, at the Bonferroni-adjusted level. */
  cluster_bootstrap: z.object({ level: z.number().gt(0).lt(1), B: int, seed: z.number().int(), diff_S: z.number().min(-1).max(1).nullable(),
    ci_low: z.number().min(-1).max(1).nullable(), ci_high: z.number().min(-1).max(1).nullable(), excludes_zero: z.boolean().nullable(), invalid_resamples: int })
    .refine((b) => b.ci_low === null || b.ci_high === null || b.ci_low <= b.ci_high, { message: "ci_low ≤ ci_high" }).optional(),
}).refine((s) => s.status === "kept" || (s.discard_reason ?? "").length > 0, { message: "a discarded signal needs its reason" })
  .refine((s) => s.n_positive <= s.n, { message: "n_positive ≤ n" });

export const SignalsFile = z.object({
  meta: Meta,
  kind: z.literal("signals"),
  multiple_testing: z.object({ signals_tested: int, alpha: z.number().gt(0).lt(1), bonferroni_threshold: z.number().gt(0).lt(1) }),
  signals: z.array(Signal),
  /** Candidates dropped BEFORE any test (no variance, no data, leakage, too rare): methodology, not counted in signals_tested. */
  excluded_before_testing: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), reason: z.string().min(1), datum: z.string() })).optional(),
  /** DESCRIPTIVE: the same pairs computed on each lote alone and on the union (the tests are the union's, in `signals`). Not tests:
   *  they do not count in signals_tested. Only when more than one lote is published. */
  by_lote: z.object({
    note: z.string().min(1),
    lotes: z.array(z.string().min(1)).min(3),
    rows: z.array(z.object({ id: z.string().min(1), per: z.array(z.object({ lote: z.string().min(1), status: z.enum(["kept", "discarded"]), p: prob.nullable(),
      n: int, effect: z.enum(["higher", "lower", "none"]).nullable() })) })),
  }).optional(),
}).refine((f) => f.multiple_testing.signals_tested === f.signals.length,
  { message: "signals_tested must equal the number of published signals (discarded included)" })
  .refine((f) => !f.by_lote || f.by_lote.lotes.at(-1) === "union" && f.by_lote.rows.every((r) => {
    const s = f.signals.find((x) => x.id === r.id), u = r.per.find((x) => x.lote === "union");
    return r.per.map((x) => x.lote).join() === f.by_lote!.lotes.join() && !!s && !!u && u.status === s.status && u.p === s.logrank.p;
  }) && f.by_lote.rows.length === f.signals.length,
  { message: "by_lote: one row per published signal, one entry per lote and 'union' last; the union entry is the published test" })
  .refine((f) => f.signals.length === 0 ||
    Math.abs(f.multiple_testing.bonferroni_threshold - f.multiple_testing.alpha / f.multiple_testing.signals_tested) < 1e-12,
  { message: "bonferroni_threshold = alpha / signals_tested" });
export type SignalsFile = z.infer<typeof SignalsFile>;

// ---- Obvious vs correct ------------------------------------------------------------------------------------------
const Cells = z.object({
  reserve_alive_activity_alive: int,
  reserve_alive_activity_dead: int,
  reserve_dead_activity_alive: int,
  reserve_dead_activity_dead: int,
});
const cellSum = (c: z.infer<typeof Cells>) =>
  c.reserve_alive_activity_alive + c.reserve_alive_activity_dead + c.reserve_dead_activity_alive + c.reserve_dead_activity_dead;

/** The rule and "active now" (with revivals) are REQUIRED in the same row: one is never published without the other. */
export const ConfusionRow = z.object({
  launchpad: z.string().min(1),
  reserve_threshold_usd: z.number().nonnegative(),
  n: int,
  rule: Cells,
  active_now: Cells,
  revivals: z.object({ k: int, n: int }),
}).refine((r) => cellSum(r.rule) === r.n && cellSum(r.active_now) === r.n && r.revivals.n === r.n && r.revivals.k <= r.n,
  { message: "rule, active_now and revivals must all cover the same n" });

export const NaiveFile = z.object({
  meta: Meta,
  kind: z.literal("naive"),
  confusion_sets: z.array(z.object({
    /** cohort = the tokens we follow; megafilter_tail = what megafilter still lists at a given age. */
    population: z.enum(["cohort", "megafilter_tail"]),
    label: z.string().min(1),
    /** The lote the set belongs to (one set per lote and reserve kind; never pooled) and which reserve it uses. */
    lote: z.string().min(1).optional(),
    reserve: z.enum(["curve", "curve+destination"]).optional(),
    /** When the set's tokens were downloaded (first to last OHLCV request, UTC): "active now" and the rule refer to it. */
    download: z.object({ from: ts, to: ts }).optional(),
    rows: z.array(ConfusionRow),
    /** Not dead and fewer than 48 h observed: outside the matrix, counted apart. */
    not_followed_48h: z.array(z.object({ launchpad: z.string(), n: int })),
  })),
  megafilter_by_age: z.array(z.object({ dex: z.string(), age_d: z.number().nonnegative(), n: int, window_from: ts, window_to: ts })),
});
export type NaiveFile = z.infer<typeof NaiveFile>;

// ---- On-chain census (F1) ----------------------------------------------------------------------------------------
export const ChainFile = z.object({
  meta: Meta,
  kind: z.literal("chain"),
  slot_range: z.object({ from: int, to: int }),
  per_launchpad: z.array(z.object({
    launchpad: z.string().min(1),
    n_mints: int,
    token2022: int,
    mint_or_freeze_active: int,
    transfer_fee_gt0: int,
    transfer_hook: int,
    permanent_delegate: int,
    mint_close_authority: int,
    default_account_state: int,
  }).refine((l) => [l.token2022, l.mint_or_freeze_active, l.transfer_fee_gt0, l.transfer_hook, l.permanent_delegate,
    l.mint_close_authority, l.default_account_state].every((k) => k <= l.n_mints), { message: "counts ≤ n_mints" })),
  contrast_b: z.object({ n: int, revoked_onchain: int, coingecko_null: int })
    .refine((c) => c.revoked_onchain <= c.n && c.coingecko_null <= c.n, { message: "counts ≤ n" }),
});
export type ChainFile = z.infer<typeof ChainFile>;

export const SCHEMAS = { km: KmFile, signals: SignalsFile, naive: NaiveFile, chain: ChainFile } as const;
export type FindingName = keyof typeof SCHEMAS;
export type FindingOf<K extends FindingName> = z.infer<(typeof SCHEMAS)[K]>;
