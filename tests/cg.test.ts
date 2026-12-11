// Network-free tests for scripts/lib/cg.ts (fetch is simulated).
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  CgClient,
  BudgetExceededError,
  AuthError,
  RateLimitStopError,
  LockError,
  HttpError,
  ServerErrorStopError,
  SERVER_ERROR_WAITS_MS,
  TOTAL_CAP,
  RPM,
  SUB_BUDGETS,
  SPIKE_SCOPE,
  PIPELINE_SCOPE,
  type BudgetScope,
  type ClientOptions,
  type LedgerEntry,
} from "../scripts/lib/cg.js";
import { VClock } from "./helpers.js";

const FAKE_KEY = "FAKE-test-key-not-real-42";

let dir: string;
let logs: string[];
let calls: { url: string; headers: Record<string, string> }[];
const open: CgClient[] = [];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cg-test-"));
  logs = [];
  calls = [];
});
afterEach(() => {
  while (open.length) open.pop()!.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Fake fetch that answers with the given statuses in order (body echoes the key to test redaction). */
function fakeFetch(statuses: number[], body = '{"ok":true}'): typeof fetch {
  let i = 0;
  return (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: { ...(init?.headers as Record<string, string>) } });
    const status = statuses[Math.min(i++, statuses.length - 1)]!;
    const text = status === 200 ? body : `{"error":"bad key ${FAKE_KEY}"}`;
    return new Response(text, { status });
  }) as typeof fetch;
}

function client(fetchImpl: typeof fetch, extra: Partial<ClientOptions> = {}): CgClient {
  const c = new CgClient({
    apiKey: FAKE_KEY,
    dataDir: dir,
    fetchImpl,
    sleep: async () => {},
    log: (l) => logs.push(l),
    ...extra,
  });
  open.push(c);
  return c;
}

function seedLedger(n: number, question: string): void {
  const line = JSON.stringify({ ts: "x", method: "GET", path: "/seed", status: 200, bytes: 1, question });
  fs.appendFileSync(path.join(dir, "ledger.jsonl"), (line + "\n").repeat(n));
}

