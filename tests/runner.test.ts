// Network-free tests for scripts/pipeline/lib/{checkpoint,runner}.ts. fetch is simulated and time is virtual.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CgClient, LockError, RPM, type ClientOptions } from "../scripts/lib/cg.js";
import type { BudgetScope } from "../scripts/lib/budget.js";
import { Checkpoint, CheckpointCorruptError } from "../scripts/pipeline/lib/checkpoint.js";
import { EXIT, runStage, type Task } from "../scripts/pipeline/lib/runner.js";
import { VClock } from "./helpers.js";

const FAKE_KEY = "FAKE-runner-key-not-real-7";
let dir: string;
const open: CgClient[] = [];
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "runner-test-")); });
afterEach(() => { while (open.length) open.pop()!.close(); fs.rmSync(dir, { recursive: true, force: true }); });

type Reply = number | ((url: string) => number);
/** Fake fetch: records send times and the max number of calls in flight; answers with `reply` after `latencyMs`. */
function fakeFetch(clock: VClock, reply: Reply = 200, latencyMs = 0) {
  const sends: number[] = [];
  let inFlight = 0;
  const stats = { sends, maxInFlight: 0, urls: [] as string[] };
  const impl = (async (url: string) => {
    sends.push(clock.now());
    stats.urls.push(url);
    inFlight++;
    stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
    if (latencyMs) await clock.sleep(latencyMs);
    inFlight--;
    const status = typeof reply === "function" ? reply(url) : reply;
    if (status === 0) throw new TypeError("fetch failed"); // 0 = network error
    const body = JSON.stringify({ url: url.replace(/^.*\/api\/v3/, ""), ok: status === 200 });
    return { status, text: async () => body, headers: { get: () => null } } as unknown as Response;
  }) as typeof fetch;
  return { impl, stats };
}

const scope = (totalCap = 1_000_000): BudgetScope => ({
  name: "test",
  ledgerPath: path.join(dir, "ledger.jsonl"),
  totalCap,
  subBudgets: { ohlcv: 1_000_000 },
});

function client(clock: VClock, fetchImpl: typeof fetch, totalCap?: number, extra: Partial<ClientOptions> = {}) {
  const c = new CgClient({ apiKey: FAKE_KEY, scope: scope(totalCap), dataDir: dir, fetchImpl, now: clock.now, sleep: clock.sleep, log: () => {}, ...extra });
  open.push(c);
  return c;
}

const ledgerLines = () =>
  fs.existsSync(path.join(dir, "ledger.jsonl")) ? fs.readFileSync(path.join(dir, "ledger.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [];
const cpFile = () => path.join(dir, "run", "ohlcv.jsonl");
const progressFile = () => path.join(dir, "run", "progress.json");
const cpLines = () => (fs.existsSync(cpFile()) ? fs.readFileSync(cpFile(), "utf8") : "").split("\n").filter(Boolean).map((l) => JSON.parse(l));

function tasks(c: CgClient, n: number, hooks: { before?: (key: string) => void; invoked?: string[] } = {}): Task[] {
  return Array.from({ length: n }, (_, i) => {
    const key = `pool${String(i).padStart(3, "0")}`;
    return {
      key,
      run: async () => {
        hooks.invoked?.push(key);
        hooks.before?.(key);
        const r = await c.getWithEvidence<{ url: string }>(`/onchain/networks/solana/pools/${key}/ohlcv/hour`, { limit: 1000 }, "ohlcv");
        return { url: r.data.url, raw_file: r.rawFile };
      },
    };
  });
}

const run = (clock: VClock, c: CgClient, ts: Task[], concurrency = 3) =>
  clock.drive(runStage({ stage: "ohlcv", tasks: ts, checkpoint: new Checkpoint(cpFile(), () => {}), progressFile: progressFile(), concurrency, usage: () => c.usage(), now: clock.now, log: () => {} }));

// ---- checkpoint -------------------------------------------------------------------------------------------------
test("checkpoint: truncated last line is discarded with a warning and cut from the file; next append is clean", () => {
  const f = path.join(dir, "cp.jsonl");
  fs.writeFileSync(f, '{"key":"a","status":"ok"}\n{"key":"b","status":"ok"}\n{"key":"c","sta');
  const warnings: string[] = [];
  const cp = new Checkpoint(f, (m) => warnings.push(m));
  assert.deepEqual([...cp.load().keys()], ["a", "b"]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /truncated last line/);
  cp.append({ key: "c", status: "ok" });
  assert.deepEqual(fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l).key), ["a", "b", "c"]);
});

