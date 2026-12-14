// signals.json and chain.json builders (scripts/pipeline/lib/signals-out.ts), docs/signals-plan.md. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clusterBootstrapDiffS, rng, sAt } from "../src/survival/bootstrap.js";
import { kaplanMeier } from "../src/survival/km.js";
import { ALPHA, checkSamplingFractions } from "../scripts/pipeline/lib/findings-out.js";
import { buildChain, buildSignals, crossingHour, graduated1hOf, M_TESTS, q1q2Overlap, signalInputs, signalValues, token2022Of, transferFeeOf,
  type CensusRow, type SignalInputs } from "../scripts/pipeline/lib/signals-out.js";
import { excludedBeforeTesting, loadCensus, main as deriveSignals, q2OverlapDatum } from "../scripts/pipeline/derive-signals.js";
import os from "node:os";
import type { TokenRow } from "../scripts/pipeline/lib/tokens.js";
import { SCHEMAS } from "../web/lib/schemas.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const meta = { schema_version: 1 as const, generated_at: "2026-12-06T12:00:00.000Z", generator: "test", query: "test", params: {} };
let k = 0;
function tok(p: Partial<TokenRow> & Pick<TokenRow, "launchpad">): TokenRow {
  return { mint: `m${k++}`, cohort: "2026-12-02", cluster: null, weight: 1, pool_created_at: "2026-12-01T00:00:00Z", curve: "c", destination: null,
    completed_at: null, extra_pools: [], complete: true, missing_ohlcv: [], lastObservedHour: 400, status: "dead", T: 0, h_star: -1, revivals: 0,
    last_sustained_hour: null, active_now: false, reserve: { curve_usd: null, destination_usd: null, t_pm_curve: null, t_pm_destination: null },
    t_ohlcv_first: null, t_ohlcv_last: null, pm_ohlcv_gap_h: 0, pm_gap_flag: false,
    excluded_usd: { curve_after_completion: 0, destination_before_completion: 0, before_h0: 0, after_last_observed: 0 },
    sensitivity: { status: "dead", T: 0, h_star: -1, revivals: 0, last_sustained_hour: null, active_now: false }, ...p } as TokenRow;
}
const cen = (program: string | null, ext: CensusRow["extensions"] = []): CensusRow => ({ mint: "x", exists: true, parsed_type: "mint", program, extensions: ext });
const byId = (f: ReturnType<typeof buildSignals>, id: string) => f.signals.find((s) => s.id === id)!;
const thr = ALPHA / M_TESTS;

test("m = 12 pairs fixed in advance; Bonferroni threshold 0.05 / 12; Q2 is not among them", () => {
  assert.equal(M_TESTS, 12);
  assert.throws(() => buildSignals([], new Map(), [], meta), /no token in KM/);
  const f = SCHEMAS.signals.parse(buildSignals([tok({ launchpad: "bags-fm" })], new Map(), [], meta));
  assert.equal(f.signals.length, 12);
  assert.equal(f.multiple_testing.signals_tested, 12);
  assert.ok(Math.abs(f.multiple_testing.bonferroni_threshold - 0.05 / 12) < 1e-15);
  assert.equal(f.signals.some((x) => x.id.startsWith("graduated_1h")), false);
});

test("census → signal: missing or non-mint is null ('no data'), never 0", () => {
  assert.equal(token2022Of(null), null);
  assert.equal(token2022Of({ ...cen("spl-token-2022"), exists: false }), null);
  assert.equal(token2022Of({ ...cen("spl-token-2022"), parsed_type: "account" }), null);
  assert.equal(token2022Of(cen("spl-token-2022")), 1);
  assert.equal(token2022Of(cen("spl-token")), 0);
  assert.equal(token2022Of(cen("some-other-program")), null);
  assert.equal(transferFeeOf(null), null);
  assert.equal(transferFeeOf(cen("spl-token-2022")), 0);
  assert.equal(transferFeeOf(cen("spl-token-2022", [{ extension: "transferFeeConfig", olderBps: 0, newerBps: 0 }])), 0);
  assert.equal(transferFeeOf(cen("spl-token-2022", [{ extension: "transferFeeConfig", olderBps: 100, newerBps: 0 }])), 1);
  assert.equal(transferFeeOf(cen("spl-token-2022", [{ extension: "transferFeeConfig", olderBps: 0, newerBps: 25 }])), 1);
});

test("graduated_1h: completed_at strictly before the end of hour 0", () => {
  const h0 = 1_800_000_000;
  assert.equal(graduated1hOf(new Date((h0 + 3599) * 1000).toISOString(), h0), 1);
  assert.equal(graduated1hOf(new Date((h0 + 3600) * 1000).toISOString(), h0), 0);
  assert.equal(graduated1hOf(null, h0), 0);
  assert.equal(graduated1hOf(new Date(h0 * 1000).toISOString(), null), null);
});

test("a mint without census is 'no data' in its pair: out of n, counted, and not a 0", () => {
  const ts = Array.from({ length: 10 }, () => tok({ launchpad: "meteora-dbc", T: 0 }));
  const inputs = new Map<string, SignalInputs>(ts.map((t, i) => [t.mint, { census: i < 6 ? cen("spl-token-2022") : null, h0: 0, vol0: 1 }]));
  const e = byId(buildSignals(ts, inputs, [], meta), "token2022@meteora-dbc");
  assert.equal(e.n, 6);
  assert.equal(e.n_positive, 6);
  assert.match(e.discard_reason!, /4 without data/);
});

