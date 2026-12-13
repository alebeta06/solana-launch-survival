// /api/check with a simulated CoinGecko and the in-memory store (docs/check-plan.md). No network.
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { deathOf } from "../../src/survival/death";
import { handleCheck, KEYS, LIMITS, positionOf, type CheckContext } from "@/lib/server/check";
import { cgFetcher, type Upstream } from "@/lib/server/coingecko";
import { StoreError, upstashFromEnv, upstashStore } from "@/lib/server/store";
import { KmFile } from "@/lib/schemas";
import { MemoryStore } from "./memory-store";

const KEY = "FAKE-check-key-7f3a9c";
const H = 3600;
const T0 = 1_800_000_000; // hour-aligned creation hour (s)
const B58 = "abcdefghjk";
const addr = (tag: string) => (tag.replace(/\d/g, (d) => B58[Number(d)]!) + "A".repeat(44)).slice(0, 44);
const MINT = addr("Mint");
const CURVE = addr("Curve"), DEST = addr("Dest"), EXTRA = addr("Extra");
const km = KmFile.parse(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures/km.json"), "utf8")));

interface PoolSpec { address: string; dex: string; base?: string; reserve?: number | null; created?: string; ld?: Record<string, unknown> | null }
const poolJson = (p: PoolSpec, mint = MINT) => ({ id: `solana_${p.address}`, type: "pool",
  attributes: { address: p.address, reserve_in_usd: p.reserve === null || p.reserve === undefined ? null : String(p.reserve),
    pool_created_at: p.created ?? new Date(T0 * 1000 + 600_000).toISOString(), launchpad_details: p.ld ?? null },
  relationships: { base_token: { data: { id: `solana_${p.base ?? mint}` } }, quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } },
    dex: { data: { id: p.dex } } } });

/** A simulated CoinGecko: pools of the token, pools/multi and hourly OHLCV per pool. */
class FakeCg {
  pools: PoolSpec[] | null = [{ address: CURVE, dex: "pump-fun", reserve: 50 }];
  candles = new Map<string, number[][]>();
  overrides: ((p: string) => Upstream | undefined)[] = [];
  calls: { url: string; headers: Record<string, string> }[] = [];
  /** the mint of the last tokens/{mint}/pools request: default base of the simulated pools */
  mint = MINT;
  fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    this.calls.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    const p = new URL(url).pathname.replace("/api/v3/onchain/networks/solana", "");
    for (const o of this.overrides) {
      const r = o(p);
      if (r && !r.ok) return new Response(`{"status":{"error_message":"bad ${KEY}"}}`, { status: r.status });
      if (r && r.ok) return Response.json(r.json);
    }
    let m;
    if ((m = /^\/tokens\/([^/]+)\/pools$/.exec(p))) {
      this.mint = m[1]!;
      if (this.pools === null) return new Response("not found", { status: 404 });
      return Response.json({ data: this.pools.map((x) => poolJson(x, this.mint)) });
    }
    if ((m = /^\/pools\/multi\/(.+)$/.exec(p))) {
      const want = m[1]!.split(",");
      return Response.json({ data: (this.pools ?? []).filter((x) => want.includes(x.address)).map((x) => poolJson(x, this.mint)) });
    }
    if ((m = /^\/pools\/([^/]+)\/ohlcv\/hour$/.exec(p)))
      return Response.json({ data: { attributes: { ohlcv_list: this.candles.get(m[1]!) ?? [] } } });
    return new Response("?", { status: 418 });
  };
}

/** Candles of a pool from a {hour: volume} map, newest first (as the API answers). */
const cdl = (vols: Record<number, number>) => Object.entries(vols).map(([h, v]) => [T0 + Number(h) * H, 1, 1, 1, 1, v]).reverse();

let now: number, store: MemoryStore, cg: FakeCg, logs: string[], bodies: string[];
beforeEach(() => {
  now = (T0 + 100 * H + 120) * 1000; // 100 h after creation
  store = new MemoryStore(() => now);
  cg = new FakeCg();
  logs = [];
  bodies = [];
});
function ctx(over: Partial<CheckContext> = {}): CheckContext {
  return { enabled: true, key: KEY, store, cg: cgFetcher(KEY, cg.fetchImpl), km, now: () => now, log: (l) => logs.push(l), ...over };
}
async function check(mint: unknown = MINT, ip = "1.1.1.1", c: CheckContext = ctx()) {
  const r = await handleCheck({ mint }, ip, c);
  bodies.push(JSON.stringify(r));
  return r as { http: number; body: any; headers: Record<string, string> };
}
const alive = () => { const v: Record<number, number> = {}; for (let h = 0; h <= 98; h += 2) v[h] = 20; return v; }; // sustained until now

