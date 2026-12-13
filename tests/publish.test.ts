// publish.ts: lotes are combined through their ROWS, never through their results; nothing is written on any failed check.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { canonical, combine, main, type Context, type LoteInput } from "../scripts/pipeline/publish.js";
import { ruleParams } from "../scripts/pipeline/lib/findings-out.js";
import { MARGIN_H, type TokenRow } from "../scripts/pipeline/lib/tokens.js";
import type { CensusRow } from "../scripts/pipeline/lib/signals-out.js";
import { SCHEMAS } from "../web/lib/schemas.js";

const LPS = ["pump-fun", "meteora-dbc", "bags-fm"] as const;
const RULE = { ...ruleParams, margin_h: MARGIN_H };

interface LoteSpec { name: string; cohort: string; fraction: number; n: number; deadEvery: number; download: [string, string] }
/** Deterministic synthetic lote: every status, pump-fun with pages and weight, census for every token. */
function makeLote(s: LoteSpec): LoteInput & { census: CensusRow[] } {
  const tokens: TokenRow[] = [], census: CensusRow[] = [];
  for (const lp of LPS) for (let i = 0; i < s.n; i++) {
    const mint = `${s.name}-${lp}-${String(i).padStart(3, "0")}`;
    const status: TokenRow["status"] = i % 37 === 5 ? "not_followed_48h" : i % 41 === 7 ? "unobserved" : i % s.deadEvery === 0 ? "dead" : "censored";
    const T = status === "dead" ? (i * 7) % 60 : status === "censored" ? 200 + ((i * 13) % 150) : null;
    const pf = lp === "pump-fun";
    const d = { status, T, h_star: status === "not_followed_48h" ? (i % 2 ? -1 : 3) : T === null ? null : T - 1, revivals: i % 11 === 0 ? 1 : 0, last_sustained_hour: T, active_now: status === "censored" && i % 3 === 0 };
    tokens.push({ mint, launchpad: lp, cohort: s.cohort, cluster: pf ? `${s.cohort}:${i % 10}` : null, weight: pf ? 1 / s.fraction : 1,
      pool_created_at: "2026-12-02T00:00:00Z", curve: `pool-${mint}`, destination: i % 5 === 0 ? `dest-${mint}` : null, completed_at: null,
      extra_pools: [], complete: status !== "unobserved", missing_ohlcv: [], lastObservedHour: 400, ...d,
      reserve: { curve_usd: (i * 37) % 3000, destination_usd: i % 5 === 0 ? 500 : null, t_pm_curve: s.download[0], t_pm_destination: null },
      t_ohlcv_first: s.download[0], t_ohlcv_last: s.download[1], pm_ohlcv_gap_h: 0, pm_gap_flag: false,
      excluded_usd: { curve_after_completion: 0, destination_before_completion: 0, before_h0: 0, after_last_observed: 0 },
      sensitivity: { ...d, status: status === "censored" && i % 4 === 0 ? "dead" : status, T } });
    census.push({ mint, dex: lp, slot: 100 + i, exists: true, parsed_type: "mint", program: i % 2 ? "spl-token-2022" : "spl-token",
      mintAuthority: null, freezeAuthority: null, extensions: i % 3 === 0 ? [{ extension: "transferFeeConfig", olderBps: 100, newerBps: 100 }] : [] });
  }
  const series = tokens.map((t, i) => ({ mint: t.mint, h0: 1764633600, volumes: [(i * 53) % 400, 5, 0] }));
  return { lote: s.name, tokens, series, params: { ...RULE }, derived_at: "2026-12-07T00:00:00.000Z", census };
}

const A = () => makeLote({ name: "a", cohort: "2026-12-02", fraction: 0.0372, n: 90, deadEvery: 2, download: ["2026-12-09T10:00:00.000Z", "2026-12-09T13:00:00.000Z"] });
const B = () => makeLote({ name: "b", cohort: "2026-12-04", fraction: 0.0375, n: 70, deadEvery: 5, download: ["2026-12-11T20:00:00.000Z", "2026-12-11T22:30:00.000Z"] });