test("leakage: signalInputs passes only hour 0; changing hours ≥ 1 changes no input and no P2 value", () => {
  const ts = Array.from({ length: 6 }, (_, i) => tok({ launchpad: "stonkfun", T: 50 + i, completed_at: null }));
  const series = new Map(ts.map((t, i) => [t.mint, { h0: 1_800_000_000, volumes: [i * 10, 5, 5, 5] }]));
  const a = signalInputs(ts, series, new Map());
  const later = new Map([...series].map(([m, s]) => [m, { ...s, volumes: [s.volumes[0]!, 9e9, 9e9, 0, 7e7] }]));
  const b = signalInputs(ts, later, new Map());
  assert.deepEqual(b, a);
  for (const id of ["vol_h0_high", "graduated_1h"]) assert.deepEqual(signalValues(id, ts, b), signalValues(id, ts, a));
});

test("Q1: the median is taken on the tokens alive at +1 h, and the outcome after +1 h does not move it", () => {
  const alive = Array.from({ length: 4 }, (_, i) => tok({ launchpad: "bags-fm", T: 10 + i }));
  const deadEarly = Array.from({ length: 5 }, () => tok({ launchpad: "bags-fm", T: 0 }));
  const inputs = new Map<string, SignalInputs>([...alive.map((t, i) => [t.mint, { census: null, h0: 0, vol0: [1, 2, 3, 4][i]! }] as const),
    ...deadEarly.map((t) => [t.mint, { census: null, h0: 0, vol0: 1e6 }] as const)]);
  const f = buildSignals([...alive, ...deadEarly], inputs, [], meta);
  const e = byId(f, "vol_h0_high@bags-fm");
  assert.equal(e.n, 4); // landmark set only
  assert.equal(e.n_positive, 2); // > median 2.5 among the alive at +1 h (the 1e6 of the early dead do not count)
  const longer = alive.map((t) => ({ ...t, T: t.T! + 300, status: "censored" as const }));
  assert.deepEqual(signalValues("vol_h0_high", longer, inputs), signalValues("vol_h0_high", alive, inputs));
});

test("Q1: strictly above the median (ties at the median are 0)", () => {
  const ts = [1, 2, 2, 3].map((_, i) => tok({ launchpad: "bags-fm", T: 10 + i }));
  const inputs = new Map<string, SignalInputs>(ts.map((t, i) => [t.mint, { census: null, h0: 0, vol0: [1, 2, 2, 3][i]! }]));
  assert.deepEqual([...signalValues("vol_h0_high", ts, inputs).values()], [0, 0, 0, 1]);
});

test("one group ≥ 30 and the other < 30 is not testable", () => {
  const big = pairWith("meteora-dbc", true, 40);
  const ts = [...big.ts.slice(0, 40), ...big.ts.slice(40, 45)];
  const e = byId(buildSignals(ts, big.inputs, [], meta), "token2022@meteora-dbc");
  assert.equal(e.status, "discarded");
  assert.equal(e.passes_bonferroni, null);
  assert.match(e.discard_reason!, /not testable: 40 with the signal and 5 without/);
});

test("P2 horizon: 7 d since creation = 167 h after the landmark (dead at T = 168 did not reach 7 d; T = 169 did)", () => {
  const ts = [tok({ launchpad: "meteora-dbc", T: 168 }), tok({ launchpad: "meteora-dbc", T: 169 })];
  const inputs = new Map<string, SignalInputs>(ts.map((t) => [t.mint, { census: null, h0: 0, vol0: 1 }]));
  const e = byId(buildSignals(ts, inputs, [], meta), "vol_h0_high@meteora-dbc");
  assert.equal(e.horizon_h, 168);
  assert.equal(e.n, 2);
  // equal hour-0 volumes: nobody above the median, so precision undefined and recall 0 of 1 survivor
  assert.equal(e.precision, null);
  assert.equal(e.recall, 0);
  assert.equal(e.secondary_horizon!.horizon_h, 336);
  assert.equal(e.early_horizon!.horizon_h, 25);
  assert.equal(e.early_horizon!.since_landmark_h, 24);
});