function ledger(): LedgerEntry[] {
  const p = path.join(dir, "ledger.jsonl");
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("global cap of 3000 aborts before sending", async () => {
  seedLedger(TOTAL_CAP, "b");
  const c = client(fakeFetch([200]));
  await assert.rejects(c.get("/key", {}, "meta"), BudgetExceededError);
  assert.equal(calls.length, 0);
  assert.equal(ledger().length, TOTAL_CAP);
});

test("cap counts calls from all questions", async () => {
  seedLedger(TOTAL_CAP - 1, "g"); // g's own sub-budget is irrelevant to the global sum
  const c = client(fakeFetch([200]));
  await c.get("/key", {}, "meta");
  await assert.rejects(c.get("/key", {}, "meta"), BudgetExceededError);
  assert.equal(calls.length, 1);
});

test("sub-budget per question aborts", async () => {
  seedLedger(SUB_BUDGETS.meta, "meta");
  const c = client(fakeFetch([200]));
  await assert.rejects(c.get("/key", {}, "meta"), BudgetExceededError);
  assert.equal(calls.length, 0);
  await c.get("/ping", {}, "a"); // other questions still allowed
  assert.equal(calls.length, 1);
});

test("retries are recorded and counted as calls", async () => {
  const c = client(fakeFetch([500, 502, 200]));
  await c.get("/key", {}, "meta");
  assert.equal(calls.length, 3);
  assert.deepEqual(ledger().map((e) => e.status), [500, 502, 200]);
  assert.equal(c.usage().byQuestion.meta, 3);
});

test("retries consume the sub-budget and stop mid-request", async () => {
  seedLedger(SUB_BUDGETS.meta - 2, "meta");
  const c = client(fakeFetch([500, 500, 500, 200]));
  await assert.rejects(c.get("/key", {}, "meta"), BudgetExceededError);
  assert.equal(calls.length, 2);
});

test("429 keeps the short schedule (1 s · 2 s · 4 s), not the patient one", async () => {
  const waits: number[] = [];
  const c = client(fakeFetch([429, 429, 429, 200]), { sleep: async (ms) => { waits.push(ms); } });
  await c.get("/key", {}, "meta");
  assert.deepEqual(waits.filter((w) => w >= 1000), [1000, 2000, 4000]);
});

// ---- network errors (status 0) and 408: same patient schedule as 5xx (simulated clock) ------------------------------
/** Fetch on a virtual clock that, per attempt, throws a network error ("net"), or answers the given status. */
function clockedSeq(seq: ("net" | number)[]) {
  const clock = new VClock(0);
  const sends: number[] = [];
  let i = 0;
  const fetchImpl = (async () => {
    sends.push(clock.now());
    const s = seq[Math.min(i++, seq.length - 1)]!;
    if (s === "net") throw new TypeError("fetch failed");
    return new Response(s === 200 ? '{"ok":true}' : "x", { status: s });
  }) as unknown as typeof fetch;
  const c = client(fetchImpl, { now: clock.now, sleep: clock.sleep, random: () => 0.5 });
  return { c, clock, sends, gaps: () => sends.slice(1).map((t, k) => t - sends[k]!) };
}

test("network error (status 0) that recovers on the 4th attempt: waits 2 s, 15 s, 60 s; status 0 in the ledger", async () => {
  const x = clockedSeq(["net", "net", "net", 200]);
  assert.deepEqual(await x.clock.drive(x.c.get("/key", {}, "meta")), { ok: true });
  assert.deepEqual(x.gaps(), [2_000, 15_000, 60_000]);
  assert.deepEqual(ledger().map((e) => e.status), [0, 0, 0, 200]);
});

test("persistent network error → ServerErrorStopError after 5 attempts (~197 s), with a clear message", async () => {
  const x = clockedSeq(["net"]);
  const err = await x.clock.drive(x.c.get("/key", {}, "meta")).then(() => null, (e) => e);
  assert.ok(err instanceof ServerErrorStopError, String(err));
  assert.equal(err.status, 0);
  assert.match(err.message, /^GET \/key: network error \(status 0\); 5 attempts failed \(5xx, 408 or network error\)/);
  assert.deepEqual(x.gaps(), [2_000, 15_000, 60_000, 120_000]);
});

test("408 is retried on the patient schedule (not a terminal HttpError); mixed 0/408/5xx share one counter of 5", async () => {
  const ok = clockedSeq([408, 408, 200]);
  await ok.clock.drive(ok.c.get("/key", {}, "meta"));
  assert.deepEqual(ok.gaps(), [2_000, 15_000]);
  ok.c.close();
  fs.rmSync(path.join(dir, "ledger.jsonl"));
  const mixed = clockedSeq(["net", 408, 502, "net", 408, 200]);
  const err = await mixed.clock.drive(mixed.c.get("/key", {}, "meta")).then(() => null, (e) => e);
  assert.ok(err instanceof ServerErrorStopError, String(err));
  assert.equal(mixed.sends.length, 5);
});

// ---- 5xx: patient retries (simulated clock) ------------------------------------------------------------------------
/** Client on a virtual clock; random() = 0.5 → each 5xx wait is exactly its nominal value. */
function clocked(statuses: number[], random = () => 0.5) {
  const clock = new VClock(Date.parse("2026-12-11T00:00:00Z"));
  const sends: number[] = [];
  const f = fakeFetch(statuses);
  const fetchImpl = (async (u: string, i?: RequestInit) => { sends.push(clock.now()); return f(u, i); }) as typeof fetch;
  const c = client(fetchImpl, { now: clock.now, sleep: clock.sleep, random });
  return { c, clock, sends };
}

test("5xx: a 500 that recovers on the 4th attempt is not an error; waits 2 s, 15 s, 60 s; every attempt in the ledger", async () => {
  const { c, clock, sends } = clocked([500, 503, 500, 200]);
  const r = await clock.drive(c.get<{ ok: boolean }>("/key", {}, "meta"));
  assert.deepEqual(r, { ok: true });
  const gaps = sends.slice(1).map((t, i) => t - sends[i]!);
  assert.deepEqual(gaps, [2_000, 15_000, 60_000]);
  assert.deepEqual(ledger().map((e) => e.status), [500, 503, 500, 200]);
  assert.equal(c.usage().byQuestion.meta, 4, "each attempt counts against the sub-budget");
});

test("5xx: a persistent 500 stops with ServerErrorStopError after 5 attempts (~197 s), with a clear message", async () => {
  const { c, clock, sends } = clocked([500]);
  const t0 = clock.now();
  const err = await clock.drive(c.get("/key", {}, "meta")).then(() => null, (e) => e);
  assert.ok(err instanceof ServerErrorStopError, String(err));
  assert.equal(err.status, 500);
  assert.match(err.message, /^GET \/key: HTTP 500; 5 attempts failed \(5xx, 408 or network error\) \(waits 2 · 15 · 60 · 120 s ±20 %\); stopping$/);
  assert.equal(sends.length, 1 + SERVER_ERROR_WAITS_MS.length);
  assert.equal(clock.now() - t0, 197_000);
  assert.equal(ledger().length, 5);
  assert.ok(!err.message.includes(FAKE_KEY));
});

test("5xx: jitter stays within ±20 % of each wait", async () => {
  for (const [rnd, factor] of [[0, 0.8], [0.999999, 1.2]] as const) {
    const { c, clock, sends } = clocked([502, 502, 502, 502, 200], () => rnd);
    await clock.drive(c.get("/key", {}, "meta"));
    const gaps = sends.slice(1).map((t, i) => t - sends[i]!);
    gaps.forEach((g, i) => assert.ok(Math.abs(g - SERVER_ERROR_WAITS_MS[i]! * factor) <= 1, `gap ${i}: ${g}`));
    c.close();
    fs.rmSync(path.join(dir, "ledger.jsonl"));
  }
});

test("5xx: a Retry-After longer than the scheduled wait is honoured", async () => {
  const clock = new VClock(0);
  const sends: number[] = [];
  let i = 0;
  const fetchImpl = (async () => {
    sends.push(clock.now());
    return i++ ? new Response("{}", { status: 200 }) : new Response("x", { status: 503, headers: { "retry-after": "30" } });
  }) as unknown as typeof fetch;
  const c = client(fetchImpl, { now: clock.now, sleep: clock.sleep, random: () => 0.5 });
  await clock.drive(c.get("/key", {}, "meta"));
  assert.equal(sends[1]! - sends[0]!, 30_000);
});

test("401/403 stop immediately without retry", async () => {
  for (const s of [401, 403]) {
    calls = [];
    const c = client(fakeFetch([s]));
    await assert.rejects(c.get("/key", {}, "meta"), AuthError);
    assert.equal(calls.length, 1);
    c.close();
  }
});

test("more than 3 consecutive 429 stops the run", async () => {
  const c = client(fakeFetch([429]));
  await assert.rejects(c.get("/key", {}, "meta"), RateLimitStopError);
  assert.equal(calls.length, 4);
});

test("ledger survives across runs", async () => {
  const c1 = client(fakeFetch([200]));
  await c1.get("/key", {}, "meta");
  c1.close();
  const c2 = client(fakeFetch([200]));
  assert.equal(c2.usage().total, 1);
  await c2.get("/key", {}, "meta");
  assert.equal(ledger().length, 2);
});

test("ledger line has the required fields and no auth", async () => {
  const c = client(fakeFetch([200], '{"plan":"x"}'));
  await c.get("/onchain/pools/megafilter", { networks: "solana", page: 2 }, "b");
  const [e] = ledger();
  assert.deepEqual(Object.keys(e!).sort(), ["bytes", "method", "path", "question", "status", "ts"]);
  assert.equal(e!.path, "/onchain/pools/megafilter?networks=solana&page=2");
  assert.equal(e!.bytes, 12);
  const raw = fs.readdirSync(path.join(dir, "b"));
  const ev = await c.getWithEvidence("/onchain/networks/solana/dexes", { page: 1 }, "a");
  assert.equal(ev.pathQuery, "/onchain/networks/solana/dexes?page=1");
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  assert.equal(fs.readFileSync(path.resolve(repoRoot, ev.rawFile), "utf8"), '{"plan":"x"}'); // rawFile is repo-relative
  // full query (no auth) is what lets each datum be traced to its request
  await c.get("/onchain/pools/megafilter", { networks: "solana", dexes: "pump-fun", sort: "pool_created_at_desc", page: 3 }, "b");
  assert.equal(ledger()[2]!.path, "/onchain/pools/megafilter?networks=solana&dexes=pump-fun&sort=pool_created_at_desc&page=3");
  assert.equal(raw.length, 1);
});

test("lock blocks a second client while the first is open", () => {
  const c1 = client(fakeFetch([200]));
  assert.throws(() => client(fakeFetch([200])), LockError);
  c1.close();
  client(fakeFetch([200])); // released -> ok
});

test("lock held by another live process blocks; stale lock also blocks (no auto-reclaim)", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},10000)"]);
  try {
    fs.writeFileSync(path.join(dir, ".lock"), String(child.pid));
    assert.throws(() => client(fakeFetch([200])), /\[alive\]/);
  } finally {
    child.kill();
    await new Promise((r) => child.once("exit", r));
  }
  assert.throws(() => client(fakeFetch([200])), /stale lock/);
  fs.rmSync(path.join(dir, ".lock")); // manual removal, as the error says
  client(fakeFetch([200]));
});

