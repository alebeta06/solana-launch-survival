// Cluster bootstrap CI for Kaplan-Meier S(t) (pure, no I/O). Decision 6 of docs/pipeline-plan.md: pump-fun is a sample of
// megafilter PAGES (20 consecutive pools each), so its tokens are not independent draws; the CI resamples whole pages.
// Percentile interval over B resamples of the clusters (with replacement, same number of clusters). Seeded: reproducible.
import { kaplanMeier, type SurvObs } from "./km.js";

export interface ClusterObs extends SurvObs { cluster: string }

/** mulberry32: small seeded PRNG, good enough for resampling indices. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** S(t) of a KM result as a step function (1 before the first step). */
export function sAt(steps: readonly { t: number; S: number }[], t: number): number {
  let S = 1;
  for (const s of steps) if (s.t <= t) S = s.S; else break;
  return S;
}

const quantile = (sorted: readonly number[], q: number) => {
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
};

export interface BootstrapOptions { B?: number; seed?: number; alpha?: number }

/** Percentile CI of S(t) at each of `times`, resampling clusters. */
export function clusterBootstrapS(obs: readonly ClusterObs[], times: readonly number[], o: BootstrapOptions = {}): { t: number; lower: number; upper: number }[] {
  const B = o.B ?? 2000, alpha = o.alpha ?? 0.05, rand = rng(o.seed ?? 20261206);
  const byCluster = new Map<string, ClusterObs[]>();
  for (const x of obs) { if (!byCluster.has(x.cluster)) byCluster.set(x.cluster, []); byCluster.get(x.cluster)!.push(x); }
  const clusters = [...byCluster.keys()].sort().map((k) => byCluster.get(k)!);
  if (!clusters.length) throw new Error("no cluster to resample");
  const draws: number[][] = times.map(() => []);
  for (let b = 0; b < B; b++) {
    const sample: SurvObs[] = [];
    for (let i = 0; i < clusters.length; i++) sample.push(...clusters[Math.floor(rand() * clusters.length)]!);
    const km = kaplanMeier(sample);
    times.forEach((t, i) => draws[i]!.push(sAt(km.steps, t)));
  }
  return times.map((t, i) => { const d = draws[i]!.sort((a, b) => a - b); return { t, lower: quantile(d, alpha / 2), upper: quantile(d, 1 - alpha / 2) }; });
}