test("P2 descriptive 24 h after the landmark: S with / without and km_at_risk at 24 h on the landmark scale; P1 has none; no status, m or p changes", () => {
  // landmark set: T − 1. "with" (vol0 1): T 20 (dies before 24 h after the landmark) or 26 (dies after: 25 > 24); "without" (vol0 0): T 100
  const mk = (T: number, vol0: number) => tok({ launchpad: "meteora-dbc", T });
  const ts = [...Array.from({ length: 40 }, (_, i) => mk(i < 10 ? 20 : 26, 1)), ...Array.from({ length: 40 }, () => mk(100, 0))];
  const vol = [...Array(40).fill(1), ...Array(40).fill(0)];
  const inputs = new Map<string, SignalInputs>(ts.map((t, i) => [t.mint, { census: cen("spl-token"), h0: 0, vol0: vol[i] }]));
  const f = SCHEMAS.signals.parse(buildSignals(ts, inputs, [], meta));
  const e = byId(f, "vol_h0_high@meteora-dbc");
  assert.deepEqual(e.early_horizon!.km_at_risk, { with: 30, without: 40 });
  assert.deepEqual(e.early_horizon!.km, { with: 30 / 40, without: 1 });
  assert.equal(e.early_horizon!.n, 80);
  // one token fewer above 24 h in "with" → 29 at risk → its S is withheld (rule of 30)
  const ts29 = ts.map((t, i) => (i === 10 ? { ...t, T: 20 } : t));
  assert.deepEqual(byId(buildSignals(ts29, inputs, [], meta), "vol_h0_high@meteora-dbc").early_horizon!.km, { with: null, without: 1 });
  for (const s of f.signals.filter((x) => x.question === "P1")) assert.equal(s.early_horizon, undefined);
  // descriptive: no new entry, no p of its own
  assert.equal(f.multiple_testing.signals_tested, M_TESTS);
  assert.deepEqual(Object.keys(e.early_horizon!).sort(), ["horizon_h", "km", "km_at_risk", "n", "since_landmark_h"]);
});

function pairWith(lp: string, effect: boolean, n = 40, cluster = false) {
  const ts: TokenRow[] = [];
  const inputs = new Map<string, SignalInputs>();
  for (let i = 0; i < 2 * n; i++) {
    const s = i < n;
    const T = effect ? (s ? 20 + (i % 7) : 0) : i % 2 ? 0 : 20 + (i % 7);
    const t = tok({ launchpad: lp, T, cluster: cluster ? `p${i % 20}` : null, weight: cluster ? 26.9 : 1 });
    ts.push(t);
    inputs.set(t.mint, { census: cen(s ? "spl-token-2022" : "spl-token"), h0: 0, vol0: 1 });
  }
  return { ts, inputs };
}

test("a testable pair with a strong effect is kept (log-rank p < 0.05/14); with no effect it is discarded with its p", () => {
  const strong = pairWith("meteora-dbc", true);
  const e = byId(SCHEMAS.signals.parse(buildSignals(strong.ts, strong.inputs, [], meta)), "token2022@meteora-dbc");
  assert.equal(e.status, "kept");
  assert.equal(e.passes_bonferroni, true);
  assert.ok(e.logrank.p! < thr);
  assert.equal(e.precision, 1);
  assert.equal(e.logrank_assumes_independence, undefined);
  const none = pairWith("meteora-dbc", false);
  const d = byId(buildSignals(none.ts, none.inputs, [], meta), "token2022@meteora-dbc");
  assert.equal(d.status, "discarded");
  assert.equal(d.passes_bonferroni, false);
  assert.match(d.discard_reason!, /log-rank p = .* ≥ Bonferroni threshold/);
});

test("S with / without: km_at_risk counts each group's rows at risk after the horizon; S is null exactly when that count < 30", () => {
  const strong = pairWith("meteora-dbc", true); // with: T 20–26 (all alive after 1 h); without: T 0
  const e = byId(SCHEMAS.signals.parse(buildSignals(strong.ts, strong.inputs, [], meta)), "token2022@meteora-dbc");
  assert.deepEqual(e.km_at_risk, { with: 40, without: 0 });
  assert.deepEqual(e.km, { with: 1, without: null });
  // 29 of the "with" group alive after the horizon → its S is null; 30 → published
  for (const alive of [29, 30]) {
    const ts = strong.ts.map((t, i) => (i < 40 && i >= alive ? { ...t, T: 0 } : t));
    const f = byId(buildSignals(ts, strong.inputs, [], meta), "token2022@meteora-dbc");
    assert.equal(f.km_at_risk!.with, alive);
    assert.equal(f.km!.with === null, alive < 30);
  }
  assert.equal(buildSignals(strong.ts, strong.inputs, [], meta).meta.params.min_at_risk, 30);
});

test("precision/recall are complete cases: excluded_censored counts the tokens censored before the horizon (also at 14 d)", () => {
  const { ts, inputs } = pairWith("meteora-dbc", true);
  const cens = [0, 1, 1].map((T) => tok({ launchpad: "meteora-dbc", status: "censored", T }));
  for (const t of cens) inputs.set(t.mint, { census: cen("spl-token-2022"), h0: 0, vol0: 1 });
  const e = byId(buildSignals([...ts, ...cens], inputs, [], meta), "token2022@meteora-dbc");
  assert.equal(e.excluded_censored, 3);
  assert.equal(e.precision, 1); // the 3 censored are not counted as failures
  // P2: censored at T = 100 and 200 are before 14 d (335 h after the landmark) but only T = 100 is before 7 d
  const p2 = [100, 200].map((T) => tok({ launchpad: "meteora-dbc", status: "censored", T }));
  const live = [...ts.filter((t) => t.T! > 1), ...p2];
  const q = byId(buildSignals(live, new Map(live.map((t, i) => [t.mint, { census: null, h0: 0, vol0: i % 2 }])), [], meta), "vol_h0_high@meteora-dbc");
  assert.equal(q.excluded_censored, 1);
  assert.equal(q.secondary_horizon!.excluded_censored, 2);
  assert.deepEqual(Object.keys(q.secondary_horizon!.km_at_risk!), ["with", "without"]);
});