function ctxOf(...ls: { census: CensusRow[] }[]): Context {
  return { census: { rows: ls.flatMap((l) => l.census), files: ["data/raw/rpc/census-2026-12-09.jsonl"], decision: { file: "data/raw/rpc/census-2026-12-04.jsonl", rows: [] } }, spikeF: { per_dex: { ALL: { is_honeypot: { unknown: 120 } } } },
    contrastF: { source: "fx", rows: [] }, q2Datum: "fixture", megafilter: { t0: "2026-12-05T19:01:31.521Z", source: "fx", windows: [] },
    pilots: { mints: new Set(), pools: new Set(), listed: 0 }, code: { commit: "abc", dirty: false }, generated_at: "2026-12-07T12:00:00.000Z" };
}
const strip = ({ census: _c, ...l }: LoteInput & { census?: CensusRow[] }): LoteInput => l;
const results = (f: ReturnType<typeof combine>["files"]) => ({ km: f.km.variants, signals: f.signals.signals, mt: f.signals.multiple_testing,
  sets: f.naive.confusion_sets, chain: f.chain.per_launchpad });

// ---- a) duplicates -----------------------------------------------------------------------------------------------
test("a) a lote combined with itself fails on duplicate mints", () => {
  const a = A();
  assert.throws(() => combine([strip(a), { ...strip(a), lote: "a2" }], ctxOf(a)), /duplicate mints: 270/);
});

test("a) a pool in two study tokens (extra of its base token, curve or destination of the other) passes and is published in shared_pools", () => {
  const a = A(), b = B();
  const dest = a.tokens.find((t) => t.destination)!;
  b.tokens[0] = { ...b.tokens[0]!, extra_pools: [a.tokens[3]!.curve, dest.destination!] };
  const { files, report } = combine([strip(a), strip(b)], ctxOf(a, b));
  const expected = [
    { pool: a.tokens[3]!.curve, base_mint: b.tokens[0]!.mint, other_mint: a.tokens[3]!.mint, other_role: "curve" },
    { pool: dest.destination!, base_mint: b.tokens[0]!.mint, other_mint: dest.mint, other_role: "destination" },
  ].sort((x, y) => (x.pool < y.pool ? -1 : 1));
  for (const f of [files.km, files.naive, files.signals]) {
    const sp = f.meta.params.shared_pools as { n: number; pools: unknown[] };
    assert.equal(sp.n, 2);
    assert.deepEqual(sp.pools, expected);
  }
  assert.deepEqual((report.checks as { shared_pools: unknown }).shared_pools, expected);
  // no shared pool: n = 0, empty list
  const plain = combine([strip(A()), strip(B())], ctxOf(A(), B()));
  assert.deepEqual(plain.files.km.meta.params.shared_pools, { ...(plain.files.km.meta.params.shared_pools as object), n: 0, pools: [] });
});