/** pid of a process that has already exited. */
async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", "0"]);
  await new Promise((r) => child.once("exit", r));
  return child.pid!;
}

test("reclaimStaleLock: a lock held by a dead pid is released, logged, and taken", async () => {
  const pid = await deadPid();
  const lock = path.join(dir, ".lock");
  fs.writeFileSync(lock, String(pid));
  const c = client(fakeFetch([200]), { reclaimStaleLock: true });
  assert.ok(logs.includes(`stale lock from pid ${pid} released (${lock})`), logs.join("\n"));
  assert.equal(fs.readFileSync(lock, "utf8"), String(process.pid));
  assert.equal(fs.existsSync(`${lock}.reclaim`), false, "the guard is removed");
  await c.get("/key", {}, "meta");
  c.close();
  assert.equal(fs.existsSync(lock), false, "and released normally on close");
});

test("reclaimStaleLock: a lock held by a live pid is not touched (LockError, file unchanged, nothing logged)", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},10000)"]);
  const lock = path.join(dir, ".lock");
  try {
    fs.writeFileSync(lock, String(child.pid));
    assert.throws(() => client(fakeFetch([200]), { reclaimStaleLock: true }), /\[alive\]/);
    assert.equal(fs.readFileSync(lock, "utf8"), String(child.pid));
    assert.ok(!logs.some((l) => l.includes("stale lock")));
  } finally {
    child.kill();
    await new Promise((r) => child.once("exit", r));
  }
});

