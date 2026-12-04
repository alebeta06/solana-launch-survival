// Log-rank test for two or more groups (pure, no I/O). Same time/censoring convention as km.ts (deathOf):
// at each distinct death time t, at risk = T ≥ t; deaths before censorings at equal T. Weights act as frequency
// weights (a weight w = w identical rows); with sampling weights the p-value is not valid.
// Statistic: (O − E)ᵀ V⁻¹ (O − E) over the first k − 1 groups, chi-square with k − 1 degrees of freedom.

import type { SurvObs } from "./km.js";

export interface LogRankResult {
  groups: string[];
  observed: number[];
  expected: number[];
  chi2: number;
  df: number;
  p: number;
}

export function logRank(groups: Readonly<Record<string, readonly SurvObs[]>>): LogRankResult {
  const names = Object.keys(groups);
  if (names.length < 2) throw new RangeError("log-rank needs at least 2 groups");
  const k = names.length;
  const all = names.flatMap((g, j) => groups[g]!.map((o) => ({ ...o, j, w: o.weight ?? 1 })));
  const deathTimes = [...new Set(all.filter((o) => o.event === 1).map((o) => o.T))].sort((a, b) => a - b);
  const O = new Array<number>(k).fill(0), E = new Array<number>(k).fill(0);
  const V = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (const t of deathTimes) {
    const nj = new Array<number>(k).fill(0), dj = new Array<number>(k).fill(0);
    for (const o of all) {
      if (o.T >= t) nj[o.j]! += o.w;
      if (o.T === t && o.event === 1) dj[o.j]! += o.w;
    }
    const n = nj.reduce((a, b) => a + b, 0), d = dj.reduce((a, b) => a + b, 0);
    for (let a = 0; a < k; a++) {
      O[a]! += dj[a]!;
      E[a]! += (d * nj[a]!) / n;
    }
    if (n <= 1) continue;
    const f = (d * (n - d)) / (n * n * (n - 1));
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++)
      V[a]![b]! += f * nj[a]! * ((a === b ? n : 0) - nj[b]!);
  }
  const m = k - 1;
  const diff = O.slice(0, m).map((o, a) => o - E[a]!);
  const sub = V.slice(0, m).map((row) => row.slice(0, m));
  const x = solve(sub, diff);
  const chi2 = x ? Math.max(0, diff.reduce((s, dv, a) => s + dv * x[a]!, 0)) : 0;
  return { groups: names, observed: O, expected: E, chi2, df: m, p: x ? chiSquareSf(chi2, m) : 1 };
}

/** Solves A x = b by Gaussian elimination with partial pivoting; null if A is singular (no information). */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-12) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let cc = c; cc <= n; cc++) M[r]![cc]! -= f * M[c]![cc]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** P(X ≥ x) for X ~ chi-square(df) = Q(df/2, x/2), the regularized upper incomplete gamma function. */
export function chiSquareSf(x: number, df: number): number {
  if (!(df > 0)) throw new RangeError(`df must be > 0, got ${df}`);
  if (x <= 0) return 1;
  return gammaQ(df / 2, x / 2);
}

function gammaQ(a: number, x: number): number {
  if (x < a + 1) {
    // series for P(a, x)
    let sum = 1 / a, term = sum;
    for (let n = 1; n < 1000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-15) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
  }
  // continued fraction for Q(a, x) (modified Lentz)
  const tiny = 1e-300;
  let b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

/** ln Γ(x), Lanczos approximation (g = 7, n = 9). */
function lnGamma(x: number): number {
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0]!;
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
