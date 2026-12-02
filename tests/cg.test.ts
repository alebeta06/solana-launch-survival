// Network-free tests for scripts/lib/cg.ts (fetch is simulated).
import { test, beforeEach, afterEach } from "node:test";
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
  TOTAL_CAP,
  SUB_BUDGETS,
  type ClientOptions,
  type LedgerEntry,
} from "../scripts/lib/cg.js";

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

test("at most 3 retries per request", async () => {
  const c = client(fakeFetch([500]));
  await assert.rejects(c.get("/key", {}, "meta"), /after 3 retries/);
  assert.equal(calls.length, 4);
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
  assert.equal(raw.length, 1);
});

test("lock blocks a second client while the first is open", () => {
  const c1 = client(fakeFetch([200]));
  assert.throws(() => client(fakeFetch([200])), LockError);
  c1.close();
  client(fakeFetch([200])); // released -> ok
});

test("lock held by another live process blocks; stale lock is reclaimed", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},10000)"]);
  try {
    fs.writeFileSync(path.join(dir, ".lock"), String(child.pid));
    assert.throws(() => client(fakeFetch([200])), LockError);
  } finally {
    child.kill();
    await new Promise((r) => child.once("exit", r));
  }
  client(fakeFetch([200])); // owner is dead -> reclaimed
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

test("rate limiter spaces calls at 300 RPM (200 ms)", async () => {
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
  assert.deepEqual(slept, [200, 200]);
});
