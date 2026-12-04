// Per-signal metrics for P1 and P2 (pure). Every signal is reported on its own: there is NEVER an average across
// signals. The table also says how many signals were tested, so the multiple-comparisons problem is visible
// (with m signals at α = 0.05, ~0.05·m look "significant" by chance; Bonferroni threshold = α / m).
//
// A signal is binary (1 = present). "Positive" outcome = survives the horizon: T > horizon.
//   - known survivor: T > horizon (dead later or censored later);
//   - known dead: event = 1 and T ≤ horizon;
//   - unknown: censored with T ≤ horizon → excluded from precision/recall (counted in `excluded_censored`), but kept
//     in KM and log-rank, which handle censoring.
// precision = P(survives | signal = 1); recall = P(signal = 1 | survives); both on known outcomes, weighted by `weight`.
// P1: use the rows as they are (signals known at creation), horizon = 1.
// P2: use landmark(rows, 1) (src/survival/landmark.ts) and horizons shifted by the landmark (7 d → 167, 14 d → 335).

import { kaplanMeier, survivalAt, MIN_AT_RISK, type SurvObs, type SurvivalAt } from "./km.js";
import { logRank, type LogRankResult } from "./logrank.js";

export interface SignalRow extends SurvObs {
  signals: Readonly<Record<string, 0 | 1 | null>>;
}

export interface SignalMetrics {
  signal: string;
  horizon: number;
  /** rows with this signal known (0 or 1); null = signal missing for that row, excluded */
  n: number;
  n_with_signal: number;
  n_missing_signal: number;
  excluded_censored: number;
  tp: number; fp: number; fn: number; tn: number;
  precision: number | null;
  recall: number | null;
  base_rate: number | null;
  km: { with: SurvivalAt; without: SurvivalAt };
  logrank: LogRankResult | null;
}

export interface SignalTable {
  horizon: number;
  n_signals_tested: number;
  alpha: number;
  bonferroni_alpha: number;
  signals: SignalMetrics[];
}

export function signalTable(rows: readonly SignalRow[], signalNames: readonly string[], horizon: number,
  opts: { alpha?: number; minAtRisk?: number } = {}): SignalTable {
  const alpha = opts.alpha ?? 0.05, minAtRisk = opts.minAtRisk ?? MIN_AT_RISK;
  const signals = signalNames.map((name): SignalMetrics => {
    const known = rows.filter((r) => r.signals[name] === 0 || r.signals[name] === 1);
    let tp = 0, fp = 0, fn = 0, tn = 0, excluded = 0;
    for (const r of known) {
      const w = r.weight ?? 1;
      const survived = r.T > horizon ? true : r.event === 1 ? false : null;
      if (survived === null) { excluded++; continue; }
      const s = r.signals[name] === 1;
      if (s && survived) tp += w; else if (s) fp += w; else if (survived) fn += w; else tn += w;
    }
    const withS = known.filter((r) => r.signals[name] === 1), without = known.filter((r) => r.signals[name] === 0);
    const at = (g: readonly SignalRow[]) => survivalAt(kaplanMeier(g), g, horizon, minAtRisk);
    const div = (a: number, b: number) => (b > 0 ? a / b : null);
    return {
      signal: name, horizon, n: known.length, n_with_signal: withS.length, n_missing_signal: rows.length - known.length,
      excluded_censored: excluded, tp, fp, fn, tn,
      precision: div(tp, tp + fp), recall: div(tp, tp + fn), base_rate: div(tp + fn, tp + fp + fn + tn),
      km: { with: at(withS), without: at(without) },
      logrank: withS.length && without.length ? logRank({ with: withS, without }) : null,
    };
  });
  return { horizon, n_signals_tested: signalNames.length, alpha, bonferroni_alpha: alpha / Math.max(1, signalNames.length), signals };
}
