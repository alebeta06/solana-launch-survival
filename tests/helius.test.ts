// Network-free tests for scripts/lib/helius.ts (fetch is simulated). The real scopes' ledgers are never touched:
// every client here writes under a temp dir.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  HeliusClient, RpcError, RPC_SCOPE, RPC_TOTAL_CAP, RPC_SUB_BUDGETS, type HeliusOptions, type RpcLedgerEntry,
} from "../scripts/lib/helius.js";
import { SPIKE_SCOPE, PIPELINE_SCOPE, CgClient } from "../scripts/lib/cg.js";
import { BudgetExceededError, AuthError, RateLimitStopError, LockError, REPO_ROOT, type BudgetScope } from "../scripts/lib/budget.js";

const FAKE_KEY = "fakeheliuskey0000aaaa1111bbbb2222";
let dir: string;
let logs: string[];
let calls: { url: string; body: string }[];
const open: { close(): void }[] = [];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "helius-test-"));
  logs = [];
  calls = [];
});
afterEach(() => {
  while (open.length) open.pop()!.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

type Reply = number | { status: number; body: string } | Error;
/** Fake fetch: replies in order (the last one repeats). Default bodies echo the key to test redaction. */
function fakeFetch(replies: Reply[]): typeof fetch {
  let i = 0;
  return (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? "") });
    const r = replies[Math.min(i++, replies.length - 1)]!;
    if (r instanceof Error) throw r;
    const { status, body } = typeof r === "number"
      ? { status: r, body: r === 200 ? `{"jsonrpc":"2.0","id":"1","result":{"value":{"echo":"${FAKE_KEY}"}}}`
        : `{"jsonrpc":"2.0","id":"1","error":{"code":-32000,"message":"bad key ${FAKE_KEY}"}}` }
      : r;
    return new Response(body, { status });
  }) as typeof fetch;
}
/** The real scopes moved under the temp dir (same layout). */
function moved(s: BudgetScope): BudgetScope {
  return { ...s, ledgerPath: path.join(dir, path.relative(REPO_ROOT, s.ledgerPath)) };
}
function client(fetchImpl: typeof fetch, extra: Partial<HeliusOptions> = {}): HeliusClient {
  const c = new HeliusClient({ apiKey: FAKE_KEY, scope: moved(RPC_SCOPE), fetchImpl, sleep: async () => {},
    log: (l) => logs.push(l), ...extra });
  open.push(c);
  return c;
}
const rpcLedger = () => path.join(dir, "data/raw/rpc/ledger.jsonl");
function seed(ledgerPath: string, n: number, question: string): void {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, (JSON.stringify({ ts: "x", status: 200, question }) + "\n").repeat(n));
}
function ledger(): RpcLedgerEntry[] {
  const p = rpcLedger();
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}
function walk(d: string): string[] {
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
}
const MINT = "So11111111111111111111111111111111111111112";

test("rpc scope config: own ledger, cap 5000, contrast 3000 · meta 50; separate from spike and pipeline", () => {
  assert.equal(RPC_SCOPE.ledgerPath, path.join(REPO_ROOT, "data/raw/rpc/ledger.jsonl"));
  assert.equal(RPC_SCOPE.totalCap, 5000);
  assert.equal(RPC_TOTAL_CAP, 5000);
  assert.deepEqual({ ...RPC_SUB_BUDGETS }, { contrast: 3000, meta: 50 });
  const dirs = [RPC_SCOPE, SPIKE_SCOPE, PIPELINE_SCOPE].map((s) => path.dirname(s.ledgerPath));
  assert.equal(new Set(dirs).size, 3);
});

test("POST JSON-RPC: key only in the URL, never in the body; result returned; ledger has method + params", async () => {
  const c = client(fakeFetch([200]));
  const r = await c.callWithEvidence<any>("getAccountInfo", [MINT, { encoding: "jsonParsed" }], "meta");
  assert.equal(calls.length, 1);
  assert.ok(calls[0]!.url.startsWith("https://mainnet.helius-rpc.com/?api-key="));
  assert.ok(!calls[0]!.body.includes(FAKE_KEY));
  assert.deepEqual(JSON.parse(calls[0]!.body).params, [MINT, { encoding: "jsonParsed" }]);
  assert.equal(r.request, `getAccountInfo ${JSON.stringify([MINT, { encoding: "jsonParsed" }])}`);
  const [e] = ledger();
  assert.deepEqual(Object.keys(e!).sort(), ["bytes", "method", "params", "question", "rpc_method", "status", "ts"]);
  assert.equal(e!.rpc_method, "getAccountInfo");
  assert.equal(e!.status, 200);
  assert.ok(fs.readFileSync(path.join(REPO_ROOT, r.rawFile), "utf8").includes("[REDACTED]"));
});