describe("gates: nothing is spent and nothing falls back to memory", () => {
  it("CHECK_ENABLED off → 503 disabled, 0 calls, 0 store ops", async () => {
    const r = await check(MINT, "1.1.1.1", ctx({ enabled: false }));
    expect([r.http, r.body.error]).toEqual([503, "disabled"]);
    expect(cg.calls.length + store.ops).toBe(0);
  });
  it("no Upstash (store null) → 503 disabled (fail-closed), 0 calls", async () => {
    const r = await check(MINT, "1.1.1.1", ctx({ store: null }));
    expect([r.http, r.body.error]).toEqual([503, "disabled"]);
    expect(cg.calls.length).toBe(0);
  });
  it("upstashFromEnv: null without its variables; the route has no in-memory alternative", () => {
    expect(upstashFromEnv({})).toBeNull();
    expect(upstashFromEnv({ UPSTASH_REDIS_REST_URL: "https://x" })).toBeNull();
    expect(upstashFromEnv({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" })).not.toBeNull();
    const route = fs.readFileSync(path.join(import.meta.dirname, "../app/api/check/route.ts"), "utf8");
    expect(route).not.toMatch(/MemoryStore|new Map/);
    expect(route).toMatch(/CHECK_ENABLED === "1"/);
  });
  it("no key → 503 not_configured; invalid mint → 400; both with 0 calls", async () => {
    expect((await check(MINT, "1.1.1.1", ctx({ key: null }))).body.error).toBe("not_configured");
    expect((await check("0OIl-not-a-mint")).http).toBe(400);
    expect(cg.calls.length).toBe(0);
  });
  it("store down → 503 store_unavailable, 0 calls", async () => {
    store.failing = true;
    const r = await check();
    expect([r.http, r.body.error]).toEqual([503, "store_unavailable"]);
    expect(cg.calls.length).toBe(0);
  });
});

describe("the flow and its call count", () => {
  it("typical (curve only, alive): 3 calls; status censored, active now, reserve vs activity, position", async () => {
    cg.candles.set(CURVE, cdl(alive()));
    const r = await check();
    expect(r.http).toBe(200);
    const b = r.body;
    expect([b.kind, b.calls, b.launchpad, b.graduated]).toEqual(["ok", 3, "pump-fun", false]);
    expect(b.status.value).toBe("censored");
    expect(b.status.withheld_reasons).toEqual([]);
    expect(b.active_now).toBe(true);
    expect(b.sustained.count).toBeGreaterThan(0);
    expect(b.reserve.alive_by_reserve.map((x: any) => x.alive)).toEqual([true, false, false]); // $50
    expect(b.reserve.alive_by_activity).toBe(true);
    expect(b.attribution.text).toMatch(/GeckoTerminal.*CoinGecko API/);
    expect(cg.calls.map((c) => new URL(c.url).pathname.split("/").slice(-2).join("/"))).toEqual([`${MINT}/pools`, `multi/${CURVE}`, "ohlcv/hour"]);
  });
  it("status, T and h* are deathOf's on the same hourly volumes (no logic copied)", async () => {
    cg.candles.set(CURVE, cdl({ 0: 500, 1: 30, 5: 3 }));
    const b = (await check()).body;
    const lastObserved = 99; // fetched 100 h + 2 min after h0 → hour 99 (which ends at 100 h) is the last complete one
    const vols = new Array(lastObserved + 1).fill(0); vols[0] = 500; vols[1] = 30; vols[5] = 3;
    const d = deathOf(vols, lastObserved);
    expect(b.last_observed_hour).toBe(lastObserved);
    expect([b.status.value, b.status.T, b.status.h_star]).toEqual([d.status, d.T, d.h_star]);
    expect(b.status.value).toBe("dead");
    expect(b.active_now).toBe(false);
  });
  it("reserve of $0 is dead by reserve at every threshold (> $0, not ≥ $0)", async () => {
    cg.pools = [{ address: CURVE, dex: "pump-fun", reserve: 0 }];
    cg.candles.set(CURVE, cdl(alive()));
    expect((await check()).body.reserve.alive_by_reserve.map((x: any) => x.alive)).toEqual([false, false, false]);
  });
  it("graduated (curve + destination): 4 calls; destination volume counts; reserve adds both", async () => {
    const done = new Date((T0 + 3 * H + 60) * 1000).toISOString();
    cg.pools = [{ address: CURVE, dex: "meteora-dbc", reserve: 5, ld: { completed: true, completed_at: done, migrated_destination_pool_address: DEST } },
      { address: DEST, dex: "meteora-damm-v2", reserve: 2000 }];
    cg.candles.set(CURVE, cdl({ 0: 100, 3: 100, 50: 999 })); // curve after completion: not tradable, excluded
    const dv: Record<number, number> = {}; for (let h = 3; h <= 98; h += 3) dv[h] = 30;
    cg.candles.set(DEST, cdl(dv));
    const b = (await check()).body;
    expect([b.calls, b.graduated, b.destination, b.status.value]).toEqual([4, true, DEST, "censored"]);
    expect(b.reserve.total_usd).toBe(2005);
    expect(b.reserve.alive_by_reserve.map((x: any) => x.alive)).toEqual([true, true, true]);
  });
  it("an extra pool (token as base): 4 calls; a pool where the token is quote is not read", async () => {
    cg.pools = [{ address: CURVE, dex: "pump-fun" }, { address: EXTRA, dex: "raydium" }, { address: addr("Quote"), dex: "raydium", base: addr("Other") }];
    cg.candles.set(CURVE, cdl({ 0: 50 }));
    cg.candles.set(EXTRA, cdl(alive()));
    const b = (await check()).body;
    expect([b.calls, b.extra_pools, b.status.value]).toEqual([4, [EXTRA], "censored"]);
  });
  it("position on the launchpad's KM curve (main variant of km.json); 'no data' without km.json", async () => {
    const lp = km.variants.find((v) => v.main)!.launchpads[0]!;
    const p = positionOf(km, lp.launchpad, "dead", 1);
    expect(p).toMatchObject({ available: true, at_h: 1, S: lp.curve.find((x) => x.t_h === 1)!.S, beyond_published: false, min_at_risk: km.meta.params.min_at_risk });
    expect(positionOf({ ...km, meta: { ...km.meta, params: { ...km.meta.params, min_at_risk: undefined } } }, lp.launchpad, "dead", 1)).toMatchObject({ min_at_risk: null });
    expect(positionOf(km, lp.launchpad, "censored", 10_000)).toMatchObject({ available: true, beyond_published: true, S: null });
    expect(positionOf(null, lp.launchpad, "dead", 1)).toEqual({ available: false, reason: "no survival curves published yet" });
    expect(positionOf(km, "pump-fun", "dead", 1)).toMatchObject({ available: false });
    expect(positionOf(km, lp.launchpad, "not_followed_48h", null)).toMatchObject({ available: false, reason: "not followed 48 h yet: fewer than 48 h observed" });
    cg.candles.set(CURVE, cdl(alive()));
    expect((await check(MINT, "1.1.1.1", ctx({ km: null }))).body.position).toEqual({ available: false, reason: "no survival curves published yet" });
  });
});

describe("edge cases of the plan", () => {
  it("404 and an empty list are the same answer ('no pools'), 1 call, cached", async () => {
    cg.pools = null;
    const a = (await check()).body;
    expect([a.kind, a.calls]).toEqual(["no_pools", 1]);
    cg.pools = [];
    const b = (await check(addr("Mint2"))).body;
    expect([b.kind, b.calls]).toEqual(["no_pools", 1]);
    expect((await check()).body).toMatchObject({ kind: "no_pools", cached: true, calls: 0 });
  });
  it("not on one of the 6 launchpads: 1 call, lists the dexes", async () => {
    cg.pools = [{ address: CURVE, dex: "raydium" }, { address: EXTRA, dex: "orca" }];
    const b = (await check()).body;
    expect([b.kind, b.calls, b.dexes]).toEqual(["not_launchpad", 1, ["orca", "raydium"]]);
  });
  it("older than 1,000 h: no status, only 'active now'", async () => {
    now = (T0 + 1200 * H + 60) * 1000;
    const v: Record<number, number> = { 0: 100 }; for (let h = 1150; h <= 1198; h++) v[h] = 20;
    cg.candles.set(CURVE, cdl(v));
    const b = (await check()).body;
    expect(b.status.value).toBeNull();
    expect(b.status.withheld_reasons.join()).toMatch(/older than 1,000 h/);
    expect(b.active_now).toBe(true);
    expect(b.sustained).toBeNull();
    expect(b.position).toMatchObject({ available: false });
  });
  it("a full OHLCV page (1,000 candles): no status", async () => {
    const v: Record<number, number> = {}; for (let h = 0; h < 1000; h++) v[h] = 1;
    now = (T0 + 999 * H + 60) * 1000;
    cg.candles.set(CURVE, cdl(v));
    const b = (await check()).body;
    expect(b.status.value).toBeNull();
    expect(b.status.withheld_reasons.join()).toMatch(/more hourly history than one page/);
  });
  it("a pool without candles: volume 0 there, named in the answer, status still given", async () => {
    cg.pools = [{ address: CURVE, dex: "pump-fun" }, { address: EXTRA, dex: "raydium" }];
    cg.candles.set(CURVE, cdl(alive()));
    const b = (await check()).body;
    expect(b.pools_without_candles).toEqual([EXTRA]);
    expect(b.status.value).toBe("censored");
  });
  it("more than 6 pools to read: no status, with its reason, and no OHLCV is asked (2 calls)", async () => {
    cg.pools = [{ address: CURVE, dex: "pump-fun" }, ...Array.from({ length: 6 }, (_, i) => ({ address: addr(`X${i}`), dex: "raydium" }))];
    const b = (await check()).body;
    expect(b.calls).toBe(2);
    expect(b.status.value).toBeNull();
    expect(b.status.withheld_reasons.join()).toMatch(/7 pools to read, more than 6/);
    expect(b.reserve).toBeDefined();
  });
  it("a full page of pools (20): no status, with its reason", async () => {
    cg.pools = [{ address: CURVE, dex: "pump-fun" }, ...Array.from({ length: 19 }, (_, i) => ({ address: addr(`Q${i}`), dex: "raydium", base: addr("Other") }))];
    cg.candles.set(CURVE, cdl(alive()));
    const b = (await check()).body;
    expect(b.status.value).toBeNull();
    expect(b.status.withheld_reasons.join()).toMatch(/more pools than one page/);
  });
  it("429: no retry, 503 with Retry-After, and a global cooldown stops the next check before any call", async () => {
    cg.overrides.push((p) => (p.endsWith("/pools") ? { ok: false, status: 429 } : undefined));
    const r = await check();
    expect([r.http, r.body.error, r.headers["retry-after"]]).toEqual([503, "upstream_busy", "60"]);
    expect(cg.calls.length).toBe(1);
    const r2 = await check(addr("Mint2"), "2.2.2.2");
    expect(r2.body.error).toBe("upstream_busy");
    expect(cg.calls.length).toBe(1);
    now += 61_000;
    cg.overrides = [];
    cg.candles.set(CURVE, cdl(alive()));
    expect((await check(addr("Mint2"), "2.2.2.2")).http).toBe(200);
  });
  it("5xx: one retry inside the cap; twice → 502", async () => {
    let n = 0;
    cg.overrides.push((p) => (p.endsWith("/pools") && n++ === 0 ? { ok: false, status: 500 } : undefined));
    cg.candles.set(CURVE, cdl(alive()));
    expect((await check()).body.calls).toBe(4);
    cg.overrides = [(p) => (p.endsWith("/pools") ? { ok: false, status: 503 } : undefined)];
    const r = await check(addr("Mint2"));
    expect([r.http, r.body.error]).toEqual([502, "upstream_error"]);
    expect(cg.calls.filter((c) => c.url.includes(addr("Mint2"))).length).toBe(2);
  });
  it("401/403 → 503 unavailable", async () => {
    cg.overrides.push(() => ({ ok: false, status: 401 }));
    expect((await check()).body.error).toBe("unavailable");
  });
});

describe("cache, IP limit, per-minute cap and demo budget (shared store)", () => {
  it("cache: a repeated mint within 5 min spends 0 calls; after 5 min it is asked again", async () => {
    cg.candles.set(CURVE, cdl(alive()));
    await check();
    const n = cg.calls.length;
    const r = await check(MINT, "9.9.9.9");
    expect(r.body).toMatchObject({ cached: true, calls: 0, status: { value: "censored" } });
    expect(cg.calls.length).toBe(n);
    now += LIMITS.cacheSec * 1000;
    expect((await check(MINT, "9.9.9.9")).body.cached).toBe(false);
    expect(cg.calls.length).toBe(2 * n);
  });
  it("IP: 10 checks per 10 min, the 11th is 429; another IP is not affected", async () => {
    now = Math.floor(now / 600_000) * 600_000 + 1000; // start of a window
    cg.candles.set(CURVE, cdl(alive()));
    for (let i = 0; i < 10; i++) expect((await check()).http).toBe(200);
    const r = await check();
    expect([r.http, r.body.error]).toEqual([429, "rate_limited"]);
    expect((await check(MINT, "2.2.2.2")).http).toBe(200);
    now += 600_000;
    expect((await check()).http).toBe(200);
  });
  it("30 calls per minute to CoinGecko, from all IPs together", async () => {
    now = Math.floor(now / 60_000) * 60_000 + 1000;
    cg.candles.set(CURVE, cdl(alive()));
    for (let i = 0; i < 10; i++) expect((await check(addr(`M${i}`), `10.0.0.${i}`)).http).toBe(200); // 3 calls each
    expect(cg.calls.length).toBe(30);
    const r = await check(addr("M99"), "10.0.1.1");
    expect([r.http, r.body.error]).toEqual([503, "busy"]);
    expect(cg.calls.length).toBe(30);
    now += 60_000;
    expect((await check(addr("M99"), "10.0.1.1")).http).toBe(200);
  });
  it("demo budget: never more than 4,000 calls in total; then 503 budget_exhausted", async () => {
    await store.incr(KEYS.budget, null);
    store.data.get(KEYS.budget)!.v = String(LIMITS.demoBudget - 1);
    cg.candles.set(CURVE, cdl(alive()));
    const r = await check();
    expect([r.http, r.body.error]).toEqual([503, "budget_exhausted"]);
    expect(cg.calls.length).toBe(1); // the 4,000th call went out, the 4,001st did not
    expect((await check(addr("M2"), "3.3.3.3")).body.error).toBe("budget_exhausted");
    expect(cg.calls.length).toBe(1);
  });
});

describe("the API key never leaves the server", () => {
  it("header only, never in the URL; never in any response or log line, in every case above and when the upstream echoes it", async () => {
    // success, errors with the key in the upstream body, and the key echoed inside an OK answer
    cg.candles.set(CURVE, cdl(alive()));
    await check();
    for (const s of [400, 401, 403, 404, 429, 500, 502]) {
      store = new MemoryStore(() => now);
      cg.overrides = [() => ({ ok: false, status: s })];
      await check(addr(`K${s}`));
    }
    store = new MemoryStore(() => now);
    cg.overrides = [(p) => (p.endsWith("/pools") ? { ok: true, json: { data: [poolJson({ address: CURVE, dex: `evil-${KEY}` })] } } : undefined)];
    const echoed = await check(addr("Echo"));
    expect(JSON.stringify(echoed.body)).toContain("[redacted]");
    for (const c of cg.calls) {
      expect(c.url).not.toContain(KEY);
      expect(c.headers["x-cg-pro-api-key"]).toBe(KEY);
    }
    expect(bodies.length).toBeGreaterThan(8);
    for (const b of bodies) expect(b).not.toContain(KEY);
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) expect(l).not.toContain(KEY);
  });
  it("log lines are redacted too: a key that looks like an address, echoed by the upstream as a pool, never reaches a log", async () => {
    const K = addr("Keyz");
    cg.pools = [{ address: CURVE, dex: "pump-fun" }, { address: K, dex: "raydium" }];
    cg.candles.set(CURVE, cdl(alive()));
    const r = await handleCheck({ mint: MINT }, "1.1.1.1", ctx({ key: K, cg: cgFetcher(K, cg.fetchImpl) }));
    expect(logs.some((l) => l.includes("[redacted]"))).toBe(true);
    for (const l of logs) expect(l).not.toContain(K);
    expect(JSON.stringify(r.body)).not.toContain(K);
  });
  it("a thrown upstream (network) error carries neither the key nor the URL", async () => {
    const f = cgFetcher(KEY, async () => { throw new Error(`boom https://pro-api.coingecko.com?x_cg_pro_api_key=${KEY}`); });
    const r = await check(MINT, "1.1.1.1", ctx({ cg: f }));
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    expect(logs.join("\n")).not.toContain(KEY);
  });
});

describe("Upstash REST store (simulated HTTP)", () => {
  const TOKEN = "FAKE-upstash-token-91c2";
  it("commands as one /multi-exec transaction with the bearer token; INCR with TTL creates the key with its expiry", async () => {
    const seen: { url: string; auth: string; body: unknown }[] = [];
    const s = upstashStore("https://redis.example", TOKEN, (async (u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen.push({ url: u, auth: (init.headers as Record<string, string>).authorization!, body });
      return Response.json(body.map((c: string[]) => ({ result: c[0] === "INCR" ? 7 : c[0] === "GET" ? "v" : "OK" })));
    }) as typeof fetch);
    expect(await s.incr("k", 60)).toBe(7);
    expect(await s.incr("t", null)).toBe(7);
    expect(await s.get("k")).toBe("v");
    await s.set("k", "x", 300);
    expect(seen.map((x) => x.url)).toEqual(Array(4).fill("https://redis.example/multi-exec"));
    expect(seen.every((x) => x.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(seen.map((x) => x.body)).toEqual([[["SET", "k", "0", "EX", 60, "NX"], ["INCR", "k"]], [["INCR", "t"]], [["GET", "k"]], [["SET", "k", "x", "EX", 300]]]);
  });
  it("any failure is a StoreError without the URL or the token", async () => {
    for (const f of [async () => { throw new Error(`down ${TOKEN}`); }, async () => new Response(TOKEN, { status: 500 }),
      async () => Response.json({ error: `ERR ${TOKEN}` }), async () => Response.json([{ error: "ERR" }, { result: 1 }])]) {
      const s = upstashStore("https://redis.example", TOKEN, f as unknown as typeof fetch);
      const e = await s.incr("k", 60).then(() => null, (x: Error) => x);
      expect(e).toBeInstanceOf(StoreError);
      expect(e!.message).not.toContain(TOKEN);
      expect(e!.message).not.toContain("redis.example");
    }
  });
});

// ---- the same functions as the pipeline, on real answers -----------------------------------------------------------
const ROOT = path.join(import.meta.dirname, "../..");
const RUN = path.join(ROOT, "data/raw/pipeline/run/test");
const TOKENS = path.join(ROOT, "data/derived/test/tokens.jsonl");
const jsonl = (f: string) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
describe.skipIf(!fs.existsSync(RUN) || !fs.existsSync(TOKENS))("run/test answers replayed through /api/check give the pipeline's result", () => {
  it("status, T, h* and active now equal tokens.jsonl for the 300 tokens", async () => {
    const raw = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
    const tp = new Map(jsonl(path.join(RUN, "pools.jsonl")).filter((l) => l.key.startsWith("tp:")).map((l) => [l.key.slice(3), raw(l.raw_files[0])]));
    const pmPool = new Map<string, unknown>();
    for (const l of jsonl(path.join(RUN, "pm.jsonl"))) for (const p of (raw(l.raw_file).data ?? []) as { attributes: { address: string } }[])
      if (!pmPool.has(p.attributes.address)) pmPool.set(p.attributes.address, p);
    const oh = new Map(jsonl(path.join(RUN, "ohlcv.jsonl")).map((l) => [l.key.slice(3), raw(l.raw_files[0])]));
    const replay: typeof fetch = async (input) => {
      const p = new URL(String(input)).pathname.replace("/api/v3/onchain/networks/solana", "");
      let m;
      if ((m = /^\/tokens\/([^/]+)\/pools$/.exec(p))) return Response.json(tp.get(m[1]!));
      if ((m = /^\/pools\/multi\/(.+)$/.exec(p))) return Response.json({ data: m[1]!.split(",").map((a) => pmPool.get(a)).filter(Boolean) });
      if ((m = /^\/pools\/([^/]+)\/ohlcv\/hour$/.exec(p))) return oh.has(m[1]!) ? Response.json(oh.get(m[1]!)) : new Response("", { status: 404 });
      return new Response("?", { status: 418 });
    };
    const tokens = jsonl(TOKENS);
    expect(tokens.length).toBe(300);
    const diffs: string[] = [];
    for (const t of tokens) {
      const at = Date.parse(t.t_ohlcv_first); // the pipeline's download time of this token
      const s = new MemoryStore(() => at);
      const r = await handleCheck({ mint: t.mint }, "1.1.1.1", { enabled: true, key: KEY, store: s, cg: cgFetcher(KEY, replay), km: null, now: () => at, log: () => {} });
      const b = r.body as any;
      const got = [b.curve, b.status?.value, b.status?.T, b.status?.h_star, b.active_now, b.last_observed_hour];
      const want = [t.curve, t.status, t.T, t.h_star, t.active_now, t.lastObservedHour];
      if (JSON.stringify(got) !== JSON.stringify(want)) diffs.push(`${t.mint}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
    }
    expect(diffs).toEqual([]);
  }, 60_000);
});
