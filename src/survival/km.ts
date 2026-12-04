// Kaplan-Meier with right censoring (pure, no I/O).
//
// Input convention = deathOf (src/survival/death.ts): T in hours from creation (end-of-hour convention).
//   event = 1: death at T.  event = 0: censored at T, i.e. known alive through T (true death time > T).
// S(t) = P(T > t). At risk at t: every observation with T ≥ t. Ties: at equal T, deaths are processed before
// censorings (a censoring at t is still at risk at t), the usual convention.
// Weights: "frequency" (default) = a weight w is exactly w identical rows; Greenwood uses the weighted counts.
// "sampling" (e.g. pump-fun sampled at ~3.75 % → weight 1/fraction): S(t) uses the weighted counts, but the Greenwood
// CI is NOT valid (it would treat 1/fraction as real observations), so it is not returned.
// The "no data" rule (minAtRisk) always counts real rows (unweighted), never weights.

export const MIN_AT_RISK = 30;
export const Z95 = 1.959963984540054;

export interface SurvObs {
  T: number;
  event: 0 | 1;
  weight?: number;
}

export interface KMStep {
  t: number;
  /** weighted number at risk (T ≥ t) */
  atRisk: number;
  /** real rows at risk (unweighted) */
  atRiskRows: number;
  events: number;
  censored: number;
  /** S(t) = P(T > t), after the deaths at t */
  S: number;
  /** Greenwood sum Σ d / (n (n − d)) up to t */
  greenwood: number;
  /** 95 % CI, Greenwood with the log-log transform; null where undefined (S ∈ {0, 1}) or with sampling weights */
  lower: number | null;
  upper: number | null;
}

export interface KMResult {
  steps: KMStep[];
  n: number;
  nRows: number;
  weightKind: "frequency" | "sampling";
}

export interface KMOptions {
  weightKind?: "frequency" | "sampling";
  z?: number;
}

export function kaplanMeier(obs: readonly SurvObs[], opts: KMOptions = {}): KMResult {
  const weightKind = opts.weightKind ?? "frequency";
  const z = opts.z ?? Z95;
  for (const o of obs) {
    if (!Number.isFinite(o.T)) throw new RangeError(`T must be finite, got ${o.T}`);
    if (o.event !== 0 && o.event !== 1) throw new RangeError(`event must be 0 or 1, got ${o.event}`);
    const w = o.weight ?? 1;
    if (!Number.isFinite(w) || w <= 0) throw new RangeError(`weight must be > 0, got ${w}`);
  }
  const times = [...new Set(obs.map((o) => o.T))].sort((a, b) => a - b);
  let S = 1;
  let gw = 0;
  let undefinedVar = false;
  const steps: KMStep[] = [];
  for (const t of times) {
    let atRisk = 0, atRiskRows = 0, d = 0, c = 0;
    for (const o of obs) {
      const w = o.weight ?? 1;
      if (o.T >= t) { atRisk += w; atRiskRows++; }
      if (o.T === t) { if (o.event === 1) d += w; else c += w; }
    }
    if (d > 0) {
      S *= 1 - d / atRisk;
      if (atRisk - d > 0) gw += d / (atRisk * (atRisk - d));
      else undefinedVar = true; // S reaches 0
    }
    let lower: number | null = null, upper: number | null = null;
    if (weightKind === "frequency" && !undefinedVar && S > 0 && S < 1) {
      const logS = Math.log(S);
      const se = Math.sqrt(gw) / Math.abs(logS); // se of log(−log S)
      lower = Math.pow(S, Math.exp(z * se));
      upper = Math.pow(S, Math.exp(-z * se));
    }
    steps.push({ t, atRisk, atRiskRows, events: d, censored: c, S, greenwood: gw, lower, upper });
  }
  return { steps, n: obs.reduce((s, o) => s + (o.weight ?? 1), 0), nRows: obs.length, weightKind };
}

export type SurvivalAt =
  | { noData: false; horizon: number; S: number; lower: number | null; upper: number | null; atRiskRows: number; atRisk: number }
  | { noData: true; horizon: number; reason: string; atRiskRows: number };

/**
 * S(horizon) = P(T > horizon). "No data" when fewer than `minAtRisk` real rows are still at risk just after the
 * horizon (T > horizon), i.e. the estimate rests on too few tokens.
 */
export function survivalAt(km: KMResult, obs: readonly SurvObs[], horizon: number, minAtRisk = MIN_AT_RISK): SurvivalAt {
  const atRiskRows = obs.filter((o) => o.T > horizon).length;
  if (atRiskRows < minAtRisk)
    return { noData: true, horizon, reason: `${atRiskRows} at risk after ${horizon} h < ${minAtRisk}`, atRiskRows };
  let step: KMStep | undefined;
  for (const s of km.steps) if (s.t <= horizon) step = s; else break;
  const atRisk = obs.filter((o) => o.T > horizon).reduce((s, o) => s + (o.weight ?? 1), 0);
  if (!step) return { noData: false, horizon, S: 1, lower: null, upper: null, atRiskRows, atRisk };
  return { noData: false, horizon, S: step.S, lower: step.lower, upper: step.upper, atRiskRows, atRisk };
}