test("reclaimStaleLock: an unreadable lock, or one whose .reclaim guard is taken, is not touched", async () => {
  const lock = path.join(dir, ".lock");
  fs.writeFileSync(lock, "garbage");
  assert.throws(() => client(fakeFetch([200]), { reclaimStaleLock: true }), /\[unreadable\]/);
  assert.equal(fs.readFileSync(lock, "utf8"), "garbage");
  const pid = await deadPid();
  fs.writeFileSync(lock, String(pid));
  fs.writeFileSync(`${lock}.reclaim`, "1");
  assert.throws(() => client(fakeFetch([200]), { reclaimStaleLock: true }), /stale lock/);
  assert.equal(fs.readFileSync(lock, "utf8"), String(pid));
});

test("reclaimStaleLock: if the lock changed hands before the guard was taken, it is not deleted", async () => {
  // Simulates the narrow race: this process read the dead pid; meanwhile another reclaimer finished and took the lock.
  const lock = path.join(dir, ".lock");
  fs.writeFileSync(lock, String(await deadPid()));
  const other = spawn(process.execPath, ["-e", "setTimeout(()=>{},10000)"]);
  const original = fs.openSync as (...a: unknown[]) => number;
  const spy = mock.method(fs, "openSync", (p: fs.PathLike, ...rest: unknown[]) => {
    if (String(p).endsWith(".lock.reclaim")) fs.writeFileSync(lock, String(other.pid)); // the other process won meanwhile
    return original(p, ...rest);
  });
  try {
    assert.throws(() => client(fakeFetch([200]), { reclaimStaleLock: true }), /\[alive\]/);
    assert.equal(fs.readFileSync(lock, "utf8"), String(other.pid), "the live lock is still there");
    assert.ok(!logs.some((l) => l.includes("released")));
  } finally {
    spy.mock.restore();
    other.kill();
    await new Promise((r) => other.once("exit", r));
  }
});

