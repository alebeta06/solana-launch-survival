// Stages 5–6: tokens.jsonl, km.json and naive.json (scripts/pipeline/derive.ts), with no network.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CgClient } from "../scripts/lib/cg.js";
import { main, naiveLabel, NOT_STUDY_LOTES, notStudyNote, outDir } from "../scripts/pipeline/derive.js";
import { ALPHA, atLastSustained, buildKm, buildNaive, checkSamplingFractions, exactEdgeCi, LAST_SUSTAINED_NOTE } from "../scripts/pipeline/lib/findings-out.js";
import { runLote } from "../scripts/pipeline/lib/run-lote.js";
import { deriveLote, type TokenRow } from "../scripts/pipeline/lib/tokens.js";
import type { PopulationRow } from "../scripts/pipeline/lib/population.js";
import { kaplanMeier, survivalAt } from "../src/survival/km.js";
import { deathOf } from "../src/survival/death.js";
import { SCHEMAS } from "../web/lib/schemas.js";
import { world } from "./fake-cg.js";
import { VClock } from "./helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "derive-test-")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const meta = { schema_version: 1 as const, generated_at: "2026-12-06T12:00:00.000Z", generator: "test", query: "test", params: {} };
function tok(p: Partial<TokenRow> & Pick<TokenRow, "launchpad" | "status">): TokenRow {
  const t = { mint: `m${Math.random()}`, cohort: "2026-12-02", cluster: null, weight: 1, pool_created_at: "2026-12-01T00:00:00Z", curve: "c", destination: null,
    completed_at: null, extra_pools: [], complete: true, missing_ohlcv: [], lastObservedHour: 200, T: 0, h_star: -1, revivals: 0, last_sustained_hour: null,
    active_now: false, reserve: { curve_usd: 50, destination_usd: null, t_pm_curve: null, t_pm_destination: null }, t_ohlcv_first: null, t_ohlcv_last: null,
    pm_ohlcv_gap_h: 0, pm_gap_flag: false, excluded_usd: { curve_after_completion: 0, destination_before_completion: 0, before_h0: 0, after_last_observed: 0 }, ...p };
  // by default the $100 variant equals the main one
  return { ...t, sensitivity: p.sensitivity ?? { status: t.status, T: t.T, h_star: t.h_star, revivals: t.revivals, last_sustained_hour: t.last_sustained_hour, active_now: t.active_now } };
}