test("key never in logs, ledger, raw files or errors, including a fetch error whose message carries the URL", async () => {
  const urlErr = new TypeError(`fetch failed for https://mainnet.helius-rpc.com/?api-key=${FAKE_KEY}`);
  const errs: unknown[] = [];
  const c = client(fakeFetch([urlErr, 500, 200]));
  await c.call("getAccountInfo", [MINT], "meta");                                       // network error, 500, ok
  errs.push(await client(fakeFetch([urlErr]), { dataDir: path.join(dir, "o1") })
    .call("getSlot", [], "meta").catch((e) => e));                                       // retries exhausted
  errs.push(await client(fakeFetch([200, { status: 200, body: `{"error":{"code":-32602,"message":"bad ${FAKE_KEY}"}}` }]),
    { dataDir: path.join(dir, "o2") }).call("getSlot", [], "meta").then(() => null));
  errs.push(await client(fakeFetch([{ status: 200, body: `{"error":{"code":-32602,"message":"bad ${FAKE_KEY}"}}` }]),
    { dataDir: path.join(dir, "o3") }).call("getSlot", [], "meta").catch((e) => e));     // JSON-RPC error
  errs.push(await client(fakeFetch([401]), { dataDir: path.join(dir, "o4") }).call("getSlot", [], "meta").catch((e) => e));
  errs.push(await client(fakeFetch([400]), { dataDir: path.join(dir, "o5") }).call("getSlot", [], "meta").catch((e) => e));
  const thrown = errs.filter((e): e is Error => e instanceof Error);
  assert.equal(thrown.length, 4);
  const everything = [
    ...logs,
    ...thrown.flatMap((e) => [String(e), e.stack ?? "", JSON.stringify(e), (e as RpcError).rpcMessage ?? ""]),
    ...walk(dir).map((f) => fs.readFileSync(f, "utf8")),
  ].join("\n");
  assert.ok(everything.includes("fetch failed"), "network errors are logged");
  assert.ok(everything.includes("-32602"), "JSON-RPC errors are logged");
  assert.ok(!everything.includes(FAKE_KEY), "key leaked");
  assert.ok(!logs.some((l) => l.includes("helius-rpc.com/?api-key=") && !l.includes("[REDACTED]")));
  assert.ok(calls.every((c) => c.url.includes(FAKE_KEY))); // the key does go where it must: the request URL
});

test("JSON-RPC error: recorded with code and message, thrown as RpcError, not retried", async () => {
  const c = client(fakeFetch([{ status: 200, body: '{"jsonrpc":"2.0","id":"1","error":{"code":-32602,"message":"Invalid params"}}' }]));
  const err = await c.call("getAccountInfo", ["x"], "meta").catch((e) => e);
  assert.ok(err instanceof RpcError);
  assert.equal(err.code, -32602);
  assert.equal(calls.length, 1);
  assert.deepEqual(ledger()[0]!.rpc_error, { code: -32602, message: "Invalid params" });
});

test("total cap of 5000 aborts before sending", async () => {
  seed(rpcLedger(), 5000, "x");
  const c = client(fakeFetch([200]));
  await assert.rejects(c.call("getSlot", [], "meta"), /rpc cap reached: 5000\/5000/);
  assert.equal(calls.length, 0);
});

test("sub-budgets: contrast 3000 and meta 50 abort; the other question still works", async () => {
  seed(rpcLedger(), 3000, "contrast");
  seed(rpcLedger(), 49, "meta");
  const c = client(fakeFetch([200]));
  await assert.rejects(c.call("getSlot", [], "contrast"), BudgetExceededError);
  await c.call("getSlot", [], "meta");
  await assert.rejects(c.call("getSlot", [], "meta"), /'meta' reached: 50\/50/);
  assert.equal(calls.length, 1);
});

test("retries count as calls (max 3) and consume the budget", async () => {
  const c = client(fakeFetch([500, 502, 200]));
  await c.call("getSlot", [], "meta");
  assert.deepEqual(ledger().map((e) => e.status), [500, 502, 200]);
  const c2 = client(fakeFetch([503]), { dataDir: path.join(dir, "r") });
  await assert.rejects(c2.call("getSlot", [], "meta"), /failed after 3 retries/);
  assert.equal(calls.length, 3 + 4);
});

test("401/403 stop at once; more than 3 consecutive 429 stop the run", async () => {
  await assert.rejects(client(fakeFetch([401])).call("getSlot", [], "meta"), AuthError);
  await assert.rejects(client(fakeFetch([403]), { dataDir: path.join(dir, "b") }).call("getSlot", [], "meta"), AuthError);
  assert.equal(calls.length, 2);
  const c = client(fakeFetch([429]), { dataDir: path.join(dir, "c") });
  await assert.rejects(c.call("getSlot", [], "meta"), RateLimitStopError); // the 4th consecutive 429 (> 3) stops
  assert.equal(calls.length, 2 + 4);
});

test("rate limiter: 5 requests/s (200 ms apart)", async () => {
  let t = 0;
  const slept: number[] = [];
  const c = client(fakeFetch([200]), { now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
  for (let i = 0; i < 4; i++) await c.call("getSlot", [], "meta");
  assert.deepEqual(slept, [200, 200, 200]);
});

test("lock is per scope: rpc does not block spike/pipeline clients, a second rpc client is blocked", () => {
  client(fakeFetch([200]));
  assert.throws(() => client(fakeFetch([200])), LockError);
  for (const s of [SPIKE_SCOPE, PIPELINE_SCOPE]) {
    const c = new CgClient({ apiKey: "cg", scope: moved(s), fetchImpl: fakeFetch([200]), log() {} });
    open.push(c);
  }
});

test("the rpc scope never touches the spike or pipeline ledgers", async () => {
  const c = client(fakeFetch([200]));
  await c.call("getSlot", [], "meta");
  await c.call("getSlot", [], "contrast");
  const files = walk(dir).map((f) => path.relative(dir, f));
  assert.ok(files.every((f) => f.startsWith("data/raw/rpc/")), files.join(","));
  assert.equal(ledger().length, 2);
});

test("questions outside the rpc scope and bad method names are rejected", async () => {
  const c = client(fakeFetch([200]));
  await assert.rejects(c.call("getSlot", [], "capture" as never), /unknown question for scope 'rpc'/);
  await assert.rejects(c.call("getSlot?x=1", [], "meta"), /invalid JSON-RPC method/);
  assert.equal(calls.length, 0);
});