test("reclaimStaleLock: of 8 processes racing to reclaim the same stale lock, exactly one wins", async () => {
  fs.writeFileSync(path.join(dir, ".lock"), String(await deadPid()));
  const lib = new URL("../scripts/lib/cg.ts", import.meta.url).href;
  const code = `
    const { CgClient } = await import(${JSON.stringify(lib)});
    const startAt = Number(process.argv[2]);
    while (Date.now() < startAt) {}
    try { new CgClient({ apiKey: "x", dataDir: process.argv[1], log() {}, reclaimStaleLock: true }); console.log("WON");
          await new Promise((r) => setTimeout(r, 4000)); }
    catch (e) { console.log(e.constructor.name); }`;
  const startAt = Date.now() + 3000;
  const outs = await Promise.all(
    Array.from({ length: 8 }, () => new Promise<string>((resolve) => {
      const p = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code, dir, String(startAt)]);
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("exit", () => resolve(out.trim()));
    })),
  );
  assert.equal(outs.filter((o) => o === "WON").length, 1, outs.join(","));
  assert.equal(outs.filter((o) => o === "LockError").length, 7, outs.join(","));
});

test("lock contention: of 8 processes racing for the lock, exactly one wins", async () => {
  const lib = new URL("../scripts/lib/cg.ts", import.meta.url).href;
  const code = `
    const { CgClient } = await import(${JSON.stringify(lib)});
    const startAt = Number(process.argv[2]); // same absolute instant for all
    while (Date.now() < startAt) {}
    try { new CgClient({ apiKey: "x", dataDir: process.argv[1], log() {} }); console.log("WON");
          await new Promise((r) => setTimeout(r, 4000)); } // hold past every rival's attempt
    catch (e) { console.log(e.constructor.name); }`;
  const startAt = Date.now() + 3000; // leaves time for every tsx process to boot
  const outs = await Promise.all(
    Array.from({ length: 8 }, () => new Promise<string>((resolve) => {
      const p = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code, dir, String(startAt)]);
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("exit", () => resolve(out.trim()));
    })),
  );
  assert.equal(outs.filter((o) => o === "WON").length, 1, outs.join(","));
  assert.equal(outs.filter((o) => o === "LockError").length, 7, outs.join(","));
});