test("effect: sign of −(O − E) of the 'with' group; flipping the groups flips it; pump-fun uses the sign of diff_S; not testable → null", () => {
  const strong = pairWith("meteora-dbc", true); // the signal survives
  const up = byId(buildSignals(strong.ts, strong.inputs, [], meta), "token2022@meteora-dbc");
  assert.equal(up.effect!.direction, "higher");
  assert.equal(up.effect!.source, "logrank_o_minus_e");
  assert.ok(up.effect!.o_minus_e! < 0);
  const flip = (m: Map<string, SignalInputs>) => new Map([...m].map(([k2, x]) => [k2, { ...x, census: cen(x.census!.program === "spl-token-2022" ? "spl-token" : "spl-token-2022") }]));
  const down = byId(buildSignals(strong.ts, flip(strong.inputs), [], meta), "token2022@meteora-dbc");
  assert.equal(down.effect!.direction, "lower");
  assert.ok(Math.abs(down.effect!.o_minus_e! + up.effect!.o_minus_e!) < 1e-9);
  const pf = pairWith("pump-fun", true, 40, true);
  const pfUp = byId(buildSignals(pf.ts, pf.inputs, [], meta), "token2022@pump-fun");
  assert.deepEqual(pfUp.effect, { direction: "higher", source: "page_bootstrap_diff_S", o_minus_e: null, crosses: null });
  assert.ok(pfUp.cluster_bootstrap!.diff_S! > 0);
  assert.equal(byId(buildSignals(pf.ts, flip(pf.inputs), [], meta), "token2022@pump-fun").effect!.direction, "lower");
  const small = pairWith("meteora-dbc", true, 20);
  assert.equal(byId(buildSignals(small.ts, small.inputs, [], meta), "token2022@meteora-dbc").effect, null);
});

/** Rows of one group: [count, T, event] blocks. */
const rowsOf = (...blocks: [number, number, 0 | 1][]) => blocks.flatMap(([n, T, event]) => Array.from({ length: n }, () => ({ T, event })));
// with: 20 die at 2, 80 die at 200. without: 5 die at 3, 60 at 10, 35 at 200. S_with − S_without: 0 at h = 1, < 0 at 2–9, > 0 from 10.
const CW = rowsOf([20, 2, 1], [80, 200, 1]), CN = rowsOf([5, 3, 1], [60, 10, 1], [35, 200, 1]);

test("crossing: P2 crosses at the first hour where S_with − S_without changes sign (zeros ignored)", () => {
  assert.deepEqual(crossingHour(CW, CN, 167), { first_h: 10 });
  // the walk stops at the horizon: a change after it is not a crossing
  assert.equal(crossingHour(CW, CN, 9), null);
});

test("crossing: hours where either group has fewer than min_at_risk at risk are skipped", () => {
  // after h = 10 the 'without' group has 35 at risk: with a minimum of 36 every hour from 10 on is skipped → no crossing
  assert.equal(crossingHour(CW, CN, 167, 36), null);
  assert.deepEqual(crossingHour(CW, CN, 167, 35), { first_h: 10 });
  // the same on the 'with' side (swap the groups: the sign flips, the skipping does not depend on which group is short)
  assert.equal(crossingHour(CN, CW, 167, 36), null);
  assert.deepEqual(crossingHour(CN, CW, 167, 35), { first_h: 10 });
});

test("crossing: curves that never change sign give null", () => {
  assert.equal(crossingHour(rowsOf([10, 2, 1], [90, 200, 1]), rowsOf([40, 2, 1], [60, 200, 1]), 167), null);
  // − at hours 2–3, exactly 0 at hours 4–5, − again from 6: touching zero is not a change of sign
  const tw = rowsOf([10, 2, 1], [25, 6, 1], [65, 200, 1]), tn = rowsOf([10, 4, 1], [20, 7, 1], [70, 200, 1]);
  assert.equal(sAt(kaplanMeier(tw).steps, 4) - sAt(kaplanMeier(tn).steps, 4), 0);
  assert.equal(crossingHour(tw, tn, 167), null);
});

test("crossing: P1 never crosses (its walk is (0, 1]), even when hour 0 would change the sign", () => {
  // with: 2 die at T = 0, 70 at T = 1, 40 later; without: 30 at T = 0, 10 at T = 1, 60 later.
  // S_with − S_without at h = 0 is > 0 and at h = 1 is < 0: a walk that included hour 0 would report a crossing at 1.
  const ts: TokenRow[] = [], inputs = new Map<string, SignalInputs>();
  const add = (n: number, T: number, s: boolean) => { for (let i = 0; i < n; i++) { const t = tok({ launchpad: "meteora-dbc", T }); ts.push(t); inputs.set(t.mint, { census: cen(s ? "spl-token-2022" : "spl-token"), h0: 0, vol0: 1 }); } };
  add(2, 0, true); add(70, 1, true); add(40, 5, true); add(30, 0, false); add(10, 1, false); add(60, 5, false);
  const w = ts.filter((t) => inputs.get(t.mint)!.census!.program === "spl-token-2022").map((t) => ({ T: t.T!, event: 1 as const }));
  const n = ts.filter((t) => inputs.get(t.mint)!.census!.program === "spl-token").map((t) => ({ T: t.T!, event: 1 as const }));
  const d = (h: number) => sAt(kaplanMeier(w).steps, h) - sAt(kaplanMeier(n).steps, h);
  assert.ok(d(0) > 0 && d(1) < 0, "the case does change sign between hour 0 and hour 1");
  const e = byId(buildSignals(ts, inputs, [], meta), "token2022@meteora-dbc");
  assert.ok(e.effect, "testable pair");
  assert.equal(e.effect!.crosses, null);
});