test("checkpoint: a complete JSON last line without its newline is also treated as truncated", () => {
  const f = path.join(dir, "cp.jsonl");
  fs.writeFileSync(f, '{"key":"a","status":"ok"}\n{"key":"b","status":"ok"}');
  const cp = new Checkpoint(f, () => {});
  assert.deepEqual([...cp.load().keys()], ["a"]);
  assert.equal(fs.readFileSync(f, "utf8"), '{"key":"a","status":"ok"}\n');
});

test("checkpoint: a bad line that is not the last one is corruption (throws, file untouched)", () => {
  const f = path.join(dir, "cp.jsonl");
  const text = '{"key":"a","status":"ok"}\n{"key":\n{"key":"c","status":"ok"}\n';
  fs.writeFileSync(f, text);
  assert.throws(() => new Checkpoint(f, () => {}).load(), CheckpointCorruptError);
  assert.equal(fs.readFileSync(f, "utf8"), text);
});

// ---- runner -----------------------------------------------------------------------------------------------------
test("crash at task k → exit 1 → relaunch → same final result, every call made exactly once", async () => {
  const N = 20, K_CRASH = "pool007";
  // reference: one uninterrupted run in its own folder
  const refClock = new VClock();
  const ref = fakeFetch(refClock);
  const refRes = await run(refClock, client(refClock, ref.impl), tasks(open[0]!, N));
  assert.equal(refRes.exitCode, EXIT.done);
  const refUrls = cpLines().map((l) => l.url).sort();
  open.pop()!.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);

  const clock = new VClock();
  const f = fakeFetch(clock, 200, 300);
  let crashed = false;
  const c1 = client(clock, f.impl);
  const r1 = await run(clock, c1, tasks(c1, N, { before: (k) => { if (k === K_CRASH && !crashed) { crashed = true; throw new Error("simulated crash"); } } }));
  assert.equal(r1.exitCode, EXIT.error);
  assert.ok(r1.ok < N);
  // in-flight calls finished and wrote their lines: every call so far has a checkpoint line
  assert.equal(ledgerLines().length, cpLines().length);
  open.pop()!.close();

  const c2 = client(clock, f.impl);
  const r2 = await run(clock, c2, tasks(c2, N));
  assert.equal(r2.exitCode, EXIT.done);
  assert.equal(r2.skipped, r1.ok);
  assert.equal(f.stats.urls.length, N, "each pool fetched exactly once across both runs");
  assert.equal(new Set(f.stats.urls).size, N);
  assert.equal(ledgerLines().length, N);
  assert.deepEqual(cpLines().map((l) => l.url).sort(), refUrls);
});

test("budget cap → exit 2, no new task starts, in-flight lines written, no half lines; relaunch finishes", async () => {
  const clock = new VClock();
  const f = fakeFetch(clock, 200, 500);
  const invoked: string[] = [];
  const c1 = client(clock, f.impl, 10);
  const r1 = await run(clock, c1, tasks(c1, 25, { invoked }));
  assert.equal(r1.exitCode, EXIT.budget);
  assert.equal(ledgerLines().length, 10);
  assert.equal(cpLines().length, 10, "every call that was made has its line");
  assert.ok(fs.readFileSync(cpFile(), "utf8").endsWith("\n"));
  assert.ok(invoked.length <= 10 + 3, `no new tasks after the stop (invoked ${invoked.length})`);
  const prog = JSON.parse(fs.readFileSync(progressFile(), "utf8"));
  assert.equal(prog.status, "budget");
  assert.equal(prog.done, 10);
  assert.deepEqual(fs.readdirSync(path.dirname(progressFile())).filter((x) => x.includes(".tmp-")), []);
  open.pop()!.close();

  const c2 = client(clock, f.impl, 100);
  const r2 = await run(clock, c2, tasks(c2, 25));
  assert.equal(r2.exitCode, EXIT.done);
  assert.equal(f.stats.urls.length, 25);
  assert.equal(cpLines().length, 25);
});

test(`4 in flight, global limiter: never more than ${RPM} sends in any 60 s window (virtual clock)`, async () => {
  const clock = new VClock();
  // latency 500 ms: > 3 send intervals (3 × 134), so 4 calls overlap; < 4 intervals, so the limiter (not latency) sets the pace
  const f = fakeFetch(clock, 200, 500);
  const c = client(clock, f.impl); // the client's default limiter (RPM)
  const r = await run(clock, c, tasks(c, 1350), 4);
  assert.equal(r.exitCode, EXIT.done);
  assert.equal(RPM, 450);
  assert.equal(f.stats.maxInFlight, 4, "the workers really run in parallel");
  const s = f.stats.sends;
  let worst = 0;
  for (let i = 0, j = 0; i < s.length; i++) {
    while (j < s.length && s[j]! < s[i]! + 60_000) j++;
    worst = Math.max(worst, j - i);
  }
  assert.ok(worst <= RPM, `worst 60 s window: ${worst} sends`);
  assert.ok(worst >= RPM - 10, `and close to the limit (${worst}): the parallelism is used`);
});