test("key only in header; never in URL, logs, ledger, raw files or errors", async () => {
  const c = client(fakeFetch([500, 200], `{"echo":"${FAKE_KEY}"}`));
  await c.get("/key", { foo: "bar" }, "meta");
  const c2err = await client(fakeFetch([401]), { dataDir: path.join(dir, "other") })
    .get("/key", {}, "meta")
    .catch((e: Error) => e);

  for (const call of calls) {
    assert.ok(!call.url.includes(FAKE_KEY));
    assert.equal(call.headers["x-cg-pro-api-key"], FAKE_KEY);
  }
  const everything = [
    ...logs,
    String(c2err),
    (c2err as Error).stack ?? "",
    ...walk(dir).map((f) => fs.readFileSync(f, "utf8")),
  ].join("\n");
  assert.ok(everything.includes("HTTP 500"), "error bodies are logged");
  assert.ok(!everything.includes(FAKE_KEY));
  await assert.rejects(c.get("/key", { x_cg_pro_api_key: "k" }, "meta"), /query string/);
});

test("unknown question is rejected", async () => {
  const c = client(fakeFetch([200]));
  await assert.rejects(c.get("/key", {}, "zzz" as never), /unknown question/);
});

function walk(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)],
  );
}

test(`rate limiter spaces calls at ${RPM} RPM (${Math.ceil(60_000 / RPM)} ms)`, async () => {
  let t = 0;
  const slept: number[] = [];
  const c = client(fakeFetch([200]), {
    now: () => t,
    sleep: async (ms) => {
      slept.push(ms);
      t += ms;
    },
  });
  for (let i = 0; i < 3; i++) await c.get("/ping", {}, "a");
  assert.equal(RPM, 450);
  assert.deepEqual(slept, [134, 134]);
});

test("concurrency: 20 simultaneous calls with sub-budget 10 send exactly 10", async () => {
  const c = client(fakeFetch([200]));
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) => c.get("/ping", { i }, "meta")),
  );
  const ok = results.filter((r) => r.status === "fulfilled").length;
  const aborted = results.filter(
    (r) => r.status === "rejected" && r.reason instanceof BudgetExceededError,
  ).length;
  assert.equal(SUB_BUDGETS.meta, 10);
  assert.equal(calls.length, 10);
  assert.equal(ok, 10);
  assert.equal(aborted, 10);
  assert.equal(ledger().length, 10);
});

test("concurrency: 10 simultaneous calls are spaced 134 ms apart at 450 RPM (simulated clock)", async () => {
  // Deterministic: a virtual clock and a timer queue replace Date.now/setTimeout. The 10 calls still run
  // concurrently (Promise.all) and claim their send slots on their own; the driver only fires timers in order.
  // (With real timers this test was flaky under CPU load: a late wake-up shrinks the NEXT gap to 200 − delay.)
  let t = 1_000_000;
  const timers: { at: number; seq: number; fire: () => void }[] = [];
  let seq = 0;
  const sentAt: number[] = [];
  const base = fakeFetch([200]);
  const c = client(
    (async (u: string | URL, i?: RequestInit) => {
      sentAt.push(t);
      return base(u, i);
    }) as typeof fetch,
    { now: () => t, sleep: (ms) => new Promise<void>((fire) => timers.push({ at: t + ms, seq: seq++, fire })) },
  );
  let done = false;
  const all = Promise.all(Array.from({ length: 10 }, (_, i) => c.get("/ping", { i }, "a"))).finally(() => (done = true));
  while (!done) {
    await new Promise((r) => setImmediate(r)); // let every runnable call reach its next sleep or finish
    if (!timers.length) continue;
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const next = timers.shift()!;
    t = next.at;
    next.fire();
  }
  await all;
  assert.equal(sentAt.length, 10);
  const gaps = sentAt.slice(1).map((x, i) => x - sentAt[i]!);
  assert.deepEqual(gaps, Array(9).fill(134), `gaps ${gaps.join(",")} (burst if < 134)`);
});