test("crossing in the builder: P2 uses hours since the landmark (rows shifted by 1 h)", () => {
  // the same design as CW / CN, with T + 1 since creation and the groups set by hour-0 volume (1 above the median, 0 not)
  const ts: TokenRow[] = [], inputs = new Map<string, SignalInputs>();
  for (const [rows, vol] of [[CW, 1], [CN, 0]] as const) for (const r of rows) {
    const t = tok({ launchpad: "meteora-dbc", T: r.T + 1 }); ts.push(t); inputs.set(t.mint, { census: null, h0: 0, vol0: vol });
  }
  const e = byId(SCHEMAS.signals.parse(buildSignals(ts, inputs, [], meta)), "vol_h0_high@meteora-dbc");
  assert.deepEqual(e.effect!.crosses, { first_h: 10 });
  // not testable → no effect, so no crossing either
  const small = pairWith("meteora-dbc", true, 20);
  assert.equal(byId(buildSignals(small.ts, small.inputs, [], meta), "token2022@meteora-dbc").effect, null);
});

test("a pair under 30 per group is 'not testable': discarded, no χ² and no p, passes_bonferroni null, with its reason", () => {
  const small = pairWith("meteora-dbc", true, 20);
  const e = byId(buildSignals(small.ts, small.inputs, [], meta), "token2022@meteora-dbc");
  assert.deepEqual(e.logrank, { chi2: null, df: 0, p: null }); // the log-rank itself would give a tiny p here
  assert.equal(e.passes_bonferroni, null);
  assert.equal(e.status, "discarded");
  assert.match(e.discard_reason!, /not testable: 20 with the signal and 20 without/);
});

