// H-TM: does tokens/multi?include=top_pools give the same extra pools as tokens/{mint}/pools? (docs/pipeline-plan.md § H-TM)
// Pure functions: per-token comparison, the decision rule and the exact binomial bounds.
import { extraPools, type PoolRec, type TokenMultiRec } from "./cg-parse.js";

export interface TokenInput {
  mint: string;
  launchpad: string | null;
  set: "sample" | "e2e";
  curve: string;
  destination: string | null;
  tm: TokenMultiRec | null; // null: token absent from the tokens/multi answer
  tp: PoolRec[];
  /** volume of an extra pool: number, null = fetch failed (unknown), undefined = not fetched */
  volume: (pool: string) => number | null | undefined;
}

export interface TokenComparison {
  mint: string;
  launchpad: string | null;
  set: "sample" | "e2e";
  tm_found: boolean;
  tm_top_pools: number;
  extras_tp: string[];
  extras_tm: string[];
  same_set: boolean;
  only_tp: string[];
  only_tm: string[];
  base_unknown: string[];
  volume_unknown: string[];
  /** extra pools with volume > 0 (or unknown volume: counted as having volume, conservatively) */
  with_volume: string[];
  /** extra pools with volume that tokens/multi does NOT list: what H-TM would lose */
  missed_by_tm: string[];
  /** extra pools with volume that tokens/{mint}/pools does NOT list */
  missed_by_tp: string[];
}

export function compareToken(t: TokenInput): TokenComparison {
  const baseOfTp = new Map(t.tp.map((p) => [p.address, p.base]));
  const tmPools: PoolRec[] = t.tm
    ? t.tm.pools.concat(t.tm.top_pool_ids.filter((id) => !t.tm!.pools.some((p) => p.address === id)).map((id) => ({ address: id, dex: null, base: null, quote: null, reserve_usd: null, pool_created_at: null, launchpad_details: null })))
    : [];
  const eTp = extraPools(t.mint, t.tp, t.curve, t.destination);
  const eTm = extraPools(t.mint, tmPools, t.curve, t.destination, (a) => baseOfTp.get(a) ?? null);
  const tp = new Set(eTp.map((e) => e.address)), tm = new Set(eTm.map((e) => e.address));
  const union = [...new Set([...tp, ...tm])].sort();
  const vol = (a: string) => t.volume(a);
  const withVolume = union.filter((a) => { const v = vol(a); return v === null || v === undefined || v > 0; });
  return {
    mint: t.mint, launchpad: t.launchpad, set: t.set, tm_found: t.tm !== null, tm_top_pools: t.tm?.top_pool_ids.length ?? 0,
    extras_tp: [...tp].sort(), extras_tm: [...tm].sort(),
    same_set: tp.size === tm.size && [...tp].every((a) => tm.has(a)),
    only_tp: [...tp].filter((a) => !tm.has(a)).sort(), only_tm: [...tm].filter((a) => !tp.has(a)).sort(),
    base_unknown: [...eTp, ...eTm].filter((e) => !e.base_known).map((e) => e.address),
    volume_unknown: union.filter((a) => { const v = vol(a); return v === null || v === undefined; }),
    with_volume: withVolume,
    missed_by_tm: withVolume.filter((a) => !tm.has(a)),
    missed_by_tp: withVolume.filter((a) => !tp.has(a)),
  };
}

// exact binomial ------------------------------------------------------------------------------------------------
export function binomCdf(k: number, n: number, p: number): number {
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (p <= 0) return 1;
  if (p >= 1) return 0;
  let logC = 0, s = 0;
  const lp = Math.log(p), lq = Math.log1p(-p);
  for (let i = 0; i <= k; i++) {
    if (i > 0) logC += Math.log(n - i + 1) - Math.log(i);
    s += Math.exp(logC + i * lp + (n - i) * lq);
  }
  return Math.min(1, s);
}
const solve = (f: (p: number) => number, target: number) => { // f decreasing in p
  let lo = 0, hi = 1;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (f(mid) > target) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
};
/** Exact (Clopper-Pearson) two-sided interval at 1 − alpha. */
export function clopperPearson(k: number, n: number, alpha = 0.05): [number, number] {
  if (!(Number.isInteger(k) && Number.isInteger(n) && n > 0 && k >= 0 && k <= n)) throw new Error(`bad k/n: ${k}/${n}`);
  const lower = k === 0 ? 0 : solve((p) => -(1 - binomCdf(k - 1, n, p)), -alpha / 2);
  const upper = k === n ? 1 : solve((p) => binomCdf(k, n, p), alpha / 2);
  return [lower, upper];
}

// decision rule -------------------------------------------------------------------------------------------------
export const MIN_VOLUME_TOKENS = 10;
export const MIN_MATCH_RATE = 0.99;

export interface Decision {
  n: number;
  n_same_set: number;
  match_rate: number;
  n_with_volume_outside: number;
  k_missed_by_tm: number;
  rule: "strict" | "bound";
  accepted: boolean;
  why: string;
  bound: { k: number; n: number; method: "rule of three" | "Clopper-Pearson 95 %"; lower: number; upper: number } | null;
}

export function decide(rows: readonly TokenComparison[]): Decision {
  const n = rows.length;
  if (!n) throw new Error("no token compared");
  const same = rows.filter((r) => r.same_set).length;
  const vol = rows.filter((r) => r.with_volume.length > 0);
  const k = rows.filter((r) => r.missed_by_tm.length > 0).length;
  const base = { n, n_same_set: same, match_rate: same / n, n_with_volume_outside: vol.length, k_missed_by_tm: k };
  if (vol.length >= MIN_VOLUME_TOKENS) {
    const coverAll = vol.every((r) => r.missed_by_tm.length === 0);
    const accepted = same / n >= MIN_MATCH_RATE && coverAll;
    return { ...base, rule: "strict", accepted, bound: null,
      why: `${vol.length} tokens with volume outside curve and destination (≥ ${MIN_VOLUME_TOKENS}): needs ≥ 99 % same set (${same}/${n}) and 100 % of the volume tokens covered (${vol.length - vol.filter((r) => r.missed_by_tm.length).length}/${vol.length})` };
  }
  const [lower, upper] = k === 0 ? [0, 3 / n] : clopperPearson(k, n);
  return { ...base, rule: "bound", accepted: true,
    bound: { k, n, method: k === 0 ? "rule of three" : "Clopper-Pearson 95 %", lower, upper },
    why: `${vol.length} tokens with volume outside curve and destination (< ${MIN_VOLUME_TOKENS}): accepted, publishing the bound on the share of tokens where tokens/multi misses a pool with volume` };
}