test("non-retryable 4xx throws HttpError with status and redacted body, no retry", async () => {
  const c = client(fakeFetch([400]));
  const err = await c.get("/x", {}, "a").catch((e: unknown) => e);
  assert.ok(err instanceof HttpError);
  assert.equal(err.status, 400);
  assert.ok(err.body.includes("[REDACTED]") && !err.body.includes(FAKE_KEY));
  assert.equal(calls.length, 1);
});

test("snap sub-budget is 1600 and aborts at 1600; global cap still 3000", async () => {
  assert.equal(SUB_BUDGETS.snap, 1600);
  assert.equal(TOTAL_CAP, 3000);
  seedLedger(1599, "snap");
  const c = client(fakeFetch([200]));
  await c.get("/x", {}, "snap");
  await assert.rejects(c.get("/x", {}, "snap"), /sub-budget for question 'snap' reached: 1600\/1600/);
  assert.equal(calls.length, 1);
});

test("h sub-budget is 150 and aborts at 150", async () => {
  assert.equal(SUB_BUDGETS.h, 150);
  seedLedger(149, "h");
  const c = client(fakeFetch([200]));
  await c.get("/x", {}, "h");
  await assert.rejects(c.get("/x", {}, "h"), /sub-budget for question 'h' reached: 150\/150/);
  assert.equal(calls.length, 1);
});

test("pilot sub-budget is 600 and aborts at 600; global cap still 3000", async () => {
  assert.equal(SUB_BUDGETS.pilot, 600);
  assert.equal(TOTAL_CAP, 3000);
  seedLedger(599, "pilot");
  const c = client(fakeFetch([200]));
  await c.get("/x", {}, "pilot");
  await assert.rejects(c.get("/x", {}, "pilot"), /sub-budget for question 'pilot' reached: 600\/600/);
  assert.equal(calls.length, 1);
});

// ---- budget scopes (spike vs pipeline) ----

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
/** The real scopes, with their ledgers moved under the test dir (same folder layout, never the real ledgers). */
function testScopes(): { spike: BudgetScope; pipeline: BudgetScope } {
  const move = (s: BudgetScope) => ({ ...s, ledgerPath: path.join(dir, path.relative(REPO, s.ledgerPath)) });
  return { spike: move(SPIKE_SCOPE), pipeline: move(PIPELINE_SCOPE) };
}
function scoped(scope: BudgetScope, fetchImpl: typeof fetch): CgClient {
  const c = new CgClient({ apiKey: FAKE_KEY, scope, fetchImpl, sleep: async () => {}, log: (l) => logs.push(l) });
  open.push(c);
  return c;
}
function seedAt(ledgerPath: string, n: number, question: string): void {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const line = JSON.stringify({ ts: "x", method: "GET", path: "/seed", status: 200, bytes: 1, question });
  fs.appendFileSync(ledgerPath, (line + "\n").repeat(n));
}
const lines = (p: string) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).length : 0);

test("scope config: spike unchanged; pipeline has its own ledger, cap 230000 and sub-budgets", () => {
  assert.equal(SPIKE_SCOPE.ledgerPath, path.join(REPO, "data/raw/spike/ledger.jsonl"));
  assert.equal(SPIKE_SCOPE.totalCap, 3000);
  assert.deepEqual(SPIKE_SCOPE.subBudgets, SUB_BUDGETS);
  assert.equal(PIPELINE_SCOPE.ledgerPath, path.join(REPO, "data/raw/pipeline/ledger.jsonl"));
  assert.equal(PIPELINE_SCOPE.totalCap, 230_000);
  assert.deepEqual({ ...PIPELINE_SCOPE.subBudgets }, { capture: 6000, tokenpools: 85_000, graduation: 3000, ohlcv: 135_000,
    tokeninfo: 6000, naive: 1000, demo: 4000, stability: 300, meta: 50 });
  // separate ledgers in separate folders, so locks and raw files are separate too
  assert.notEqual(path.dirname(SPIKE_SCOPE.ledgerPath), path.dirname(PIPELINE_SCOPE.ledgerPath));
});

