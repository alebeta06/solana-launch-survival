// Stage 0 (no network): from the captured cohorts to one row per token.
// Rules (docs/pipeline-plan.md § a, § b):
// - one token per mint across captures (earliest capture wins; every duplicate is reported);
// - age cut: only pools with captured_at − pool_created_at < 7 d (spike.md § Regla de análisis);
// - pilot tokens out, matched by base_token_mint OR pool_address;
// - pump-fun is a page sample: each token carries its page (cluster for the page bootstrap) and weight 1/f,
//   f = pages whose pools are in the file / pages in the frame.

export const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export interface CohortRow {
  pool_address: string;
  base_token_mint: string;
  dex: string;
  pool_created_at: string;
  captured_at: string;
  page?: number | null;
  [k: string]: unknown;
}

export interface PumpfunSampling {
  pages_in_file: number;
  population_pages: number;
  fraction: number;
  /** As documented in the capture summary (design), when it differs from the effective one. */
  design_fraction: number;
}

export interface CaptureInput {
  cohort: string; // e.g. "2026-12-02"
  file: string; // repo-relative path of the cohorts JSONL
  rows: CohortRow[];
  pumpfun: PumpfunSampling | null;
}

export interface PopulationRow {
  mint: string;
  pool_address: string;
  launchpad: string;
  cohort: string;
  capture_file: string;
  pool_created_at: string;
  captured_at: string;
  age_at_capture_h: number;
  /** pump-fun only: megafilter page (the sampling unit). */
  page: number | null;
  /** pump-fun only: bootstrap cluster id `${cohort}:${page}`. */
  cluster: string | null;
  sampling_fraction: number;
  weight: number;
}

export interface CellReport {
  n_file: number;
  dup_within_capture: number;
  dup_previous_capture: number;
  excluded_age_7d: number;
  excluded_pilot: number;
  n: number;
}

export interface PopulationReport {
  per_cohort: Record<string, Record<string, CellReport>>;
  pilots: { listed: number; excluded: number; by_mint_only: number; by_pool_only: number; by_both: number; not_found: number };
  pumpfun_sampling: Record<string, PumpfunSampling | null>;
  warnings: string[];
  n_total: number;
}

export interface Pilots {
  mints: ReadonlySet<string>;
  pools: ReadonlySet<string>;
  listed: number;
}

/** pump-fun sampling of one capture, from its summary (both summary formats in use) and the pages actually in the file. */
export function pumpfunSampling(summary: unknown, rows: readonly CohortRow[]): PumpfunSampling | null {
  const pf = (summary as { per_launchpad?: Record<string, Record<string, unknown>> })?.per_launchpad?.["pump-fun"];
  const pfRows = rows.filter((r) => r.dex === "pump-fun");
  if (!pf) {
    if (pfRows.length) throw new Error("pump-fun rows without pump-fun sampling info in the summary");
    return null;
  }
  const population = Number(pf.population_pages ?? pf.lastDensePage);
  const requested = Number(pf.pages_requested);
  if (!Number.isInteger(population) || population <= 0 || !Number.isInteger(requested))
    throw new Error("pump-fun summary lacks population_pages/lastDensePage or pages_requested");
  const pages = new Set<number>();
  for (const r of pfRows) {
    if (typeof r.page !== "number") throw new Error(`pump-fun row without page: ${r.pool_address}`);
    pages.add(r.page);
  }
  return { pages_in_file: pages.size, population_pages: population, fraction: pages.size / population, design_fraction: requested / population };
}