test("pump-fun: log-rank flagged; kept only if the page-bootstrap CI at 1 − 0.05/14 excludes 0; sampling weights do not shrink p", () => {
  const strong = pairWith("pump-fun", true, 40, true);
  const e = byId(SCHEMAS.signals.parse(buildSignals(strong.ts, strong.inputs, [], meta)), "token2022@pump-fun");
  assert.equal(e.logrank_assumes_independence, true);
  const b = e.cluster_bootstrap!;
  assert.equal(b.B, 4000);
  assert.ok(Math.abs(b.level - (1 - thr)) < 1e-15);
  assert.equal(b.excludes_zero, true);
  assert.equal(e.status, "kept");
  const none = pairWith("pump-fun", false, 40, true);
  const d = byId(buildSignals(none.ts, none.inputs, [], meta), "token2022@pump-fun");
  assert.equal(d.cluster_bootstrap!.excludes_zero, false);
  assert.equal(d.status, "discarded");
  assert.match(d.discard_reason!, /page-bootstrap CI .* includes 0/);
  // the level as the web writes percentages: no space before "%" (e.g. "at 99.64% = [")
  assert.match(d.discard_reason!, / at \d+(\.\d+)?% = \[/);
  // the CI is at the Bonferroni-adjusted level, recomputed here from the same rows
  const g = none.ts.map((t) => ({ T: t.T!, event: 1 as const, cluster: t.cluster!, group: (none.inputs.get(t.mint)!.census!.program === "spl-token-2022" ? 1 : 0) as 0 | 1 }));
  const ref = clusterBootstrapDiffS(g, 1, { B: 4000, seed: d.cluster_bootstrap!.seed, alpha: thr });
  assert.deepEqual([d.cluster_bootstrap!.ci_low, d.cluster_bootstrap!.ci_high], [ref.lower, ref.upper]);
  // the same rows with weight 1 give the same p (weights are not frequency counts)
  const w1 = buildSignals(none.ts.map((t) => ({ ...t, weight: 1 })), none.inputs, [], meta);
  assert.equal(byId(w1, "token2022@pump-fun").logrank.p, d.logrank.p);
});

test("clusterBootstrapDiffS: seeded, and a resample with an empty group is counted as invalid", () => {
  const obs = [{ T: 5, event: 1 as const, cluster: "a", group: 1 as const }, { T: 0, event: 1 as const, cluster: "b", group: 0 as const }];
  const r1 = clusterBootstrapDiffS(obs, 1, { B: 400, seed: 7 }), r2 = clusterBootstrapDiffS(obs, 1, { B: 400, seed: 7 });
  assert.deepEqual(r1, r2);
  assert.ok(r1.invalid > 0 && r1.invalid < 400);
  assert.equal(r1.valid + r1.invalid, 400);
  assert.equal(r1.lower, 1);
});

test("chain: counts per launchpad; contrast (b) from the f sample", () => {
  const rows: CensusRow[] = [
    { mint: "a", dex: "x", slot: 10, exists: true, parsed_type: "mint", program: "spl-token-2022", mintAuthority: null, freezeAuthority: "F",
      extensions: [{ extension: "transferFeeConfig", olderBps: 0, newerBps: 50 }, { extension: "transferHook" }] },
    { mint: "b", dex: "x", slot: 12, exists: true, parsed_type: "mint", program: "spl-token", mintAuthority: null, freezeAuthority: null, extensions: [] },
    { mint: "c", dex: "y", slot: 11, exists: false },
  ];
  const c = SCHEMAS.chain.parse(buildChain(rows, [
    { chain_found: true, chain_mint_authority: null, chain_freeze_authority: null, cg_mint_authority: null, cg_freeze_authority: null },
    { chain_found: true, chain_mint_authority: "M", chain_freeze_authority: null, cg_mint_authority: "no", cg_freeze_authority: "no" },
  ], meta));
  assert.deepEqual(c.slot_range, { from: 10, to: 12 });
  assert.deepEqual(c.per_launchpad.map((l) => [l.launchpad, l.n_mints, l.token2022, l.mint_or_freeze_active, l.transfer_fee_gt0, l.transfer_hook]),
    [["x", 2, 1, 1, 1, 1], ["y", 1, 0, 0, 0, 0]]);
  assert.deepEqual(c.contrast_b, { n: 2, revoked_onchain: 1, coingecko_null: 1 });
});

// loadCensus reads EVERY census-*.jsonl, so it is checked against the summary of their union (scripts/rpc/census-analyze.ts).
const SUMMARY = path.join(ROOT, "data/raw/rpc/census-union.summary.json");
test("chain on the real census matches census-analyze.ts union summary, launchpad by launchpad", { skip: !fs.existsSync(SUMMARY) }, () => {
  const S = JSON.parse(fs.readFileSync(SUMMARY, "utf8"));
  const c = buildChain(loadCensus(ROOT).rows, S.contrast_f.rows, meta);
  for (const l of c.per_launchpad) {
    const v = S.per_launchpad[l.launchpad], d = v.dangerous;
    assert.deepEqual([l.n_mints, l.token2022, l.mint_or_freeze_active, l.transfer_fee_gt0, l.transfer_hook, l.permanent_delegate, l.mint_close_authority, l.default_account_state],
      [v.n, v.program["spl-token-2022"] ?? 0, v.mint_authority_active, v.transferFee?.bps_gt_0 ?? 0, d.transferHook, d.permanentDelegate, d.mintCloseAuthority, d.defaultAccountState], l.launchpad);
  }
  assert.equal(c.contrast_b.n, S.contrast_f.n);
  assert.equal(c.contrast_b.coingecko_null, S.contrast_f.cg_null_both.n);
});

test("pump-fun: a log-rank that passes is NOT enough when the effect lives in a few pages (page bootstrap includes 0)", () => {
  // 4 pages of 20: p0 (signal, all survive), p1 (signal, all die), p2 and p3 (no signal, all die)
  const ts: TokenRow[] = [];
  const inputs = new Map<string, SignalInputs>();
  for (let pg = 0; pg < 4; pg++) for (let i = 0; i < 20; i++) {
    const t = tok({ launchpad: "pump-fun", cluster: `p${pg}`, T: pg === 0 ? 30 : 0 });
    ts.push(t);
    inputs.set(t.mint, { census: cen(pg < 2 ? "spl-token-2022" : "spl-token"), h0: 0, vol0: 1 });
  }
  const e = byId(SCHEMAS.signals.parse(buildSignals(ts, inputs, [], meta)), "token2022@pump-fun");
  assert.equal(e.passes_bonferroni, true);
  assert.equal(e.cluster_bootstrap!.excludes_zero, false);
  assert.equal(e.status, "discarded");
});

test("pump-fun: the page-bootstrap CI is taken at 1 − 0.05/14, not at 95 %", () => {
  const r = rng(3), ts: TokenRow[] = [], inputs = new Map<string, SignalInputs>();
  for (let i = 0; i < 120; i++) {
    const sig = r() < 0.5;
    const t = tok({ launchpad: "pump-fun", cluster: `p${i % 30}`, T: r() < (sig ? 0.6 : 0.4) ? 50 : 0 });
    ts.push(t);
    inputs.set(t.mint, { census: cen(sig ? "spl-token-2022" : "spl-token"), h0: 0, vol0: 1 });
  }
  const b = byId(buildSignals(ts, inputs, [], meta), "token2022@pump-fun").cluster_bootstrap!;
  const g = ts.map((t) => ({ T: t.T!, event: 1 as const, cluster: t.cluster!, group: (inputs.get(t.mint)!.census!.program === "spl-token-2022" ? 1 : 0) as 0 | 1 }));
  const at = (alpha: number) => clusterBootstrapDiffS(g, 1, { B: 4000, seed: b.seed, alpha });
  assert.notDeepEqual([at(thr).lower, at(thr).upper], [at(ALPHA).lower, at(ALPHA).upper]); // the case discriminates
  assert.deepEqual([b.ci_low, b.ci_high], [at(thr).lower, at(thr).upper]);
});

test("sampling fractions: ≤ 10 % relative spread passes; more fails with a clear message (never weights in silence)", () => {
  const pf = (cohort: string, f: number) => tok({ launchpad: "pump-fun", cohort, weight: 1 / f });
  const ok = checkSamplingFractions([pf("a", 0.0375), pf("a", 0.0375), pf("b", 0.04125), tok({ launchpad: "bags-fm", weight: 1 })]);
  assert.ok(Math.abs(ok.relative_spread - 0.1) < 1e-9);
  assert.deepEqual(Object.keys(ok.by_cohort).sort(), ["a", "b"]);
  assert.throws(() => checkSamplingFractions([pf("a", 0.0375), pf("b", 0.0415)]), /differ by 10\.7 % relative.*weight km\.json and the signals/);
  assert.throws(() => checkSamplingFractions([pf("a", 0.0375), pf("a", 0.02)]), /two pump-fun fractions/);
  assert.equal(checkSamplingFractions([tok({ launchpad: "meteora-dbc", weight: 1 })]).relative_spread, 0);
});

test("derive-signals fails (writes nothing) when pump-fun fractions differ > 10 %", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsig-"));
  try {
    const d = path.join(root, "data/derived/x");
    fs.mkdirSync(d, { recursive: true });
    const ts = [tok({ launchpad: "pump-fun", cohort: "a", weight: 1 / 0.0375 }), tok({ launchpad: "pump-fun", cohort: "b", weight: 1 / 0.05 })];
    fs.writeFileSync(path.join(d, "tokens.jsonl"), ts.map((t) => JSON.stringify(t)).join("\n") + "\n");
    fs.writeFileSync(path.join(d, "series.jsonl"), "");
    assert.throws(() => deriveSignals(["--lote", "x"], root), /pump-fun fractions differ by 33\.3 % relative/);
    assert.deepEqual(fs.readdirSync(d).sort(), ["series.jsonl", "tokens.jsonl"]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("derive-signals: a NOT_STUDY lote carries the note in signals.json AND chain.json; a study lote in neither", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsig-note-"));
  try {
    const w = (f: string, body: string) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); };
    const lote = (name: string) => {
      const ts = [tok({ launchpad: "bags-fm" }), tok({ launchpad: "bags-fm" })];
      w(`data/derived/${name}/tokens.jsonl`, ts.map((t) => JSON.stringify(t)).join("\n") + "\n");
      w(`data/derived/${name}/series.jsonl`, ts.map((t) => JSON.stringify({ mint: t.mint, h0: 1_800_000_000, volumes: [5] })).join("\n") + "\n");
    };
    ["test", "rehearsal", "1"].forEach(lote);
    w("data/raw/rpc/census-2026-12-04.jsonl", JSON.stringify({ mint: "x", exists: true, parsed_type: "mint", program: "spl-token", extensions: [], dex: "bags-fm", slot: 1 }) + "\n");
    w("data/raw/rpc/census-union.summary.json", JSON.stringify({ contrast_f: { source: "fixture", rows: [] } }));
    w("data/raw/spike/f/summary.json", JSON.stringify({ per_dex: { ALL: { is_honeypot: { unknown: 1 } } } }));
    for (const name of ["rehearsal", "test"]) {
      const r = deriveSignals(["--lote", name], root);
      for (const f of [r.signals, r.chain]) { assert.match(f.meta.query, /^TEST SAMPLE, NOT THE STUDY: run\//); assert.equal(f.meta.params.test_sample, true); }
      const disk = SCHEMAS.chain.parse(JSON.parse(fs.readFileSync(path.join(root, "data/derived", name, "chain.json"), "utf8")));
      assert.match(disk.meta.query, /^TEST SAMPLE, NOT THE STUDY/);
    }
    const one = deriveSignals(["--lote", "1"], root);
    for (const f of [one.signals, one.chain]) { assert.doesNotMatch(f.meta.query, /TEST SAMPLE/); assert.equal(f.meta.params.test_sample, false); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Q2 overlap with Q1: counted on the tokens alive at +1 h, same value in both", () => {
  const h0 = 1_800_000_000, at = (min: number) => new Date((h0 + 60 * min) * 1000).toISOString();
  const ts = [
    tok({ launchpad: "bags-fm", T: 30, completed_at: at(30) }), // vol high, graduated → same (1, 1)
    tok({ launchpad: "bags-fm", T: 30, completed_at: at(90) }), // vol high, not in hour 0 → differ (1, 0)
    tok({ launchpad: "bags-fm", T: 30, completed_at: null }), // vol low → same (0, 0)
    tok({ launchpad: "bags-fm", T: 30, completed_at: null }), // vol low → same (0, 0)
    tok({ launchpad: "bags-fm", T: 0, completed_at: at(10) }), // dead at +1 h: not counted
  ];
  const inputs = new Map<string, SignalInputs>(ts.map((t, i) => [t.mint, { census: null, h0, vol0: [10, 9, 1, 1, 50][i]! }]));
  assert.deepEqual(q1q2Overlap(ts, inputs, ["bags-fm"]), [{ launchpad: "bags-fm", n: 4, same: 3 }]);
});

test("Q2 goes to excluded_before_testing with its reason and the run/test datum", { skip: !fs.existsSync(path.join(ROOT, "data/derived/test/tokens.jsonl")) }, () => {
  const datum = q2OverlapDatum(ROOT);
  assert.match(datum, /^run\/test .*meteora-dbc \d+ of \d+, bags-fm \d+ of \d+$/);
  const x = excludedBeforeTesting({ rows: [], files: ["data/raw/rpc/census-2026-12-04.jsonl"], decision: { file: "data/raw/rpc/census-2026-12-04.jsonl", rows: [] } }, { per_dex: { ALL: { is_honeypot: { unknown: 1 } } } }, datum).find((e) => e.id === "graduated_1h")!;
  assert.match(x.reason, /redundant with Q1/);
  assert.equal(x.datum, datum);
});

test("excluded before testing: transfer_hook and mint/freeze reasons quote the decision census and the union, both counted, never typed", () => {
  const row = (dex: string, o: Partial<CensusRow>): CensusRow => ({ mint: `${dex}-${Math.random()}`, dex, exists: true, parsed_type: "mint", program: "spl-token-2022", extensions: [], ...o });
  const hook = [{ extension: "transferHook" }];
  const then = [row("meteora-dbc", { extensions: hook }), row("meteora-dbc", { extensions: hook }), row("pump-fun", {})];
  const rows = [...then, row("meteora-dbc", { extensions: hook }), row("meteora-dbc", { mintAuthority: "A" }), row("meteora-dbc", { freezeAuthority: "F" }), row("stonkfun", {})];
  const files = ["data/raw/rpc/census-2026-12-04.jsonl", "data/raw/rpc/census-2026-12-11.jsonl"];
  const ex = (r: CensusRow[], f = files, t = then) => excludedBeforeTesting({ rows: r, files: f, decision: { file: files[0]!, rows: t } }, { per_dex: { ALL: { is_honeypot: { unknown: 1 } } } }, "q2");
  const by = (e: ReturnType<typeof ex>, id: string) => e.find((x) => x.id === id)!;
  const e = ex(rows);
  assert.equal(by(e, "transfer_hook").reason, "dropped before testing on 6 Dec (2 mints then); kept out after the 11 Dec census raised it to 3 of 7 (descriptive only, m unchanged)");
  assert.equal(by(e, "mint_freeze_authority").reason, "0 active when dropped (6 Dec); 2 of 7 after the 11 Dec census, all meteora-dbc: too rare to test");
  assert.match(by(e, "transfer_hook").datum, /when dropped: 2 \(6 Dec, data\/raw\/rpc\/census-2026-12-04\.jsonl: 3 mints\)$/);
  assert.match(by(e, "mint_freeze_authority").datum, /when dropped: 0 \(6 Dec, data\/raw\/rpc\/census-2026-12-04\.jsonl: 3 mints\)$/);
  // the counts follow the files: an active mint in the decision census, another launchpad, thousands separators, the last census's day
  const big = Array.from({ length: 1200 }, () => row("bags-fm", {}));
  const e2 = ex([...rows, row("stonkfun", { mintAuthority: "B" }), ...big], [files[0]!, "data/raw/rpc/census-2026-12-09.jsonl"], [...then, row("pump-fun", { freezeAuthority: "G" })]);
  assert.equal(by(e2, "mint_freeze_authority").reason, "1 active when dropped (6 Dec); 3 of 1,208 after the 9 Dec census, in meteora-dbc, stonkfun: too rare to test");
  assert.equal(by(e2, "transfer_hook").reason, "dropped before testing on 6 Dec (2 mints then); kept out after the 9 Dec census raised it to 3 of 1,208 (descriptive only, m unchanged)");
  // the datum, like the rest of the web: thousands separators and "0.25%" with no space
  assert.match(by(e2, "transfer_hook").datum, /^3 of 1,208 mints \(0\.25%\), launchpads: meteora-dbc; /);
  assert.match(by(e2, "mint_freeze_authority").datum, /^3 of 1,208 mints \(/);
  const many = Array.from({ length: 1500 }, () => row("meteora-dbc", { mintAuthority: "M" }));
  assert.match(by(ex([...rows, ...big], files, [...then, ...many]), "mint_freeze_authority").datum, /when dropped: 1,500 \(6 Dec/);
  const hooks = Array.from({ length: 1100 }, () => row("meteora-dbc", { extensions: hook }));
  assert.match(by(ex([...rows, ...big], files, [...then, ...hooks]), "transfer_hook").datum, /when dropped: 1,102 \(6 Dec/);
});

test("excluded before testing on the real census: 56 hooks and 0 active when dropped (census of 4 Dec), read from the file",
  { skip: !fs.existsSync(path.join(ROOT, "data/raw/rpc/census-2026-12-04.jsonl")) }, () => {
  const c = loadCensus(ROOT);
  assert.equal(c.decision.file, "data/raw/rpc/census-2026-12-04.jsonl");
  const e = excludedBeforeTesting(c, { per_dex: { ALL: { is_honeypot: { unknown: 1 } } } }, "q2");
  assert.match(e.find((x) => x.id === "transfer_hook")!.reason, /^dropped before testing on 6 Dec \(56 mints then\); kept out after the \d+ Dec census raised it to /);
  assert.match(e.find((x) => x.id === "mint_freeze_authority")!.reason, /^0 active when dropped \(6 Dec\); /);
});