test("each scope writes its own ledger and raw files", async () => {
  const s = testScopes();
  const sc = scoped(s.spike, fakeFetch([200]));
  await sc.get("/a", {}, "h");
  sc.close();
  const pc = scoped(s.pipeline, fakeFetch([200]));
  const { rawFile } = await pc.getWithEvidence("/b", {}, "stability");
  await pc.get("/c", {}, "meta");
  assert.equal(lines(s.spike.ledgerPath), 1);
  assert.equal(lines(s.pipeline.ledgerPath), 2);
  assert.equal(pc.usage().total, 2);
  assert.ok(path.resolve(REPO, rawFile).startsWith(path.join(path.dirname(s.pipeline.ledgerPath), "stability")), rawFile);
});

test("exhausting the spike scope does not affect the pipeline, and vice versa", async () => {
  const s = testScopes();
  seedAt(s.spike.ledgerPath, 3000, "b");
  seedAt(s.pipeline.ledgerPath, 300, "stability");
  const sc = scoped(s.spike, fakeFetch([200]));
  await assert.rejects(sc.get("/x", {}, "meta"), /spike cap reached: 3000\/3000/);
  const pc = scoped(s.pipeline, fakeFetch([200]));
  await assert.rejects(pc.get("/x", {}, "stability"), /'stability' reached: 300\/300/);
  await pc.get("/x", {}, "meta"); // pipeline total (300) is far below its cap, spike is full: still allowed
  assert.equal(calls.length, 1);
  assert.equal(lines(s.spike.ledgerPath), 3000);
});

test("pipeline cap is 230000, not the spike's 3000", async () => {
  const s = testScopes();
  seedAt(s.pipeline.ledgerPath, 3000, "ohlcv");
  const pc = scoped(s.pipeline, fakeFetch([200]));
  await pc.get("/x", {}, "ohlcv"); // 3000 calls used: a spike-sized cap would stop here
  seedAt(s.pipeline.ledgerPath, 230_000 - 3001, "ohlcv");
  await assert.rejects(pc.get("/x", {}, "meta"), /pipeline cap reached: 230000\/230000/);
  assert.equal(calls.length, 1);
});

test("lock is per scope", () => {
  const s = testScopes();
  scoped(s.spike, fakeFetch([200]));
  scoped(s.pipeline, fakeFetch([200])); // other scope: not blocked
  assert.throws(() => scoped(s.pipeline, fakeFetch([200])), LockError);
  assert.throws(() => scoped(s.spike, fakeFetch([200])), LockError);
});

test("questions belong to their scope", async () => {
  const s = testScopes();
  const sc = scoped(s.spike, fakeFetch([200]));
  await assert.rejects(sc.get("/x", {}, "stability"), /unknown question for scope 'spike'/);
  sc.close();
  const pc = scoped(s.pipeline, fakeFetch([200]));
  await assert.rejects(pc.get("/x", {}, "h"), /unknown question for scope 'pipeline'/);
  assert.equal(calls.length, 0);
});

test("a question present in both scopes (meta) uses its own scope's sub-budget: spike 10, pipeline 50", async () => {
  const s = testScopes();
  seedAt(s.spike.ledgerPath, 10, "meta");
  seedAt(s.pipeline.ledgerPath, 10, "meta");
  const sc = scoped(s.spike, fakeFetch([200]));
  await assert.rejects(sc.get("/x", {}, "meta"), /'meta' reached: 10\/10/);
  const pc = scoped(s.pipeline, fakeFetch([200]));
  await pc.get("/x", {}, "meta"); // 11th pipeline meta call: allowed
  seedAt(s.pipeline.ledgerPath, 50 - 11, "meta");
  await assert.rejects(pc.get("/x", {}, "meta"), /'meta' reached: 50\/50/);
  assert.equal(calls.length, 1);
});