test("a) any other pool in two tokens still fails: two curves/destinations, two extras, or three tokens", () => {
  const a = A(), b = B();
  // the curve of a study token is also the curve of another: neither is shown to be the pool's base (its other leg is unknown)
  const b1 = { ...strip(b), tokens: b.tokens.map((t, i) => (i === 0 ? { ...t, curve: a.tokens[3]!.curve } : t)) };
  assert.throws(() => combine([strip(a), b1], ctxOf(a, b)), /pools in two tokens: 1 .*as curve.*as curve/);
  // extra of two tokens: a pool has one base, so at least one of them is not a leg shown by the data
  const b2 = { ...strip(b), tokens: b.tokens.map((t, i) => (i === 0 || i === 1 ? { ...t, extra_pools: ["pool-x"] } : t)) };
  assert.throws(() => combine([strip(a), b2], ctxOf(a, b)), /pools in two tokens: 1 \(pool-x .*as extra.*as extra/);
  // three tokens on one pool
  const b3 = { ...strip(b), tokens: b.tokens.map((t, i) => (i === 0 ? { ...t, extra_pools: [a.tokens[3]!.curve] } : i === 1 ? { ...t, destination: a.tokens[3]!.curve } : t)) };
  assert.throws(() => combine([strip(a), b3], ctxOf(a, b)), /pools in two tokens: 1/);
});

test("a) one token holding the same pool twice (curve and extra) is not two tokens: passes, nothing shared", () => {
  const a = A(), b = B();
  const b1 = { ...strip(b), tokens: b.tokens.map((t, i) => (i === 0 ? { ...t, extra_pools: [t.curve] } : t)) };
  const { files } = combine([strip(a), b1], ctxOf(a, b));
  assert.equal((files.km.meta.params.shared_pools as { n: number }).n, 0);
});

test("a) a cohort in two lotes fails; the test lote is never combined with another", () => {
  const a = A(), b = B();
  const b2 = { ...strip(b), tokens: b.tokens.map((t) => ({ ...t, cohort: "2026-12-02", cluster: t.cluster && t.cluster.replace("2026-12-04", "2026-12-02") })) };
  assert.throws(() => combine([strip(a), b2], ctxOf(a, b)), /a cohort in two lotes/);
  assert.throws(() => combine([strip(a), { ...strip(b), lote: "test" }], ctxOf(a, b)), /test lote is never combined/);
  assert.throws(() => combine([strip(a), { ...strip(b), lote: "rehearsal" }], ctxOf(a, b)), /rehearsal lote is never combined/);
  assert.throws(() => combine([{ ...strip(a), lote: "rehearsal" }, strip(b)], ctxOf(a, b)), /rehearsal lote is never combined/);
});

// ---- signals by lote (descriptive) ------------------------------------------------------------------------------
test("signals by_lote: each lote alone (as publishing it alone gives) then the union's published tests; not with one lote; order-free", () => {
  const a = A(), b = B();
  const both = combine([strip(a), strip(b)], ctxOf(a, b)).files.signals;
  const alone = { a: combine([strip(a)], ctxOf(a)).files.signals, b: combine([strip(b)], ctxOf(b)).files.signals };
  assert.equal(alone.a.by_lote, undefined);
  const bl = both.by_lote!;
  assert.deepEqual(bl.lotes, ["a", "b", "union"]);
  assert.equal(bl.rows.length, both.signals.length);
  assert.equal(both.multiple_testing.signals_tested, both.signals.length); // by_lote is not counted in m
  assert.match(bl.note, /vol_h0_high uses the median hour-0 volume of each lote's own population/);
  for (const r of bl.rows) {
    const [ea, eb, eu] = r.per;
    for (const [e, f] of [[ea, alone.a], [eb, alone.b], [eu, both]] as const) {
      const s = f.signals.find((x) => x.id === r.id)!;
      assert.deepEqual(e, { lote: e!.lote, status: s.status, p: s.logrank.p, n: s.n, effect: s.effect?.direction ?? null });
    }
  }
  assert.ok(bl.rows.some((r) => new Set(r.per.map((x) => x.p)).size > 1), "the fixture must tell the lotes apart");
  assert.deepEqual(combine([strip(b), strip(a)], ctxOf(a, b)).files.signals.by_lote, bl);
});

test("signals by_lote: the schema refuses a union row that is not the published test, or a missing pair", () => {
  const a = A(), b = B();
  const f = combine([strip(a), strip(b)], ctxOf(a, b)).files.signals;
  const tamper = (fn: (x: typeof f) => void) => { const x = structuredClone(f); fn(x); return SCHEMAS.signals.safeParse(x).success; };
  assert.equal(tamper(() => {}), true);
  assert.equal(tamper((x) => { const u = x.by_lote!.rows[0]!.per.at(-1)!; u.status = u.status === "kept" ? "discarded" : "kept"; }), false);
  assert.equal(tamper((x) => { x.by_lote!.rows[0]!.per.at(-1)!.p = 0.5; }), false);
  assert.equal(tamper((x) => { x.by_lote!.rows.pop(); }), false);
  assert.equal(tamper((x) => { x.by_lote!.rows[0]!.per.pop(); }), false);
});

// ---- b) union = all rows derived together ------------------------------------------------------------------------
test("b) two lotes give exactly what all their rows give derived together, whatever the order; naive keeps one set per lote", () => {
  const a = A(), b = B(), ctx = ctxOf(a, b);
  const ab = combine([strip(a), strip(b)], ctx).files;
  const ba = combine([strip(b), strip(a)], ctx).files;
  const shuffled = [...a.tokens, ...b.tokens].reverse();
  const together = combine([{ lote: "ab", tokens: shuffled, series: [...b.series, ...a.series], params: { ...RULE }, derived_at: "x" }], ctx).files;
  assert.deepEqual(results(ab).km, results(together).km);
  assert.deepEqual(results(ab).signals, results(together).signals);
  assert.deepEqual(results(ab).mt, results(together).mt);
  assert.deepEqual(results(ab).chain, results(together).chain);
  assert.deepEqual(results(ab).km, results(ba).km);
  assert.deepEqual(results(ab).signals, results(ba).signals);
  // naive: one set per lote (× 2 reserve kinds), with its own download; never one set for the union
  assert.deepEqual(ab.naive.confusion_sets.map((s) => [s.label.split(" · ")[0], s.download]), [
    ["Batch a", { from: "2026-12-09T10:00:00.000Z", to: "2026-12-09T13:00:00.000Z" }], ["Batch a", { from: "2026-12-09T10:00:00.000Z", to: "2026-12-09T13:00:00.000Z" }],
    ["Batch b", { from: "2026-12-11T20:00:00.000Z", to: "2026-12-11T22:30:00.000Z" }], ["Batch b", { from: "2026-12-11T20:00:00.000Z", to: "2026-12-11T22:30:00.000Z" }]]);
  assert.equal(ab.naive.meta.params.megafilter_by_age_t0, "2026-12-05T19:01:31.521Z");
  // pooled fraction over both cohorts, the per-cohort ones in meta
  const pf = ab.km.variants[0]!.launchpads.find((l) => l.launchpad === "pump-fun")!;
  assert.ok(Math.abs(pf.sampling_fraction! - 160 / (90 / 0.0372 + 70 / 0.0375)) < 1e-15);
  assert.deepEqual(ab.km.meta.params.pumpfun_fractions, { "2026-12-02": 1 / (1 / 0.0372), "2026-12-04": 1 / (1 / 0.0375) });
  assert.deepEqual(ab.km.meta.params.code, { commit: "abc", dirty: false });
  for (const f of [ab.km, ab.naive, ab.signals]) assert.equal(f.meta.params.max_age_at_capture_h, 168, "the capture age cut, from MAX_AGE_MS");
});

test("b) the fixture can tell pooling rows from averaging per-lote results", () => {
  const a = A(), b = B();
  const S = (f: ReturnType<typeof combine>["files"]) => f.km.variants[0]!.launchpads.find((l) => l.launchpad === "meteora-dbc")!.horizons.find((h) => h.horizon_h === 24)!.S!;
  const sa = S(combine([strip(a)], ctxOf(a)).files), sb = S(combine([strip(b)], ctxOf(b)).files), sab = S(combine([strip(a), strip(b)], ctxOf(a, b)).files);
  assert.ok(Math.abs((sa + sb) / 2 - sab) > 0.005, `mean ${(sa + sb) / 2} vs union ${sab}`);
});

// ---- c) sampling fractions over the union ------------------------------------------------------------------------
test("c) pump-fun fractions: each lote alone passes, the union with a 15 % spread fails; exactly 10 % passes", () => {
  const a = A();
  const far = makeLote({ name: "b", cohort: "2026-12-04", fraction: 0.0372 * 1.15, n: 70, deadEvery: 5, download: ["2026-12-11T20:00:00.000Z", "2026-12-11T22:00:00.000Z"] });
  combine([strip(far)], ctxOf(far));
  assert.throws(() => combine([strip(a), strip(far)], ctxOf(a, far)), /fractions differ by 15\.0 %/);
  const edge = makeLote({ name: "b", cohort: "2026-12-04", fraction: 0.0372 * 1.1, n: 70, deadEvery: 5, download: ["2026-12-11T20:00:00.000Z", "2026-12-11T22:00:00.000Z"] });
  combine([strip(a), strip(edge)], ctxOf(a, edge));
});

// ---- d) pilot ----------------------------------------------------------------------------------------------------
test("d) a pilot token in a lote fails, matched by mint or only by a pool", () => {
  const a = A(), b = B(), ctx = ctxOf(a, b);
  assert.throws(() => combine([strip(a), strip(b)], { ...ctx, pilots: { mints: new Set([b.tokens[4]!.mint]), pools: new Set(), listed: 300 } }), /pilot tokens/);
  assert.throws(() => combine([strip(a), strip(b)], { ...ctx, pilots: { mints: new Set(), pools: new Set([b.tokens[5]!.destination ?? b.tokens[5]!.curve]), listed: 300 } }), /pilot tokens/);
  assert.throws(() => combine([strip(a), strip(b)], { ...ctx, pilots: { mints: new Set(), pools: new Set(["dest-b-bags-fm-010"]), listed: 300 } }), /pilot tokens/);
});

test("d) a token in KM without a census row fails (decision 2)", () => {
  const a = A(), b = B(), ctx = ctxOf(a, b);
  const inKm = b.tokens.find((t) => t.status === "dead")!.mint;
  assert.throws(() => combine([strip(a), strip(b)], { ...ctx, census: { ...ctx.census, rows: ctx.census.rows.filter((c) => c.mint !== inKm) } }), /without a census row \(run the census first\): 1 \(/);
});

// ---- e) dry-run, --write, dirty tree -------------------------------------------------------------------------------
function writeRoot(...ls: (LoteInput & { census: CensusRow[] })[]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "publish-test-"));
  const put = (rel: string, body: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
  const jl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  for (const l of ls) {
    put(`data/derived/${l.lote}/tokens.jsonl`, jl(l.tokens));
    put(`data/derived/${l.lote}/series.jsonl`, jl(l.series));
    put(`data/derived/${l.lote}/km.json`, JSON.stringify({ meta: { generated_at: l.derived_at, params: l.params } }));
  }
  put("data/derived/test/tokens.jsonl", jl(ls[0]!.tokens)); put("data/derived/test/series.jsonl", jl(ls[0]!.series)); // Q2 datum source
  put("data/raw/rpc/census-2026-12-04.jsonl", jl(ls.flatMap((l) => l.census)));
  put("data/raw/rpc/census-union.summary.json", JSON.stringify({ contrast_f: { source: "fx", rows: [] } }));
  put("data/raw/spike/f/summary.json", JSON.stringify({ per_dex: { ALL: { is_honeypot: { unknown: 120 } } } }));
  put("data/raw/pilot/pilot-tokens.json", JSON.stringify({ tokens: [] }));
  return root;
}
const listAll = (d: string): string[] => fs.readdirSync(d, { recursive: true, withFileTypes: false }).map(String).sort();

test("e) dry-run (the default) computes everything and writes nothing; --write writes the 4 files; a dirty tree or the test lote to data/findings is refused", () => {
  const a = A(), b = B(), root = writeRoot(a, b);
  try {
    const clean = { root, code: () => ({ commit: "abc", dirty: false }), log: () => {}, now: () => new Date("2026-12-07T12:00:00Z") };
    const before = listAll(root);
    const r = main(["--lotes", "a,b"], clean);
    assert.equal(r.written, false);
    assert.deepEqual(listAll(root), before, "dry-run wrote something");
    assert.equal(r.report.tokens, 480);
    assert.throws(() => main(["--lotes", "a,b", "--write"], { ...clean, code: () => ({ commit: "abc", dirty: true }) }), /dirty working tree/);
    assert.deepEqual(listAll(root), before);
    assert.throws(() => main(["--lotes", "test", "--write"], clean), /test lote is never written to data\/findings/);
    fs.cpSync(path.join(root, "data/derived/a"), path.join(root, "data/derived/rehearsal"), { recursive: true });
    assert.throws(() => main(["--lotes", "rehearsal", "--write"], clean), /rehearsal lote is never written to data\/findings/);
    const out = path.join(root, "elsewhere");
    const reh = main(["--lotes", "rehearsal", "--write", "--out", out], clean); // alone and outside data/findings: allowed, marked as not the study
    assert.equal(reh.files.km.meta.params.test_sample, true);
    assert.match(reh.files.km.meta.query, /^TEST SAMPLE, NOT THE STUDY/);
    assert.equal(fs.existsSync(path.join(root, "data/findings")), false);
    assert.throws(() => main(["--lotes", "a,b", "--write", "--out", "data/raw/x"], clean), /under data\/raw/);
    main(["--lotes", "a,b", "--write"], clean);
    assert.deepEqual(fs.readdirSync(path.join(root, "data/findings")).sort(), ["chain.json", "km.json", "naive.json", "signals.json"]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// ---- f) rule parameters ------------------------------------------------------------------------------------------
test("f) a lote derived with another rule (margin_h, quiet_h…) fails and names the lote", () => {
  const a = A(), b = B(), ctx = ctxOf(a, b);
  assert.throws(() => combine([strip(a), { ...strip(b), params: { ...RULE, margin_h: 2 } }], ctx), /lote b: derived with another rule \(margin_h 2 ≠ 0\)/);
  assert.throws(() => combine([strip(a), { ...strip(b), params: { ...RULE, quiet_h: 24 } }], ctx), /quiet_h 24 ≠ 48/);
  assert.throws(() => combine([strip(a), { ...strip(b), params: {} }], ctx), /derived with another rule/);
});

test("canonical order: launchpad, cohort, mint", () => {
  const a = A();
  const c = canonical([...a.tokens].reverse());
  assert.deepEqual(c.map((t) => t.mint), [...a.tokens].map((t) => t.mint).sort((x, y) => {
    const tx = a.tokens.find((t) => t.mint === x)!, ty = a.tokens.find((t) => t.mint === y)!;
    return tx.launchpad.localeCompare(ty.launchpad) || (x < y ? -1 : 1);
  }));
});
