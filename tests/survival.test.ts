// Synthetic tests with known answers for km.ts, logrank.ts, landmark.ts and signals.ts. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { kaplanMeier, survivalAt, MIN_AT_RISK, type SurvObs } from "../src/survival/km.js";
import { logRank, chiSquareSf } from "../src/survival/logrank.js";
import { landmark } from "../src/survival/landmark.js";
import { signalTable, type SignalRow } from "../src/survival/signals.js";

const close = (a: number | null, b: number, tol = 1e-4, msg = "") =>
  assert.ok(a !== null && Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const obs = (spec: [number, 0 | 1][]): SurvObs[] => spec.map(([T, event]) => ({ T, event }));
const S = (o: SurvObs[], t: number) => {
  const km = kaplanMeier(o);
  let s = 1;
  for (const st of km.steps) if (st.t <= t) s = st.S;
  return s;
};

// 6-MP group of Freireich et al. (textbook example: Kleinbaum & Klein, "Survival Analysis", ch. 2). + = censored.
const SIX_MP = obs([[6, 1], [6, 1], [6, 1], [6, 0], [7, 1], [9, 0], [10, 1], [10, 0], [11, 0], [13, 1], [16, 1], [17, 0],
  [19, 0], [20, 0], [22, 1], [23, 1], [25, 0], [32, 0], [32, 0], [34, 0], [35, 0]]);

test("textbook example (6-MP): published S(t) and at-risk counts", () => {
  const km = kaplanMeier(SIX_MP);
  const deaths = km.steps.filter((s) => s.events > 0);
  assert.deepEqual(deaths.map((s) => s.t), [6, 7, 10, 13, 16, 22, 23]);
  assert.deepEqual(deaths.map((s) => s.atRisk), [21, 17, 15, 12, 11, 7, 6]);
  const published = [0.857, 0.807, 0.753, 0.69, 0.627, 0.538, 0.448];
  deaths.forEach((s, i) => close(s.S, published[i]!, 5e-4, `t=${s.t}`));
});

test("hand example with ties: S(t) step by step", () => {
  // T: 1, 2, 2+, 3, 4+, 4, 5 → by hand: 6/7, ·5/6, ·3/4, ·2/3, ·0/1
  const km = kaplanMeier(obs([[1, 1], [2, 1], [2, 0], [3, 1], [4, 0], [4, 1], [5, 1]]));
  assert.deepEqual(km.steps.map((s) => [s.t, s.atRisk, s.events, s.censored]),
    [[1, 7, 1, 0], [2, 6, 1, 1], [3, 4, 1, 0], [4, 3, 1, 1], [5, 1, 1, 0]]);
  const expected = [6 / 7, 5 / 7, 15 / 28, 10 / 28, 0];
  km.steps.forEach((s, i) => close(s.S, expected[i]!, 1e-12));
});

test("ties: at equal T deaths come before censorings (the censored token is still at risk)", () => {
  const o = obs([[2, 1], [2, 0], [3, 1]]);
  close(S(o, 2), 2 / 3, 1e-12); // censor-first would give 1/2
  assert.equal(kaplanMeier(o).steps[0]!.atRisk, 3);
});

test("all events, no censoring → empirical survival P(T > t)", () => {
  const T = [0, 1, 1, 3, 5, 5, 8, 9];
  const o = T.map((t) => ({ T: t, event: 1 as const }));
  for (const t of [0, 1, 2, 3, 4, 5, 8, 9, 10]) close(S(o, t), T.filter((x) => x > t).length / T.length, 1e-12, `t=${t}`);
});

test("all censored → S = 1 everywhere, no CI", () => {
  const km = kaplanMeier(obs([[1, 0], [5, 0], [5, 0], [9, 0]]));
  for (const s of km.steps) { assert.equal(s.S, 1); assert.equal(s.lower, null); }
});

test("Greenwood with log-log transform: known case (6-MP at t = 6) and hand values", () => {
  const six = kaplanMeier(SIX_MP).steps.find((s) => s.t === 6)!;
  close(six.lower, 0.620, 1e-3, "6-MP lower"); // R survfit(conf.type = "log-log"): 0.620–0.952
  close(six.upper, 0.952, 1e-3, "6-MP upper");
  // hand: S = 6/7, Σ = 1/42 → se(log(−log S)) = √Σ / |log S|; CI = S^exp(±1.96·se)
  const km = kaplanMeier(obs([[1, 1], [2, 1], [2, 0], [3, 1], [4, 0], [4, 1], [5, 1]]));
  close(km.steps[0]!.greenwood, 1 / 42, 1e-12);
  close(km.steps[0]!.lower, 0.3340538792922221, 1e-9);
  close(km.steps[0]!.upper, 0.9785610585261755, 1e-9);
  close(km.steps[1]!.lower, 0.25815366545879487, 1e-9);
  close(km.steps[1]!.upper, 0.9197974560448583, 1e-9);
  assert.equal(km.steps.at(-1)!.lower, null); // S = 0: undefined
});

test("weight 2 is the same as duplicating the row (frequency weights)", () => {
  const base = obs([[1, 1], [2, 0], [3, 1], [4, 1], [6, 0], [7, 1]]);
  const weighted = base.map((o, i) => (i === 2 ? { ...o, weight: 2 } : o));
  const dup = [...base, base[2]!];
  const a = kaplanMeier(weighted).steps, b = kaplanMeier(dup).steps;
  assert.equal(a.length, b.length);
  a.forEach((s, i) => {
    for (const k of ["t", "atRisk", "events", "censored", "S", "greenwood", "lower", "upper"] as const) {
      if (s[k] === null || b[i]![k] === null) assert.equal(s[k], b[i]![k], `${k} at step ${i}`);
      else close(s[k] as number, b[i]![k] as number, 1e-12, `${k} at step ${i}`);
    }
  });
});

test("sampling weights: S uses the weights but there is no CI and 'no data' counts real rows", () => {
  const o: SurvObs[] = [...Array(40)].map((_, i) => ({ T: i < 20 ? 1 : 10, event: 1, weight: i < 20 ? 1 : 26.7 }));
  const km = kaplanMeier(o, { weightKind: "sampling" });
  close(km.steps[0]!.S, 1 - 20 / (20 + 20 * 26.7), 1e-12);
  assert.equal(km.steps[0]!.lower, null);
  const at = survivalAt(km, o, 1, 30);
  assert.equal(at.noData, true); // 20 real rows after 1 h (weighted: 534) < 30 → no data
});

test("'no data' below 30 at risk after the horizon; value at 30 (configurable)", () => {
  const mk = (after: number) => [...obs(Array(10).fill([0, 1])), ...obs(Array(after).fill([100, 0]))];
  assert.equal(MIN_AT_RISK, 30);
  const a = mk(29), b = mk(30);
  assert.equal(survivalAt(kaplanMeier(a), a, 24).noData, true);
  const r = survivalAt(kaplanMeier(b), b, 24);
  assert.equal(r.noData, false);
  if (!r.noData) close(r.S, 30 / 40, 1e-12);
  assert.equal(survivalAt(kaplanMeier(a), a, 24, 29).noData, false);
});

test("landmark: keeps only alive after L (T > L), shifts the origin; dead or censored at L are excluded", () => {
  const o = obs([[0, 1], [1, 1], [1, 0], [2, 1], [5, 0], [30, 1]]);
  assert.deepEqual(landmark(o, 1), obs([[1, 1], [4, 0], [29, 1]]));
  assert.deepEqual(landmark(o), landmark(o, 1));
});

test("chi-square survival function: known quantiles", () => {
  close(chiSquareSf(3.841458820694124, 1), 0.05, 1e-9);
  close(chiSquareSf(5.991464547107979, 2), 0.05, 1e-9);
  close(chiSquareSf(0.454936423119572, 1), 0.5, 1e-9);
  close(chiSquareSf(30, 10), 0.000857, 1e-6);
  assert.equal(chiSquareSf(0, 3), 1);
});

test("log-rank: identical groups → chi2 0, p 1; very different → tiny p; 3 groups → df 2", () => {
  const g = obs([[1, 1], [2, 1], [3, 0], [4, 1], [6, 1], [8, 0], [9, 1]]);
  const same = logRank({ a: g, b: g });
  close(same.chi2, 0, 1e-12);
  close(same.p, 1, 1e-12);
  const early = obs(Array(40).fill([1, 1])), late = obs(Array(40).fill([100, 1]));
  const diff = logRank({ early, late });
  assert.ok(diff.p < 1e-10, `p = ${diff.p}`);
  close(diff.observed[0]!, 40, 1e-12);
  close(diff.expected[0]!, 20, 1e-12);
  const three = logRank({ a: g, b: g, c: early });
  assert.equal(three.df, 2);
  assert.ok(three.p < 0.05);
});

test("log-rank: hand-computed two-group case", () => {
  // A: 1, 3 · B: 2, 4. t=1: n=(2,2) d=1 → E_A=1/2, V=1/4; t=2: n=(1,2) d=1 → E_A=1/3, V=2/9;
  // t=3: n=(1,1) → E_A=1/2, V=1/4; t=4: n=(0,1) → E_A=0, V=0. O_A=2, E_A=4/3, V=13/18 → chi2 = (2/3)²/(13/18) = 8/13
  const r = logRank({ A: obs([[1, 1], [3, 1]]), B: obs([[2, 1], [4, 1]]) });
  close(r.expected[0]!, 4 / 3, 1e-12);
  close(r.chi2, 8 / 13, 1e-12);
});

test("signals: precision/recall by hand, censored-before-horizon excluded, count of signals tested, no average", () => {
  const row = (T: number, event: 0 | 1, x: 0 | 1 | null, y: 0 | 1): SignalRow => ({ T, event, signals: { x, y } });
  // horizon 1: survived = T > 1. x=1: survivors 3, dead 1; x=0: survivors 1, dead 3; one censored at T=1 (excluded); one x=null
  const rows = [row(5, 1, 1, 0), row(9, 0, 1, 0), row(3, 1, 1, 1), row(1, 1, 1, 1), row(0, 1, 0, 0), row(1, 1, 0, 1),
    row(0, 1, 0, 0), row(4, 0, 0, 1), row(1, 0, 1, 0), row(7, 1, null, 1)];
  const t = signalTable(rows, ["x", "y"], 1);
  assert.equal(t.n_signals_tested, 2);
  close(t.bonferroni_alpha, 0.025, 1e-12);
  const x = t.signals.find((s) => s.signal === "x")!;
  assert.deepEqual([x.tp, x.fp, x.fn, x.tn, x.excluded_censored, x.n_missing_signal], [3, 1, 1, 3, 1, 1]);
  close(x.precision, 3 / 4, 1e-12);
  close(x.recall, 3 / 4, 1e-12);
  close(x.base_rate, 4 / 8, 1e-12);
  assert.ok(x.logrank && x.logrank.df === 1);
  assert.equal(x.km.with.noData, true); // n < 30
  assert.equal(t.signals.length, 2);
  assert.ok(!("average" in t) && !("mean" in t));
});