export function buildPopulation(captures: readonly CaptureInput[], pilots: Pilots): { rows: PopulationRow[]; report: PopulationReport } {
  const ordered = [...captures].sort((a, b) => a.cohort.localeCompare(b.cohort));
  const report: PopulationReport = {
    per_cohort: {},
    pilots: { listed: pilots.listed, excluded: 0, by_mint_only: 0, by_pool_only: 0, by_both: 0, not_found: 0 },
    pumpfun_sampling: {},
    warnings: [],
    n_total: 0,
  };
  const seenMint = new Map<string, string>(); // mint → cohort where it was first seen
  const pilotHits = new Set<string>(); // pilot mints/pools matched
  const rows: PopulationRow[] = [];

  for (const cap of ordered) {
    report.pumpfun_sampling[cap.cohort] = cap.pumpfun;
    if (cap.pumpfun && Math.abs(cap.pumpfun.fraction - cap.pumpfun.design_fraction) > 1e-9)
      report.warnings.push(
        `${cap.cohort}: pump-fun pages in file ${cap.pumpfun.pages_in_file} of ${cap.pumpfun.population_pages} ` +
          `(effective f ${cap.pumpfun.fraction.toFixed(6)}) vs design f ${cap.pumpfun.design_fraction.toFixed(6)}; weights use the effective f`,
      );
    const cells: Record<string, CellReport> = (report.per_cohort[cap.cohort] = {});
    const cell = (lp: string) => (cells[lp] ??= { n_file: 0, dup_within_capture: 0, dup_previous_capture: 0, excluded_age_7d: 0, excluded_pilot: 0, n: 0 });
    const dupWithin: string[] = [];
    const dupPrev: string[] = [];

    for (const r of cap.rows) {
      const c = cell(r.dex);
      c.n_file++;
      const first = seenMint.get(r.base_token_mint);
      if (first !== undefined) {
        if (first === cap.cohort) { c.dup_within_capture++; dupWithin.push(r.base_token_mint); }
        else { c.dup_previous_capture++; dupPrev.push(`${r.base_token_mint} (first in ${first})`); }
        continue;
      }
      seenMint.set(r.base_token_mint, cap.cohort);

      const created = Date.parse(r.pool_created_at), captured = Date.parse(r.captured_at);
      if (!Number.isFinite(created) || !Number.isFinite(captured)) throw new Error(`bad timestamps for ${r.pool_address}`);
      if (captured - created >= MAX_AGE_MS) { c.excluded_age_7d++; continue; }

      const byMint = pilots.mints.has(r.base_token_mint), byPool = pilots.pools.has(r.pool_address);
      if (byMint || byPool) {
        c.excluded_pilot++;
        report.pilots.excluded++;
        if (byMint && byPool) report.pilots.by_both++;
        else if (byMint) report.pilots.by_mint_only++;
        else report.pilots.by_pool_only++;
        if (byMint) pilotHits.add(`m:${r.base_token_mint}`);
        if (byPool) pilotHits.add(`p:${r.pool_address}`);
        continue;
      }

      const isPf = r.dex === "pump-fun";
      if (isPf && !cap.pumpfun) throw new Error(`${cap.cohort}: pump-fun row but no sampling info`);
      const f = isPf ? cap.pumpfun!.fraction : 1;
      rows.push({
        mint: r.base_token_mint,
        pool_address: r.pool_address,
        launchpad: r.dex,
        cohort: cap.cohort,
        capture_file: cap.file,
        pool_created_at: r.pool_created_at,
        captured_at: r.captured_at,
        age_at_capture_h: Math.round(((captured - created) / 3.6e6) * 1000) / 1000,
        page: isPf ? (r.page as number) : null,
        cluster: isPf ? `${cap.cohort}:${r.page}` : null,
        sampling_fraction: f,
        weight: 1 / f,
      });
      c.n++;
    }
    if (dupWithin.length) report.warnings.push(`${cap.cohort}: ${dupWithin.length} mint(s) repeated inside the capture (first kept): ${dupWithin.slice(0, 5).join(", ")}${dupWithin.length > 5 ? ", …" : ""}`);
    if (dupPrev.length) report.warnings.push(`${cap.cohort}: ${dupPrev.length} mint(s) already in an earlier capture (earliest kept): ${dupPrev.slice(0, 5).join(", ")}${dupPrev.length > 5 ? ", …" : ""}`);
  }
  // pilots listed but never matched (e.g. a pilot whose capture was not passed in)
  report.pilots.not_found = [...pilots.mints].filter((m) => !pilotHits.has(`m:${m}`)).length;
  report.n_total = rows.length;
  return { rows, report };
}

/** Deterministic PRNG (mulberry32). */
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

/** `--limit N`: N tokens per launchpad (all of them if fewer), random with a fixed seed, independent of input order. */
export function limitPerLaunchpad(rows: readonly PopulationRow[], n: number, seed: number): PopulationRow[] {
  if (!Number.isInteger(n) || n < 1) throw new Error(`--limit must be a positive integer, got ${n}`);
  const by = new Map<string, PopulationRow[]>();
  for (const r of rows) (by.get(r.launchpad) ?? by.set(r.launchpad, []).get(r.launchpad)!).push(r);
  const out: PopulationRow[] = [];
  for (const lp of [...by.keys()].sort()) {
    const g = [...by.get(lp)!].sort((a, b) => (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
    const rand = rng(seed ^ hash(lp));
    for (let i = g.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [g[i], g[j]] = [g[j]!, g[i]!];
    }
    out.push(...g.slice(0, n));
  }
  return out;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