test("consecutive 429 → exit 3 (rate_limit), nothing written as done", async () => {
  const clock = new VClock();
  const f = fakeFetch(clock, 429);
  const c = client(clock, f.impl);
  const r = await run(clock, c, tasks(c, 5));
  assert.equal(r.exitCode, EXIT.rateLimit);
  assert.equal(cpLines().length, 0);
  assert.equal(JSON.parse(fs.readFileSync(progressFile(), "utf8")).status, "rate_limit");
});

test("a 500 that recovers on the 4th attempt does not stop the stage: exit 0, every task ok, the 4 attempts in the ledger", async () => {
  const clock = new VClock();
  let n002 = 0;
  const f = fakeFetch(clock, (u) => (u.includes("pool002") && ++n002 <= 3 ? 500 : 200));
  const c = client(clock, f.impl, undefined, { random: () => 0.5 });
  const r = await run(clock, c, tasks(c, 5));
  assert.equal(r.exitCode, EXIT.done);
  assert.equal(r.ok, 5);
  assert.ok(cpLines().every((l) => l.status === "ok"));
  assert.equal(ledgerLines().filter((l) => l.includes("pool002")).length, 4);
});

test("a network error (status 0) that recovers on the 4th attempt does not stop the stage: exit 0, every task ok", async () => {
  const clock = new VClock();
  let n = 0;
  const f = fakeFetch(clock, (u) => (u.includes("pool002") && ++n <= 3 ? 0 : 200));
  const c = client(clock, f.impl, undefined, { random: () => 0.5 });
  const r = await run(clock, c, tasks(c, 5));
  assert.equal(r.exitCode, EXIT.done);
  assert.equal(r.ok, 5);
  assert.equal(ledgerLines().filter((l) => l.includes("pool002")).length, 4);
});

test("a persistent network error (status 0) → exit 5 (server_error), not 1", async () => {
  const clock = new VClock();
  const f = fakeFetch(clock, (u) => (u.includes("pool001") ? 0 : 200));
  const c = client(clock, f.impl, undefined, { random: () => 0.5 });
  const r = await run(clock, c, tasks(c, 3));
  assert.equal(r.exitCode, 5);
  assert.equal(r.reason, "server_error");
  assert.match(r.stopMessage!, /^ServerErrorStopError: GET .*pool001.*network error \(status 0\); 5 attempts failed/);
  assert.ok(!cpLines().some((l) => l.key === "pool001"));
});

test("a persistent 500 → exit 5 (server_error), not 1; the other tasks' lines are written, the failing one is not", async () => {
  const clock = new VClock();
  const f = fakeFetch(clock, (u) => (u.includes("pool001") ? 500 : 200));
  const c = client(clock, f.impl, undefined, { random: () => 0.5 });
  const r = await run(clock, c, tasks(c, 3));
  assert.equal(r.exitCode, EXIT.serverError);
  assert.equal(r.exitCode, 5);
  assert.equal(r.reason, "server_error");
  assert.match(r.stopMessage!, /^ServerErrorStopError: GET .*pool001.*HTTP 500; 5 attempts failed/);
  assert.ok(!cpLines().some((l) => l.key === "pool001"), "the failing task is retried on relaunch");
  assert.equal(JSON.parse(fs.readFileSync(progressFile(), "utf8")).status, "server_error");
});

test("non-retryable 404 is a terminal 'error' line, not a stop; skipped on relaunch", async () => {
  const clock = new VClock();
  const f = fakeFetch(clock, (u) => (u.includes("pool002") ? 404 : 200));
  const c1 = client(clock, f.impl);
  const r1 = await run(clock, c1, tasks(c1, 5));
  assert.equal(r1.exitCode, EXIT.done);
  assert.equal(r1.errors, 1);
  const e = cpLines().find((l) => l.key === "pool002");
  assert.equal(e.status, "error");
  assert.equal(e.http_status, 404);
  open.pop()!.close();
  const c2 = client(clock, f.impl);
  const r2 = await run(clock, c2, tasks(c2, 5));
  assert.equal(r2.skipped, 5);
  assert.equal(f.stats.urls.length, 5);
});

test("lock: a second run on the same scope cannot start while the first is open", async () => {
  const clock = new VClock();
  const f = fakeFetch(clock);
  const c1 = client(clock, f.impl);
  assert.throws(() => client(clock, f.impl), LockError);
  open.pop()!.close();
  open.length = 0;
  c1.close();
  const c2 = client(clock, f.impl);
  assert.equal((await run(clock, c2, tasks(c2, 2))).exitCode, EXIT.done);
});
