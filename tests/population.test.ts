// Stage 0 (population) on synthetic captures: no network, no files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPopulation, limitPerLaunchpad, pumpfunSampling, type CaptureInput, type CohortRow } from "../scripts/pipeline/lib/population.js";

const H = 3600 * 1000;
const T = Date.parse("2026-12-04T18:30:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
let seq = 0;
const row = (dex: string, ageH: number, extra: Partial<CohortRow> = {}): CohortRow => {
  seq++;
  return { pool_address: `pool${seq}`, base_token_mint: `mint${seq}`, dex, pool_created_at: iso(T - ageH * H), captured_at: iso(T), page: dex === "pump-fun" ? 1 : null, ...extra };
};
const noPilots = { mints: new Set<string>(), pools: new Set<string>(), listed: 0 };
const cap = (cohort: string, rows: CohortRow[], pumpfun = { pages_in_file: 2, population_pages: 50, fraction: 0.04, design_fraction: 0.04 }): CaptureInput =>
  ({ cohort, file: `cohorts-${cohort}.jsonl`, rows, pumpfun });

test("age cut: < 7 d at captured_at is in, exactly 7 d is out", () => {
  const inRow = row("meteora-dbc", 7 * 24 - 1 / 3600), outRow = row("meteora-dbc", 7 * 24);
  const { rows, report } = buildPopulation([cap("2026-12-04", [inRow, outRow])], noPilots);
  assert.deepEqual(rows.map((r) => r.mint), [inRow.base_token_mint]);
  assert.equal(report.per_cohort["2026-12-04"]!["meteora-dbc"]!.excluded_age_7d, 1);
});

test("pilots are excluded by mint OR by pool, and each way is counted", () => {
  const a = row("bags-fm", 1), b = row("bags-fm", 1), c = row("bags-fm", 1), d = row("bags-fm", 1);
  const pilots = { mints: new Set([a.base_token_mint, c.base_token_mint, "mint-not-captured"]), pools: new Set([b.pool_address, c.pool_address]), listed: 3 };
  const { rows, report } = buildPopulation([cap("2026-12-02", [a, b, c, d])], pilots);
  assert.deepEqual(rows.map((r) => r.mint), [d.base_token_mint]);
  assert.deepEqual(report.pilots, { listed: 3, excluded: 3, by_mint_only: 1, by_pool_only: 1, by_both: 1, not_found: 1 });
});

test("duplicates: the earliest capture wins, whatever the input order; both kinds are reported", () => {
  const x = row("stonkfun", 2);
  const again = { ...x, pool_address: "other-pool", captured_at: iso(T + 48 * H), pool_created_at: iso(T + 47 * H) };
  const twin = { ...row("stonkfun", 3), base_token_mint: x.base_token_mint };
  const { rows, report } = buildPopulation([cap("2026-12-06", [again]), cap("2026-12-04", [x, twin])], noPilots);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.cohort, "2026-12-04");
  assert.equal(rows[0]!.pool_address, x.pool_address);
  assert.equal(report.per_cohort["2026-12-04"]!.stonkfun!.dup_within_capture, 1);
  assert.equal(report.per_cohort["2026-12-06"]!.stonkfun!.dup_previous_capture, 1);
  assert.equal(report.warnings.filter((w) => /repeated inside|already in an earlier/.test(w)).length, 2);
});

test("pump-fun carries page, cluster and weight 1/f; other launchpads weight 1 and no page", () => {
  const p = row("pump-fun", 5, { page: 37 }), m = row("meteora-dbc", 5);
  const { rows } = buildPopulation([cap("2026-12-04", [p, m])], noPilots);
  const pf = rows.find((r) => r.launchpad === "pump-fun")!, md = rows.find((r) => r.launchpad === "meteora-dbc")!;
  assert.equal(pf.page, 37);
  assert.equal(pf.cluster, "2026-12-04:37");
  assert.equal(pf.sampling_fraction, 0.04);
  assert.equal(pf.weight, 25);
  assert.deepEqual([md.page, md.cluster, md.sampling_fraction, md.weight], [null, null, 1, 1]);
});

test("pumpfunSampling reads both summary formats; f uses the pages actually in the file and flags the difference", () => {
  const rows = [row("pump-fun", 1, { page: 3 }), row("pump-fun", 1, { page: 3 }), row("pump-fun", 1, { page: 9 })];
  // capture 1 format: lastDensePage + pages_requested (one requested page was discarded → not in the file)
  const s1 = pumpfunSampling({ per_launchpad: { "pump-fun": { lastDensePage: 100, pages_requested: 3 } } }, rows)!;
  assert.deepEqual(s1, { pages_in_file: 2, population_pages: 100, fraction: 0.02, design_fraction: 0.03 });
  // capture 2 format: population_pages
  const s2 = pumpfunSampling({ per_launchpad: { "pump-fun": { population_pages: 40, pages_requested: 2 } } }, rows)!;
  assert.equal(s2.fraction, 0.05);
  const { report } = buildPopulation([cap("2026-12-02", rows, s1)], noPilots);
  assert.ok(report.warnings.some((w) => /effective f 0\.020000.*design f 0\.030000/.test(w)));
  assert.throws(() => pumpfunSampling({ per_launchpad: {} }, rows), /without pump-fun sampling/);
  assert.throws(() => pumpfunSampling({ per_launchpad: { "pump-fun": { lastDensePage: 9, pages_requested: 1 } } }, [row("pump-fun", 1, { page: null })]), /without page/);
});

test("--limit: N per launchpad (all if fewer), fixed seed is deterministic and independent of input order", () => {
  const rows = buildPopulation([cap("2026-12-04", [
    ...Array.from({ length: 40 }, () => row("meteora-dbc", 1)),
    ...Array.from({ length: 3 }, () => row("bags-fm", 1)),
  ])], noPilots).rows;
  const a = limitPerLaunchpad(rows, 10, 7), b = limitPerLaunchpad([...rows].reverse(), 10, 7), c = limitPerLaunchpad(rows, 10, 8);
  assert.equal(a.filter((r) => r.launchpad === "meteora-dbc").length, 10);
  assert.equal(a.filter((r) => r.launchpad === "bags-fm").length, 3);
  assert.deepEqual(a.map((r) => r.mint), b.map((r) => r.mint));
  assert.notDeepEqual(a.map((r) => r.mint), c.map((r) => r.mint));
  assert.throws(() => limitPerLaunchpad(rows, 0, 1));
});