async function fakeLote(root: string, n: number, lote = "test") {
  const w = world(n);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  const runDir = path.join(root, "data/raw/pipeline/run", lote);
  const c = new CgClient({ apiKey: "FAKE-derive-key-0", scope: { name: "t", ledgerPath: path.join(root, "ledger.jsonl"), totalCap: 1e6, subBudgets: { graduation: 1e6, tokenpools: 1e6, ohlcv: 1e6, tokeninfo: 1e6 } },
    dataDir: path.join(root, "raw"), fetchImpl: w.fetchImpl, now: clock.now, sleep: clock.sleep, log: () => {} });
  try { assert.equal((await clock.drive(runLote(c, { dir: runDir, rows: w.rows, stage2: "tp", tokeninfo: new Set(), now: clock.now, log: () => {} }))).exitCode, 0); }
  finally { c.close(); }
  fs.writeFileSync(path.join(runDir, "run-rows.jsonl"), w.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { runDir, rows: w.rows as PopulationRow[] };
}

test("end to end (simulated lote): writes only data/derived/test, km.json and naive.json pass the web's SCHEMAS, meta says TEST SAMPLE", async () => {
  await fakeLote(dir, 60);
  const r = main(["--lote", "test"], dir, () => new Date("2026-12-06T12:00:00Z"));
  assert.equal(r.tokens, 60);
  const out = path.join(dir, "data/derived/test");
  assert.deepEqual(fs.readdirSync(out).sort(), ["km-raw.json", "km.json", "naive.json", "series.jsonl", "tokens.jsonl"]);
  assert.equal(fs.existsSync(path.join(dir, "data/findings")), false, "never data/findings");
  const km = SCHEMAS.km.parse(JSON.parse(fs.readFileSync(path.join(out, "km.json"), "utf8")));
  assert.match(km.meta.query, /TEST SAMPLE, NOT THE STUDY/);
  assert.equal(km.meta.params.test_sample, true);
  assert.equal(km.meta.synthetic, undefined);
  SCHEMAS.naive.parse(JSON.parse(fs.readFileSync(path.join(out, "naive.json"), "utf8")));
  assert.equal(fs.readdirSync(out).some((f) => f.includes(".tmp-")), false, "no temporary left");
});

test("rehearsal carries the same not-the-study note as test (NOT_STUDY_LOTES); a study lote does not", async () => {
  await fakeLote(dir, 12, "rehearsal");
  await fakeLote(dir, 12, "1");
  const read = (lote: string) => ({
    km: SCHEMAS.km.parse(JSON.parse(fs.readFileSync(path.join(dir, "data/derived", lote, "km.json"), "utf8"))),
    naive: SCHEMAS.naive.parse(JSON.parse(fs.readFileSync(path.join(dir, "data/derived", lote, "naive.json"), "utf8"))) });
  main(["--lote", "rehearsal"], dir, () => new Date("2026-12-08T12:00:00Z"));
  main(["--lote", "1"], dir, () => new Date("2026-12-08T12:00:00Z"));
  const r = read("rehearsal"), one = read("1");
  assert.deepEqual([...NOT_STUDY_LOTES].sort(), ["rehearsal", "test"]);
  assert.match(r.km.meta.query, /^TEST SAMPLE, NOT THE STUDY: run\/rehearsal/);
  assert.equal(r.km.meta.params.test_sample, true);
  assert.match(r.naive.meta.query, /^TEST SAMPLE, NOT THE STUDY/);
  assert.match(r.naive.confusion_sets[0]!.label, /^Night-kit rehearsal \(not the study\) · curve reserve$/);
  assert.doesNotMatch(one.km.meta.query, /TEST SAMPLE/);
  assert.equal(one.km.meta.params.test_sample, false);
  assert.match(one.naive.confusion_sets[0]!.label, /^Batch 1 · curve reserve$/);
});

test("derive fails (writes nothing) when pump-fun fractions differ > 10 % between captures", async () => {
  const { runDir, rows } = await fakeLote(dir, 12);
  const pf = rows.map((r, i) => {
    const f = i % 2 ? 0.0375 : 0.05;
    return { ...r, launchpad: "pump-fun", cohort: i % 2 ? "2026-12-02" : "2026-12-08", page: i, cluster: `c:${i}`, sampling_fraction: f, weight: 1 / f };
  });
  fs.writeFileSync(path.join(runDir, "run-rows.jsonl"), pf.map((r) => JSON.stringify(r)).join("\n") + "\n");
  assert.throws(() => main(["--lote", "test"], dir), /pump-fun fractions differ by 33\.3 % relative/);
  assert.equal(fs.existsSync(path.join(dir, "data/derived/test")), false, "nothing written");
});

test("outDir: only under data/derived", () => {
  assert.equal(outDir("/r", "test"), path.resolve("/r/data/derived/test"));
  assert.throws(() => outDir("/r", "../findings"), /--lote/);
});

test("tokens: a missing OHLCV leaves the token out (unobserved), never half-counted", async () => {
  const { runDir, rows } = await fakeLote(dir, 12);
  const f = path.join(runDir, "ohlcv.jsonl");
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").split("\n").filter((l) => !l.includes('"key":"oh:D3"')).join("\n"));
  const t = deriveLote(runDir, rows).tokens.find((x) => x.mint === "M3")!;
  assert.equal(t.complete, false);
  assert.deepEqual(t.missing_ohlcv, ["D3"]);
  assert.equal(t.status, "unobserved");
  assert.equal(t.destination, "D3");
  assert.equal(t.reserve.destination_usd, 10);
  assert.equal(t.pm_gap_flag, false);
});

test("km: Greenwood off pump-fun, horizons with < 30 at risk are no data, events/censored up to the horizon", () => {
  const rows = [...Array.from({ length: 10 }, () => tok({ launchpad: "meteora-dbc", status: "dead", T: 0 })),
    ...Array.from({ length: 30 }, () => tok({ launchpad: "meteora-dbc", status: "censored", T: 100, h_star: 100 })),
    tok({ launchpad: "meteora-dbc", status: "not_followed_48h", T: null })];
  const km = SCHEMAS.km.parse(buildKm(rows, meta));
  const lp = km.variants[0]!.launchpads[0]!;
  assert.deepEqual([lp.n_tokens, lp.n_in_km, lp.n_out_of_km, lp.n_dead_T0], [41, 40, 1, 10]);
  const h1 = lp.horizons.find((h) => h.horizon_h === 1)!;
  assert.equal(h1.no_data, false);
  assert.equal(h1.S, 0.75);
  const obs = rows.filter((r) => r.status !== "not_followed_48h").map((r) => ({ T: r.T!, event: (r.status === "dead" ? 1 : 0) as 0 | 1 }));
  const g = survivalAt(kaplanMeier(obs), obs, 1) as { lower: number; upper: number };
  assert.deepEqual([h1.ci_low, h1.ci_high], [g.lower, g.upper]);
  const h168 = lp.horizons.find((h) => h.horizon_h === 168)!;
  assert.equal(h168.no_data, true);
  assert.deepEqual([h168.events, h168.censored, h168.n_at_risk], [10, 30, 0]);
});

test("km: curve points with < 30 still at risk after them are no data; a censored token at T = 0 is not a death at T = 0", () => {
  const rows = [...Array.from({ length: 35 }, (_, i) => tok({ launchpad: "letsbonk-fun", status: "dead", T: i < 5 ? 0 : 3 })),
    tok({ launchpad: "letsbonk-fun", status: "censored", T: 0, h_star: 0 })];
  const lp = SCHEMAS.km.parse(buildKm(rows, meta)).variants[0]!.launchpads[0]!;
  assert.equal(lp.n_dead_T0, 5);
  const p0 = lp.curve.find((p) => p.t_h === 0)!, p3 = lp.curve.find((p) => p.t_h === 3)!;
  assert.equal(p0.no_data, false, "30 still at risk after t = 0");
  assert.deepEqual([p0.events, p0.censored, p0.n_at_risk], [5, 1, 36]);
  assert.deepEqual([p3.no_data, p3.S, p3.ci_low], [true, null, null]);
});

test("km: pump-fun uses the page bootstrap (not Greenwood) and reports its sampling fraction", () => {
  const rows = Array.from({ length: 60 }, (_, i) => tok({ launchpad: "pump-fun", cluster: `p${i % 6}`, weight: 1 / 0.0372,
    status: i % 6 < 2 ? "dead" : "censored", T: i % 6 < 2 ? 0 : 50, h_star: 50 }));
  const lp = SCHEMAS.km.parse(buildKm(rows, meta)).variants[0]!.launchpads[0]!;
  assert.equal(lp.sampled, true);
  assert.ok(Math.abs(lp.sampling_fraction! - 0.0372) < 1e-12);
  const h1 = lp.horizons.find((h) => h.horizon_h === 1)!;
  const obs = rows.map((r) => ({ T: r.T!, event: (r.status === "dead" ? 1 : 0) as 0 | 1 }));
  const g = survivalAt(kaplanMeier(obs), obs, 1) as { lower: number; upper: number };
  assert.ok(h1.ci_high! - h1.ci_low! > 1.5 * (g.upper - g.lower), "whole pages die together: wider than Greenwood");
});

test("km: two pump-fun cohorts with different weights → pooled fraction n / Σ weight, and the KM stays UNWEIGHTED (weight is not a frequency)", () => {
  const fA = 0.0372, fB = 0.0375; // spread 0.8 % < 10 %
  // cohort A (heavier weight) holds every death at T = 0; cohort B is censored at 200
  const rows = [
    ...Array.from({ length: 40 }, (_, i) => tok({ launchpad: "pump-fun", cohort: "2026-12-02", cluster: `2026-12-02:${i % 8}`, weight: 1 / fA,
      status: i < 20 ? "dead" : "censored", T: i < 20 ? 0 : 200, h_star: i < 20 ? -1 : 200 })),
    ...Array.from({ length: 40 }, (_, i) => tok({ launchpad: "pump-fun", cohort: "2026-12-04", cluster: `2026-12-04:${i % 8}`, weight: 1 / fB,
      status: "censored", T: 200, h_star: 200 })),
  ];
  assert.equal(checkSamplingFractions(rows).relative_spread < 0.1, true);
  const lp = SCHEMAS.km.parse(buildKm(rows, meta)).variants[0]!.launchpads[0]!;
  assert.ok(Math.abs(lp.sampling_fraction! - 80 / (40 / fA + 40 / fB)) < 1e-15);
  assert.ok(lp.sampling_fraction! > fA && lp.sampling_fraction! < fB);
  const S1 = lp.horizons.find((h) => h.horizon_h === 1)!.S!;
  const obs = rows.map((r) => ({ T: r.T!, event: (r.status === "dead" ? 1 : 0) as 0 | 1 }));
  const sAt1 = (o: Parameters<typeof kaplanMeier>[0]) => (survivalAt(kaplanMeier(o), obs, 1) as { S: number }).S;
  const unweighted = sAt1(obs), weighted = sAt1(rows.map((r, i) => ({ ...obs[i]!, weight: r.weight })));
  assert.equal(S1, 0.75); // 60 of 80 rows
  assert.equal(S1, unweighted);
  assert.notEqual(unweighted, weighted, "the fixture must tell the two apart");
});

test("naive: one confusion set per group (lote), each with its own download range and n; never pooled; megafilter t0 in params", () => {
  const g1 = Array.from({ length: 4 }, () => tok({ launchpad: "bags-fm", status: "censored", T: 50, active_now: true, t_ohlcv_first: "2026-12-06T18:29:00.000Z", t_ohlcv_last: "2026-12-06T18:35:00.000Z" }));
  const g2 = Array.from({ length: 6 }, () => tok({ launchpad: "bags-fm", status: "dead", T: 3, t_ohlcv_first: "2026-12-10T09:00:00.000Z", t_ohlcv_last: "2026-12-10T11:00:00.000Z" }));
  const n = SCHEMAS.naive.parse(buildNaive([{ lote: "1", label: "Batch 1", tokens: g1 }, { lote: "2", label: "Batch 2", tokens: g2 }],
    { t0: "2026-12-05T19:01:31.521Z", source: "naive-counts.json", windows: [] }, meta));
  assert.deepEqual(n.confusion_sets.map((s) => [s.label.split(" · ")[0], s.download?.from, s.download?.to, s.rows[0]!.n]), [
    ["Batch 1", "2026-12-06T18:29:00.000Z", "2026-12-06T18:35:00.000Z", 4], ["Batch 1", "2026-12-06T18:29:00.000Z", "2026-12-06T18:35:00.000Z", 4],
    ["Batch 2", "2026-12-10T09:00:00.000Z", "2026-12-10T11:00:00.000Z", 6], ["Batch 2", "2026-12-10T09:00:00.000Z", "2026-12-10T11:00:00.000Z", 6]]);
  assert.deepEqual(n.confusion_sets.map((s) => [s.lote, s.reserve]), [["1", "curve"], ["1", "curve+destination"], ["2", "curve"], ["2", "curve+destination"]]);
  assert.equal(n.confusion_sets[0]!.rows[0]!.active_now.reserve_alive_activity_alive, 4);
  assert.equal(n.confusion_sets[2]!.rows[0]!.active_now.reserve_alive_activity_alive, 0);
  assert.equal(n.meta.n, 10);
  assert.equal(n.meta.params.megafilter_by_age_t0, "2026-12-05T19:01:31.521Z");
});

test("km: where Greenwood is undefined (S = 1) the CI is exact binomial on the rows at risk", () => {
  const [lo, hi] = exactEdgeCi(1, 40);
  assert.equal(hi, 1);
  assert.equal(lo, Math.pow(ALPHA / 2, 1 / 40));
  const km = SCHEMAS.km.parse(buildKm(Array.from({ length: 40 }, () => tok({ launchpad: "bags-fm", status: "censored", T: 100, h_star: 100 })), meta));
  const h1 = km.variants[0]!.launchpads[0]!.horizons[0]!;
  assert.deepEqual([h1.S, h1.ci_low, h1.ci_high], [1, lo, 1]);
  assert.ok((km.meta.params.ci_exact_edges as number) > 0);
});

test("naive: rule and active now in the same row, thresholds > $0 / ≥ $100, flagged and not-followed-48-h rows apart", () => {
  const rows = [
    tok({ launchpad: "stonkfun", status: "censored", T: 10, active_now: true, reserve: { curve_usd: 100, destination_usd: null, t_pm_curve: null, t_pm_destination: null } }),
    tok({ launchpad: "stonkfun", status: "dead", T: 1, revivals: 2, active_now: true, reserve: { curve_usd: 99, destination_usd: null, t_pm_curve: null, t_pm_destination: null } }),
    tok({ launchpad: "stonkfun", status: "dead", T: 0, reserve: { curve_usd: 0, destination_usd: 500, t_pm_curve: null, t_pm_destination: null }, destination: "d" }),
    tok({ launchpad: "stonkfun", status: "dead", T: 0, pm_gap_flag: true }),
    tok({ launchpad: "stonkfun", status: "not_followed_48h", T: null }),
    tok({ launchpad: "stonkfun", status: "not_followed_48h", T: null, h_star: 5 }),
  ];
  const n = SCHEMAS.naive.parse(buildNaive([{ lote: "t", label: "t", tokens: rows }], { t0: null, source: "none", windows: [] }, meta));
  const [curve, both] = n.confusion_sets;
  const r0 = curve!.rows.find((r) => r.reserve_threshold_usd === 0)!, r100 = curve!.rows.find((r) => r.reserve_threshold_usd === 100)!;
  assert.equal(r0.n, 3);
  assert.deepEqual(r0.rule, { reserve_alive_activity_alive: 1, reserve_alive_activity_dead: 1, reserve_dead_activity_alive: 0, reserve_dead_activity_dead: 1 });
  assert.deepEqual(r0.active_now, { reserve_alive_activity_alive: 2, reserve_alive_activity_dead: 0, reserve_dead_activity_alive: 0, reserve_dead_activity_dead: 1 });
  assert.deepEqual(r100.rule, { reserve_alive_activity_alive: 1, reserve_alive_activity_dead: 0, reserve_dead_activity_alive: 0, reserve_dead_activity_dead: 2 });
  assert.deepEqual(r0.revivals, { k: 1, n: 3 });
  assert.equal(both!.rows.find((r) => r.reserve_threshold_usd === 0)!.rule.reserve_alive_activity_dead, 2, "curve + destination: the graduated one is alive by reserve");
  assert.deepEqual(curve!.not_followed_48h, [{ launchpad: "stonkfun", n: 2 }]);
  assert.equal((n.meta.params.excluded as Record<string, { pm_gap_over_1h: number }>).t!.pm_gap_over_1h, 1);
});

const haveTest = fs.existsSync(path.join(ROOT, "data/raw/pipeline/run/test/run-rows.jsonl"));
test("real run/test (6-dic): 300 tokens, km.json the web accepts", { skip: !haveTest && "data/raw/pipeline/run/test not present" }, () => {
  const runDir = path.join(ROOT, "data/raw/pipeline/run/test");
  const rows = fs.readFileSync(path.join(runDir, "run-rows.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as PopulationRow);
  const { tokens, series } = deriveLote(runDir, rows);
  assert.equal(tokens.length, 300);
  // the $100 variant is deathOf with X = 100 on the same series, token by token (and it does differ somewhere)
  const byMint = new Map(series.map((s) => [s.mint, s]));
  let differs = 0;
  for (const t of tokens) {
    const s = byMint.get(t.mint)!;
    const d = deathOf(s.volumes, s.lastObservedHour, 100);
    assert.deepEqual([t.sensitivity.status, t.sensitivity.T, t.sensitivity.h_star], [d.status, d.T, d.h_star], t.mint);
    if (t.sensitivity.status !== t.status || t.sensitivity.T !== t.T) differs++;
  }
  assert.ok(differs > 0, "X = 100 changes at least one token");
  assert.equal(tokens.filter((t) => !t.complete).length, 0);
  const km = SCHEMAS.km.parse(buildKm(tokens, meta));
  assert.deepEqual(km.variants[0]!.launchpads.map((l) => l.n_tokens), [50, 50, 50, 50, 50, 50]);
});

test("km: two variants, main X = 10 and sensitivity X = 100, each from its own deathOf", () => {
  const rows = Array.from({ length: 40 }, (_, i) => tok({ launchpad: "stonkfun", status: "censored", T: 100, h_star: 100,
    sensitivity: { status: "dead", T: i < 20 ? 0 : 5, h_star: i < 20 ? -1 : 4, revivals: 0, last_sustained_hour: null, active_now: false } }));
  const km = SCHEMAS.km.parse(buildKm(rows, meta));
  assert.deepEqual(km.variants.map((v) => [v.sustain_usd, v.main]), [[10, true], [100, false], [10, false]]);
  assert.equal(km.variants[0]!.launchpads[0]!.n_dead_T0, 0);
  assert.equal(km.variants[1]!.launchpads[0]!.n_dead_T0, 20);
});

test("labels and notes the web shows are in English: Batch N, the Dec 6 test sample, the night-kit rehearsal", () => {
  assert.equal(naiveLabel("1"), "Batch 1");
  assert.equal(naiveLabel("test"), "Test sample, Dec 6 (50 per launchpad, not the study)");
  assert.equal(naiveLabel("rehearsal"), "Night-kit rehearsal (not the study)");
  for (const l of ["1", "test", "rehearsal"])
    assert.doesNotMatch(`${naiveLabel(l)} ${notStudyNote(l) ?? ""}`, /\b(lote|Lote|reserva|curva|destino|Prueba|Ensayo|dic|no es el estudio)\b/);
});

test("km: main variant censors at download − 48 h; the old rule (censored at h*) is a non-main variant with its note", () => {
  const rows = [...Array.from({ length: 40 }, () => tok({ launchpad: "stonkfun", status: "dead", T: 1, h_star: 0 })),
    // censored at C = 152, last sustained hour 190: the old rule censored it at 190
    ...Array.from({ length: 35 }, () => tok({ launchpad: "stonkfun", status: "censored", T: 152, h_star: 190 })),
    tok({ launchpad: "stonkfun", status: "not_followed_48h", T: null, h_star: 3, lastObservedHour: 30 }), // old rule: censored at 3
    tok({ launchpad: "stonkfun", status: "not_followed_48h", T: null, h_star: -1, lastObservedHour: 30 }), // old rule: no_info
    tok({ launchpad: "stonkfun", status: "unobserved", T: null, h_star: null })];
  const km = SCHEMAS.km.parse(buildKm(rows, meta));
  assert.deepEqual(km.variants.map((v) => [v.sustain_usd, v.main, v.censoring]), [[10, true, "download_minus_48h"], [100, false, "download_minus_48h"], [10, false, "last_sustained_hour"]]);
  const [main, , old] = km.variants;
  assert.equal(old!.note, LAST_SUSTAINED_NOTE);
  assert.equal(main!.note, null);
  const m = main!.launchpads[0]!, o = old!.launchpads[0]!;
  assert.deepEqual([m.n_tokens, m.n_in_km, m.n_out_of_km], [78, 75, 2]);
  assert.deepEqual([o.n_tokens, o.n_in_km, o.n_out_of_km], [78, 76, 1]);
  // S(168 h): main has no data (the 35 censored at 152 leave before 168); old: they are still at risk past 168 (censored at 190)
  assert.equal(m.horizons.find((h) => h.horizon_h === 168)!.no_data, true);
  assert.equal(o.horizons.find((h) => h.horizon_h === 168)!.S, 1 - 40 / 76);
  assert.deepEqual(atLastSustained(rows[0]!), { ...rows[0]!, status: "dead", T: 1 });
  assert.equal(atLastSustained(rows[40]!).T, 190);
  assert.equal(atLastSustained(rows.at(-1)!).status, "unobserved");
});
