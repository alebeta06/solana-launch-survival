// Network-free tests for the H-TM comparison (scripts/pipeline/lib/htm.ts, scripts/pipeline/htm-compare.ts).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CgClient } from "../scripts/lib/cg.js";
import { extraPools, type PoolRec } from "../scripts/pipeline/lib/cg-parse.js";
import { clopperPearson, compareToken, decide, type TokenComparison } from "../scripts/pipeline/lib/htm.js";
import { runLote } from "../scripts/pipeline/lib/run-lote.js";
import { main } from "../scripts/pipeline/htm-compare.js";
import { isGrad, world } from "./fake-cg.js";
import { VClock } from "./helpers.js";

const KEY = "FAKE-htm-key-not-real-4";
let dir: string;
const open: CgClient[] = [];
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "htm-test-")); });
afterEach(() => { while (open.length) open.pop()!.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const P = (address: string, base: string | null): PoolRec => ({ address, dex: "x", base, quote: "SOL", reserve_usd: null, pool_created_at: null, launchpad_details: null });

test("Clopper-Pearson: known values", () => {
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-4, `${a} vs ${b}`);
  const [l0, u0] = clopperPearson(0, 10);
  close(l0, 0); close(u0, 1 - 0.025 ** (1 / 10)); // 0.3085
  const [l1, u1] = clopperPearson(1, 10);
  close(l1, 0.002529); close(u1, 0.445016);
  const [l5, u5] = clopperPearson(5, 10);
  close(l5, 0.187086); close(u5, 0.812914);
  const [, u10] = clopperPearson(10, 10);
  assert.equal(u10, 1);
  assert.throws(() => clopperPearson(3, 2));
});

test("extra pools: never the curve, never the destination, never a pool where the token is the quote; unknown base is flagged", () => {
  const ps = [P("C", "M"), P("D", "M"), P("X", "M"), P("Q", "OTHER"), P("U", null)];
  assert.deepEqual(extraPools("M", ps, "C", "D"), [{ address: "X", base_known: true }, { address: "U", base_known: false }]);
  assert.deepEqual(extraPools("M", ps, "C", "D", (a) => (a === "U" ? "M" : null)), [{ address: "X", base_known: true }, { address: "U", base_known: true }]);
});

const row = (missed: boolean, vol: boolean, same = true): TokenComparison => ({
  mint: "m", launchpad: "x", set: "sample", tm_found: true, tm_top_pools: 2, extras_tp: vol ? ["X"] : [], extras_tm: vol && !missed ? ["X"] : [], same_set: same && !missed,
  only_tp: missed ? ["X"] : [], only_tm: [], base_unknown: [], volume_unknown: [], with_volume: vol ? ["X"] : [], missed_by_tm: missed ? ["X"] : [], missed_by_tp: [],
});

test("decision: ≥ 10 tokens with volume → strict rule (99 % same set and every volume token covered)", () => {
  const ok = [...Array(10)].map(() => row(false, true)).concat([...Array(190)].map(() => row(false, false)));
  const d = decide(ok);
  assert.equal(d.rule, "strict"); assert.equal(d.accepted, true); assert.equal(d.bound, null);
  const oneMiss = [row(true, true), ...ok.slice(1)];
  assert.equal(decide(oneMiss).accepted, false, "one volume token missed → R1");
  const lowMatch = [...ok.slice(0, 197), row(false, false, false), row(false, false, false), row(false, false, false)];
  assert.equal(decide(lowMatch).accepted, false, "3 of 200 differ (98.5 %) → R1");
});

test("decision: < 10 tokens with volume → accepted, bound by rule of three (k = 0) or Clopper-Pearson (k > 0)", () => {
  const rows = [...Array(9)].map(() => row(false, true)).concat([...Array(291)].map(() => row(false, false)));
  const d = decide(rows);
  assert.equal(d.rule, "bound"); assert.equal(d.accepted, true);
  assert.deepEqual(d.bound, { k: 0, n: 300, method: "rule of three", lower: 0, upper: 0.01 });
  const d2 = decide([row(true, true), ...rows.slice(1)]);
  assert.equal(d2.accepted, true);
  assert.equal(d2.bound!.method, "Clopper-Pearson 95 %");
  assert.equal(d2.bound!.k, 1);
  const [l, u] = clopperPearson(1, 300);
  assert.equal(d2.bound!.lower, l); assert.equal(d2.bound!.upper, u);
});

test("compareToken: tokens/multi truncated to one pool loses the extra pool with volume", () => {
  const tp = [P("C", "M"), P("D", "M"), P("X", "M"), P("Q", "OTHER")];
  const full = compareToken({ mint: "M", launchpad: "x", set: "sample", curve: "C", destination: "D", tm: { mint: "M", top_pool_ids: ["D", "X", "C"], pools: [P("D", "M"), P("C", "M")], launchpad_details: null }, tp, volume: () => 5 });
  assert.equal(full.same_set, true, "X is in top_pool_ids but not in included: base resolved from tokens/{mint}/pools");
  assert.deepEqual(full.base_unknown, []);
  assert.deepEqual(full.missed_by_tm, []);
  const cut = compareToken({ mint: "M", launchpad: "x", set: "sample", curve: "C", destination: "D", tm: { mint: "M", top_pool_ids: ["D"], pools: [P("D", "M")], launchpad_details: null }, tp, volume: () => 5 });
  assert.equal(cut.same_set, false);
  assert.deepEqual(cut.missed_by_tm, ["X"]);
  assert.equal(cut.tm_top_pools, 1);
  const unknownVol = compareToken({ mint: "M", launchpad: "x", set: "sample", curve: "C", destination: "D", tm: null, tp, volume: () => null });
  assert.deepEqual(unknownVol.missed_by_tm, ["X"], "unknown volume counts as volume; token absent from tokens/multi misses everything");
  assert.equal(unknownVol.tm_found, false);
});

// ---- end to end with the simulated CoinGecko ----------------------------------------------------------------------
async function setup(opts: { tmTruncated?: boolean; ghost?: number }) {
  const w = world(80, opts);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  const root = path.join(dir, "root");
  const scope = { name: "test", ledgerPath: path.join(dir, "ledger.jsonl"), totalCap: 1e6, subBudgets: { graduation: 1e6, tokenpools: 1e6, ohlcv: 1e6, tokeninfo: 1e6 } };
  const mk = () => { const c = new CgClient({ apiKey: KEY, scope, dataDir: path.join(dir, "raw"), fetchImpl: w.fetchImpl, now: clock.now, sleep: clock.sleep, log: () => {} }); open.push(c); return c; };
  // e2e lote: tokens 0..59, both endpoints
  const lote = path.join(root, "data/raw/pipeline/run/test");
  fs.mkdirSync(lote, { recursive: true });
  const e2eRows = w.rows.slice(0, 60);
  fs.writeFileSync(path.join(lote, "run-rows.jsonl"), e2eRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  assert.equal((await clock.drive(runLote(mk(), { dir: lote, rows: e2eRows, stage2: "both", tokeninfo: new Set(), now: clock.now, log: () => {} }))).exitCode, 0);
  open.pop()!.close(); // one client (one lock) at a time, as in real use
  // sample: tokens 60..79
  const htm = path.join(root, "data/raw/pipeline/run/htm");
  fs.mkdirSync(htm, { recursive: true });
  const tokens = w.rows.slice(60).map((r, k) => ({ mint: r.mint, launchpad: r.launchpad, group: "C", reason: "t", graduated: isGrad(60 + k), curve: r.pool_address, destination: isGrad(60 + k) ? `D${60 + k}` : null, source: "t" }));
  const dup = { ...tokens[0]!, mint: "M0", curve: "C0", destination: "D0" }; // also an e2e token: must be counted once
  fs.writeFileSync(path.join(htm, "htm-sample.json"), JSON.stringify({ tokens: [...tokens, dup] }));
  const callsBefore = w.urls.length;
  const run = async (argv: string[]) => {
    const out: string[] = [];
    const code = await clock.drive(main(argv, { root, now: clock.now, out: (s) => out.push(s), err: () => {}, createClient: () => mk() }));
    return { code, out: out.join("\n"), report: fs.existsSync(path.join(root, "data/derived/htm/htm-report.json")) ? JSON.parse(fs.readFileSync(path.join(root, "data/derived/htm/htm-report.json"), "utf8")) : null };
  };
  return { w, run, root, htm, newUrls: () => w.urls.slice(callsBefore).map((u) => u.url) };
}

test("htm-compare, full top_pools: 80 tokens, ≥ 10 with volume → strict rule, accepted; e2e tokens cost no call", async () => {
  const s = await setup({});
  const r = await s.run(["--e2e", "test"]);
  assert.equal(r.code, 0);
  assert.equal(r.report.n.compared, 80);
  assert.equal(r.report.n.e2e, 60);
  assert.equal(r.report.n.with_volume_outside, 14); // e2e: X0..X55 (12, hour volume) + sample: X60, X70 (day volume > 0)
  assert.equal(r.report.decision.rule, "strict");
  assert.equal(r.report.decision.accepted, true);
  assert.deepEqual(r.report.o_e2e, { extra_pools_tp: 12, tokens: 60, o: 0.2 }); // X0, X5 … X55
  const urls = s.newUrls();
  assert.equal(urls.filter((u) => u.startsWith("/tokens/multi/")).length, 1);
  assert.equal(urls.filter((u) => /^\/tokens\/M\d+\/pools/.test(u)).length, 20);
  assert.deepEqual(urls.filter((u) => u.includes("/ohlcv/day")).map((u) => u.split("/")[2]).sort(), ["X60", "X65", "X70", "X75"]);
  assert.ok(!urls.some((u) => /\/tokens\/M([0-9]|[1-5][0-9])\//.test(u)), "no call for an e2e token");
  assert.ok(fs.readFileSync(path.join(s.root, "data/derived/htm/htm-report.md"), "utf8").includes("se acepta H-TM"));
  const again = await s.run(["--e2e", "test"]);
  assert.equal(again.code, 0);
  assert.equal(s.newUrls().length, urls.length, "relaunch: everything comes from the checkpoint");
});

test("htm-compare, top_pools truncated to 1 pool: every extra pool lost → strict rule rejects (R1), discrepancies listed", async () => {
  const s = await setup({ tmTruncated: true });
  const r = await s.run(["--e2e", "test"]);
  assert.equal(r.code, 0);
  assert.equal(r.report.decision.accepted, false);
  assert.equal(r.report.n.missed_by_tm, 14);
  assert.equal(r.report.n.tm_single_top_pool, 80);
  const lost = r.report.discrepancies.filter((d: TokenComparison) => d.missed_by_tm.length).map((d: TokenComparison) => d.mint).sort();
  assert.deepEqual(lost, ["M0", "M10", "M15", "M20", "M25", "M30", "M35", "M40", "M45", "M5", "M50", "M55", "M60", "M70"]);
  assert.match(fs.readFileSync(path.join(s.root, "data/derived/htm/htm-report.md"), "utf8"), /NO se acepta H-TM → R1[\s\S]*top_pools = 1/);
});

test("htm-compare, truncated, sample only (< 10 with volume) → accepted with the Clopper-Pearson bound counting the misses", async () => {
  const s = await setup({ tmTruncated: true });
  const r = await s.run(["--e2e", "none"]);
  assert.equal(r.report.n.compared, 21, "without e2e, M0 is a sample token");
  assert.equal(r.report.decision.rule, "bound");
  assert.equal(r.report.decision.accepted, true);
  assert.deepEqual([r.report.decision.bound.k, r.report.decision.bound.n, r.report.decision.bound.method], [3, 21, "Clopper-Pearson 95 %"]);
});

test("htm-compare --dry-run: counts, creates no client, makes no call", async () => {
  const s = await setup({});
  const before = s.w.urls.length;
  const out: string[] = [];
  const code = await main(["--e2e", "test", "--dry-run"], { root: s.root, out: (x) => out.push(x), err: () => {}, createClient: () => { throw new Error("no client in a dry run"); } });
  assert.equal(code, 0);
  assert.equal(s.w.urls.length, before);
  assert.match(out.join("\n"), /20 sample tokens \+ 60 end-to-end tokens/);
  assert.match(out.join("\n"), /tokens\/multi\?include=top_pools \(batches of 50\) \| 1 \|/);
  assert.match(out.join("\n"), /tokens\/\{mint\}\/pools .* \| 20 \|/);
  assert.equal(fs.existsSync(path.join(s.htm, "htm.jsonl")), false);
});

test("htm-compare: a pool of unknown base is flagged, not sent to OHLCV; e2e tokens with stage 2 unfinished are left out", async () => {
  const s = await setup({ ghost: 65 });
  const pools = path.join(s.root, "data/raw/pipeline/run/test/pools.jsonl");
  const kept = fs.readFileSync(pools, "utf8").split("\n").filter((l) => l && !/"key":"tp:M5\d"/.test(l));
  fs.writeFileSync(pools, kept.join("\n") + "\n"); // block 2 (M50..M59) without tokens/{mint}/pools
  const r = await s.run(["--e2e", "test"]);
  assert.equal(r.code, 0);
  assert.equal(r.report.n.e2e, 50);
  assert.equal(r.report.n.compared, 70);
  assert.equal(r.report.n.base_unknown, 1);
  assert.deepEqual(r.report.discrepancies.find((d: TokenComparison) => d.mint === "M65").base_unknown, ["Z65"]);
  assert.ok(!s.newUrls().some((u) => u.includes("Z65")), "no OHLCV for a pool whose base is unknown");
});
