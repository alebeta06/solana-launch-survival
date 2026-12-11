// Network-free tests for scripts/pipeline/lib/run-lote.ts and scripts/pipeline/run.ts (simulated CoinGecko, virtual time).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CgClient } from "../scripts/lib/cg.js";
import type { BudgetScope } from "../scripts/lib/budget.js";
import type { PopulationRow } from "../scripts/pipeline/lib/population.js";
import { blocksOf, planLote, runLote, tokeninfoSample, type Stage2 } from "../scripts/pipeline/lib/run-lote.js";
import { main } from "../scripts/pipeline/run.js";
import { VClock } from "./helpers.js";
import { T_FAKE, world } from "./fake-cg.js";

const KEY = "FAKE-lote-key-not-real-3";
let dir: string;
const open: CgClient[] = [];
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "lote-test-")); });
afterEach(() => { while (open.length) open.pop()!.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const scope = (totalCap = 1_000_000): BudgetScope => ({ name: "test", ledgerPath: path.join(dir, "ledger.jsonl"), totalCap, subBudgets: { graduation: 1e6, tokenpools: 1e6, ohlcv: 1e6, tokeninfo: 1e6 } });
function client(clock: VClock, fetchImpl: typeof fetch, totalCap?: number) {
  const c = new CgClient({ apiKey: KEY, scope: scope(totalCap), dataDir: path.join(dir, "raw"), fetchImpl, now: clock.now, sleep: clock.sleep, log: () => {} });
  open.push(c);
  return c;
}
const runDir = () => path.join(dir, "run");
const lines = (f: string) => (fs.existsSync(path.join(runDir(), f)) ? fs.readFileSync(path.join(runDir(), f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const go = (clock: VClock, c: CgClient, rows: PopulationRow[], stage2: Stage2 = "both", ti = new Set<string>(), cancelled?: () => boolean) =>
  clock.drive(runLote(c, { dir: runDir(), rows, stage2, tokeninfo: ti, concurrency: 3, now: clock.now, log: () => {}, cancelled }));
const ok200 = (urls: { url: string; status: number }[]) => urls.filter((u) => u.status === 200).map((u) => u.url);

// ---- tests --------------------------------------------------------------------------------------------------------
test("full run, stage 2 'both': every stage written, quote-side pools never fetched, every URL once, dry run then says 0", async () => {
  const w = world(120);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  const ti = tokeninfoSample(w.rows, 2, 1);
  const r = await go(clock, client(clock, w.fetchImpl), w.rows, "both", ti);
  assert.equal(r.exitCode, 0);
  assert.equal(r.blocksTotal, 3);
  const pm = lines("pm.jsonl");
  assert.equal(pm.filter((l) => l.key.startsWith("pmc:")).length, 3);
  assert.equal(pm.filter((l) => l.key.startsWith("pmd:")).length, 3);
  const pools = lines("pools.jsonl");
  assert.equal(pools.filter((l) => l.key.startsWith("tm:")).length, 3);
  assert.equal(pools.filter((l) => l.key.startsWith("tp:")).length, 120);
  const oh = lines("ohlcv.jsonl");
  const by = (role: string) => oh.filter((l) => l.role === role).length;
  assert.equal(by("curve"), 120);
  assert.equal(by("destination"), 40);
  assert.equal(by("extra"), 24);
  assert.ok(!oh.some((l) => /^oh:Q/.test(l.key)), "a pool where the token is the quote is not an extra pool");
  assert.equal(lines("tokeninfo.jsonl").length, 12);
  const got = ok200(w.urls);
  assert.equal(new Set(got).size, got.length, "no URL asked twice");
  assert.equal(planLote(runDir(), w.rows, "both", ti, 0.2).total, 0);
  for (const l of oh) assert.ok(Date.parse(l.t_request) - Date.parse(l.pm_t_request) <= 3600_000);
});

test("pagination: tokens/{mint}/pools asks page 2 on a full page; OHLCV asks before_timestamp on 1000 candles", async () => {
  const w = world(12);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  await go(clock, client(clock, w.fetchImpl), w.rows, "tp");
  assert.ok(w.urls.some((u) => /^\/tokens\/M7\/pools\?.*page=2/.test(u.url)));
  assert.ok(w.urls.filter((u) => u.url.startsWith("/tokens/")).every((u) => u.url.includes("include_inactive_source=true")));
  assert.equal(lines("pools.jsonl").find((l) => l.key === "tp:M7").pools.length, 23); // C7 + Q7 + 21 more: two pages
  const c11 = lines("ohlcv.jsonl").find((l) => l.key === "oh:C11");
  assert.equal(c11.n_candles, 1003);
  assert.equal(c11.raw_files.length, 2);
  assert.ok(w.urls.some((u) => u.url === `/pools/C11/ohlcv/hour?limit=1000&before_timestamp=${T_FAKE + 3 * 3600}`));
});

test("persistent 500 mid-OHLCV → exit 5 (not 1) → relaunch → done, and no successful call is ever repeated", async () => {
  const w = world(60);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  w.setFail(/^\/pools\/C5\/ohlcv/);
  const r1 = await go(clock, client(clock, w.fetchImpl), w.rows);
  assert.equal(r1.exitCode, 5);
  assert.equal(r1.reason, "server_error");
  open.pop()!.close();
  w.setFail(null);
  const r2 = await go(clock, client(clock, w.fetchImpl), w.rows);
  assert.equal(r2.exitCode, 0);
  const got = ok200(w.urls);
  assert.equal(new Set(got).size, got.length);
  assert.equal(planLote(runDir(), w.rows, "both", new Set(), 0.2).total, 0);
});

test("budget cap → exit 2, only complete lines, relaunch finishes without repeating a successful call", async () => {
  const w = world(60);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  const r1 = await go(clock, client(clock, w.fetchImpl, 40), w.rows);
  assert.equal(r1.exitCode, 2);
  for (const f of ["pm.jsonl", "pools.jsonl", "ohlcv.jsonl"]) {
    const p = path.join(runDir(), f);
    if (fs.existsSync(p)) assert.ok(fs.readFileSync(p, "utf8").endsWith("\n"));
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(runDir(), "stage-progress.json"), "utf8")).status, "budget");
  open.pop()!.close();
  const r2 = await go(clock, client(clock, w.fetchImpl), w.rows);
  assert.equal(r2.exitCode, 0);
  const got = ok200(w.urls);
  assert.equal(new Set(got).size, got.length);
});

test("pools/multi older than 1 h with OHLCV pending is asked again; OHLCV lines point to the fresh one", async () => {
  const w = world(50);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  // pmc 1 + pmd 1 + tm 1 + tp 50 = 53 → the cap stops the block inside OHLCV
  const r1 = await go(clock, client(clock, w.fetchImpl, 60), w.rows);
  assert.equal(r1.exitCode, 2);
  open.pop()!.close();
  clock.advance(2 * 3600_000);
  const r2 = await go(clock, client(clock, w.fetchImpl), w.rows);
  assert.equal(r2.exitCode, 0);
  const pm = lines("pm.jsonl");
  assert.deepEqual(pm.map((l) => l.key.replace(/:[0-9a-f]+#/, ":#")).sort(), ["pmc:#0", "pmc:#1", "pmd:#0", "pmd:#1"]);
  const late = lines("ohlcv.jsonl").filter((l) => Date.parse(l.t_request) >= clock.t - 3600_000);
  assert.ok(late.length > 0);
  for (const l of lines("ohlcv.jsonl")) assert.ok(Date.parse(l.t_request) - Date.parse(l.pm_t_request) <= 3600_000, `${l.key}: gap ${l.t_request} vs ${l.pm_t_request}`);
});

test("interrupt: no new task after the signal, relaunch resumes", async () => {
  const w = world(60);
  const clock = new VClock(Date.parse("2026-12-06T10:00:00Z"));
  let stop = false;
  const c = client(clock, w.fetchImpl);
  const p = go(clock, c, w.rows, "both", new Set(), () => stop);
  setTimeout(() => (stop = true), 0);
  const r1 = await p;
  assert.equal(r1.exitCode, 1);
  open.pop()!.close();
  const r2 = await go(clock, client(clock, w.fetchImpl), w.rows);
  assert.equal(r2.exitCode, 0);
  const got = ok200(w.urls);
  assert.equal(new Set(got).size, got.length);
});

test("dry run: counts from checkpoints only, writes nothing, and main --dry-run never creates the client", async () => {
  const w = world(120);
  const ti = tokeninfoSample(w.rows, 2, 1);
  const p = planLote(runDir(), w.rows, "both", ti, 0);
  assert.equal(p.blocks, blocksOf(w.rows).length);
  assert.equal(p.calls.graduation.known, 3);
  assert.equal(p.calls.tokenpools.known, 3 + 120);
  assert.equal(p.calls.ohlcv.known, 120);
  assert.equal(p.calls.tokeninfo.known, 12);
  assert.equal(fs.existsSync(runDir()), false, "the dry run created nothing");
  // CLI
  const root = path.join(dir, "root");
  const lote = path.join(root, "data/raw/pipeline/run/t");
  fs.mkdirSync(lote, { recursive: true });
  fs.writeFileSync(path.join(lote, "population.jsonl"), w.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const out: string[] = [];
  const code = await main(["--lote", "t", "--dry-run", "--stage2", "both", "--limit", "5"], {
    root, out: (s) => out.push(s), err: () => {}, createClient: () => { throw new Error("dry run must not create the client"); },
  });
  assert.equal(code, 0);
  assert.match(out.join("\n"), /dry run: 30 tokens/);
  assert.deepEqual(fs.readdirSync(lote), ["population.jsonl"]);
});

test("run.ts fixes a lote's selection: same rows → ok, other rows → refused", async () => {
  const { lockSelection } = await import("../scripts/pipeline/run.js");
  const w = world(12);
  assert.equal(lockSelection(runDir(), w.rows), "written");
  assert.equal(lockSelection(runDir(), w.rows), "same");
  assert.throws(() => lockSelection(runDir(), w.rows.slice(1)), /another selection/);
});

test("run.ts (real run) creates the client with reclaimStaleLock on the pipeline scope", async () => {
  const w = world(6);
  const root = path.join(dir, "root");
  const lote = path.join(root, "data/raw/pipeline/run/t");
  fs.mkdirSync(lote, { recursive: true });
  fs.writeFileSync(path.join(lote, "population.jsonl"), w.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  let got: Record<string, unknown> | undefined;
  await assert.rejects(main(["--lote", "t"], { root, out: () => {}, err: () => {}, createClient: (o) => { got = o as Record<string, unknown>; throw new Error("stop here"); } }), /stop here/);
  assert.equal(got?.reclaimStaleLock, true);
  assert.equal((got?.scope as BudgetScope).name, "pipeline");
});

test("run.ts defaults: 4 in flight, stage 2 tp; tm refused", async () => {
  const { parseArgs } = await import("../scripts/pipeline/run.js");
  assert.equal(parseArgs(["--lote", "x"]).concurrency, 4);
  assert.equal(parseArgs(["--lote", "x"]).stage2, "tp");
  assert.equal(parseArgs(["--lote", "x", "--stage2", "both"]).stage2, "both");
  assert.throws(() => parseArgs(["--lote", "x", "--stage2", "tm"]), /tp or both/);
});

test("dry run: o by launchpad (measured file) and inferred tokens split by the launchpad mix", async () => {
  const { inferredRows, loadO } = await import("../scripts/pipeline/run.js");
  const w = world(120);
  const lps = [...new Set(w.rows.map((r) => r.launchpad))];
  // per-launchpad o: only one launchpad has extra pools → the estimate counts only its tokens
  const oOne = Object.fromEntries(lps.map((lp, i) => [lp, i === 0 ? 1 : 0]));
  const nFirst = w.rows.filter((r) => r.launchpad === lps[0]).length;
  const base = planLote(runDir(), w.rows, "tp", new Set(), 0).calls.ohlcv.estimated;
  assert.ok(Math.abs(planLote(runDir(), w.rows, "tp", new Set(), oOne).calls.ohlcv.estimated - base - nFirst) < 1e-9);
  assert.throws(() => planLote(runDir(), w.rows, "tp", new Set(), { [lps[0]!]: 1 }), /no o for launchpad/);
  // inferred rows keep the mix and the total
  const inf = inferredRows(w.rows, 1000);
  assert.equal(inf.length, 1000);
  for (const lp of lps) assert.ok(Math.abs(inf.filter((r) => r.launchpad === lp).length - (1000 * w.rows.filter((r) => r.launchpad === lp).length) / w.rows.length) < 1);
  // CLI reads the measured file
  const root = path.join(dir, "root");
  const lote = path.join(root, "data/raw/pipeline/run/t");
  fs.mkdirSync(lote, { recursive: true });
  fs.writeFileSync(path.join(lote, "population.jsonl"), w.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  fs.mkdirSync(path.join(root, "data/derived/htm"), { recursive: true });
  fs.writeFileSync(path.join(root, "data/derived/htm/o-by-launchpad.json"), JSON.stringify({ generated_at: "x", e2e: { by_launchpad: Object.fromEntries(lps.map((lp) => [lp, { o: oOne[lp], o_high: 2 * oOne[lp]! }])) } }));
  assert.deepEqual(loadO(root)!.o, oOne);
  const out: string[] = [];
  const code = await main(["--lote", "t", "--dry-run", "--inferred-tokens", "60"], { root, out: (s) => out.push(s), err: () => {}, createClient: () => { throw new Error("no client in a dry run"); } });
  assert.equal(code, 0);
  assert.match(out.join("\n"), /dry run: 180 tokens .*60 of them \[inferido\]/);
  assert.match(out.join("\n"), /o measured/);
  assert.match(out.join("\n"), /duration at 420 RPM/);
  assert.deepEqual(fs.readdirSync(lote), ["population.jsonl"]);
  await assert.rejects(main(["--lote", "t", "--inferred-tokens", "60"], { root, out: () => {}, err: () => {}, createClient: () => { throw new Error("x"); } }), /dry-run only/);
});
