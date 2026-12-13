// /api/check: one token, live, by the study's rule (docs/check-plan.md and its decisions). The study's logic is NOT copied:
// parsers, extraPools, buildSeries, deathOf, sustainedHours and activeNow are the pipeline's own functions. This file only
// adds transport (CoinGecko fetch through cgFetcher), limits (Redis store) and the response.
// Order: enabled → valid mint → key → store → IP limit → cache → cooldown → upstream (each attempt: per-query cap,
// per-minute cap, demo budget, all reserved BEFORE sending). Any store failure → 503 (fail-closed).
import "server-only";
import { extraPools, LAUNCHPADS, parseOhlcv, parsePoolList, type PoolRec } from "../../../scripts/pipeline/lib/cg-parse";
import { buildSeries, type Candle } from "../../../scripts/pipeline/lib/series";
import { activeNow, deathOf, sustainedHours } from "../../../src/survival/death";
import { isMint } from "../mint";
import type { KmFile } from "../schemas";
import type { CgFetch, Upstream } from "./coingecko";
import { StoreError, type KvStore } from "./store";

export const LIMITS = {
  enabledValue: "1",
  ipPerWindow: 10, ipWindowSec: 600,
  cacheSec: 300,
  perMinute: 30,
  demoBudget: 4000,
  perQueryAttempts: 8,
  maxOhlcvPools: 6,
  tpPageSize: 20,
  ohlcvLimit: 1000,
  maxAgeH: 1000,
  cooldownSec: 60,
} as const;
/** The study's reserve thresholds (scripts/pipeline/lib/findings-out.ts RESERVE_THRESHOLDS_USD): > $0, ≥ $100, ≥ $1,000. */
export const RESERVE_THRESHOLDS_USD = [0, 100, 1000] as const;
export const ATTRIBUTION = {
  text: "On-chain data provided by GeckoTerminal · Powered by CoinGecko API",
  links: ["https://www.geckoterminal.com/?utm_source=solana-launch-survival&utm_medium=referral", "https://www.coingecko.com/en/api?utm_source=solana-launch-survival&utm_medium=referral"],
} as const;
export const KEYS = {
  ip: (ip: string, window: number) => `check:ip:${ip}:${window}`,
  cache: (mint: string) => `check:cache:${mint}`,
  cooldown: "check:cooldown",
  minute: (m: number) => `check:cg:minute:${m}`,
  budget: "check:cg:demo_total",
} as const;

const S = "/onchain/networks/solana";

export interface CheckContext {
  enabled: boolean;
  key: string | null;
  store: KvStore | null;
  cg: CgFetch;
  km: KmFile | null;
  now: () => number;
  log: (line: string) => void;
}

class Stop extends Error {
  constructor(readonly http: number, readonly code: string, msg: string, readonly retryAfter?: number) { super(msg); }
}

/** Every store call goes through here: whatever the failure, it becomes a StoreError (→ 503, fail-closed). */
function guarded(s: KvStore): KvStore {
  const wrap = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
    try { return await f(...a); } catch { throw new StoreError("store failure"); }
  };
  return { incr: wrap(s.incr.bind(s)), get: wrap(s.get.bind(s)), set: wrap(s.set.bind(s)) };
}

const json = (http: number, body: unknown, headers: Record<string, string> = {}) => ({ http, body, headers });
type Out = ReturnType<typeof json>;
const err = (http: number, code: string, message: string, retryAfter?: number): Out =>
  json(http, { error: code, message }, retryAfter ? { "retry-after": String(retryAfter) } : {});

/** Last line of defence: the key never leaves the server, even if an upstream field echoed it. */
function redact(out: Out, key: string | null, log: (l: string) => void): Out {
  if (!key) return out;
  const s = JSON.stringify(out.body);
  if (!s.includes(key)) return out;
  log("check: a response contained the API key and was redacted");
  return { ...out, body: JSON.parse(s.split(key).join("[redacted]")) };
}

export async function handleCheck(rawBody: unknown, ip: string, ctx: CheckContext): Promise<Out> {
  const log = (l: string) => ctx.log(ctx.key ? l.split(ctx.key).join("[redacted]") : l);
  const out = await handle(rawBody, ip, { ...ctx, log });
  return redact(out, ctx.key, log);
}

async function handle(rawBody: unknown, ip: string, ctx: CheckContext): Promise<Out> {
  if (!ctx.enabled) return err(503, "disabled", "The live check is disabled.");
  const mint = (rawBody as { mint?: unknown } | null)?.mint;
  if (!isMint(mint)) return err(400, "invalid_mint", "Invalid mint: base58, 32 to 44 characters.");
  if (!ctx.key) return err(503, "not_configured", "The live check needs an API key on the server.");
  if (!ctx.store) return err(503, "disabled", "The live check is disabled (no rate-limit store).");
  const store = guarded(ctx.store);
  try {
    const nowS = ctx.now() / 1000;
    const nIp = await store.incr(KEYS.ip(ip, Math.floor(nowS / LIMITS.ipWindowSec)), LIMITS.ipWindowSec);
    if (nIp > LIMITS.ipPerWindow)
      return err(429, "rate_limited", `At most ${LIMITS.ipPerWindow} checks every ${LIMITS.ipWindowSec / 60} minutes.`,
        LIMITS.ipWindowSec - (Math.floor(nowS) % LIMITS.ipWindowSec));
    const cached = await store.get(KEYS.cache(mint));
    if (cached !== null) return json(200, { ...JSON.parse(cached), cached: true, calls: 0 });
    if (await store.get(KEYS.cooldown) !== null)
      return err(503, "upstream_busy", "CoinGecko is busy. Try again in a minute.", LIMITS.cooldownSec);
    const body = await runCheck(mint, ctx, store);
    await store.set(KEYS.cache(mint), JSON.stringify(body), LIMITS.cacheSec);
    return json(200, { ...body, cached: false });
  } catch (e) {
    if (e instanceof Stop) return err(e.http, e.code, e.message, e.retryAfter);
    if (e instanceof StoreError) return err(503, "store_unavailable", "The live check is unavailable (rate-limit store).");
    ctx.log(`check: internal error (${(e as Error)?.name ?? "unknown"})`);
    return err(500, "internal", "Internal error.");
  }
}

// ---- upstream ----------------------------------------------------------------------------------------------------
function caller(ctx: CheckContext, store: KvStore) {
  let attempts = 0;
  const once = async (path: string, query: Record<string, string | number>): Promise<Upstream> => {
    if (++attempts > LIMITS.perQueryAttempts) throw new Stop(503, "per_query_cap", "This token needs more calls than one check allows.");
    const minute = await store.incr(KEYS.minute(Math.floor(ctx.now() / 60_000)), 120);
    if (minute > LIMITS.perMinute) throw new Stop(503, "busy", "Too many checks right now. Try again in a minute.", 60);
    const total = await store.incr(KEYS.budget, null);
    if (total > LIMITS.demoBudget) throw new Stop(503, "budget_exhausted", "The live check has used up its budget.");
    const r = await ctx.cg(path, query);
    ctx.log(`check: GET ${path} -> ${r.ok ? 200 : r.status}`);
    return r;
  };
  /** One retry on 5xx or network error; 429 → global cooldown; 401/403 → unavailable. 404 → null when allowed. */
  const get = async (path: string, query: Record<string, string | number> = {}, allow404 = false): Promise<unknown | null> => {
    let r = await once(path, query);
    if (!r.ok && (r.status === 0 || r.status >= 500)) r = await once(path, query);
    if (r.ok) return r.json;
    if (r.status === 404 && allow404) return null;
    if (r.status === 429) {
      await store.set(KEYS.cooldown, "1", LIMITS.cooldownSec);
      throw new Stop(503, "upstream_busy", "CoinGecko is busy. Try again in a minute.", LIMITS.cooldownSec);
    }
    if (r.status === 401 || r.status === 403) throw new Stop(503, "unavailable", "The live check is unavailable.");
    throw new Stop(502, "upstream_error", "CoinGecko did not answer as expected. Try again later.");
  };
  return { get, attempts: () => attempts };
}

// ---- the check -----------------------------------------------------------------------------------------------------
export type Status = "dead" | "censored" | "not_followed_48h";

export interface CheckBody {
  kind: "ok" | "no_pools" | "not_launchpad";
  mint: string;
  fetched_at: string;
  calls: number;
  attribution: typeof ATTRIBUTION;
  dexes?: string[];
  launchpad?: string;
  curve?: string;
  pool_created_at?: string;
  age_h?: number;
  graduated?: boolean;
  completed_at?: string | null;
  destination?: string | null;
  extra_pools?: string[];
  pools_without_candles?: string[];
  status?: { value: Status | null; withheld_reasons: string[]; T: number | null; h_star: number | null; revivals: number | null };
  sustained?: { count: number; first: number | null; last: number | null; hours: number[] } | null;
  active_now?: boolean | null;
  last_observed_hour?: number | null;
  reserve?: { curve_usd: number | null; destination_usd: number | null; total_usd: number | null;
    alive_by_reserve: { threshold_usd: number; alive: boolean | null }[]; alive_by_activity: boolean | null };
  position?: Position;
}

export type Position =
  | { available: false; reason: string }
  | { available: true; launchpad: string; at_h: number; S: number | null; ci_low: number | null; ci_high: number | null;
      n_at_risk: number | null; no_data: boolean; beyond_published: boolean; km_generated_at: string; test_sample: boolean;
      /** km.json meta.params.min_at_risk (null when the file lacks it): the "no data" threshold the curve used */
      min_at_risk: number | null };

async function runCheck(mint: string, ctx: CheckContext, store: KvStore): Promise<CheckBody> {
  const up = caller(ctx, store);
  const base = () => ({ mint, fetched_at: new Date(ctx.now()).toISOString(), calls: up.attempts(), attribution: ATTRIBUTION });

  // 1. pools of the token (page 1). 404 and an empty list are the same answer.
  const tp = await up.get(`${S}/tokens/${mint}/pools`, { page: 1, include_inactive_source: "true" }, true);
  const pools = tp === null ? [] : parsePoolList(tp);
  if (!pools.length) return { kind: "no_pools", ...base() };
  // 2. the curve: the token's pool on one of the 6 launchpads (earliest if several)
  const curves = pools.filter((p) => p.base === mint && (LAUNCHPADS as readonly string[]).includes(p.dex ?? ""))
    .sort((a, b) => (a.pool_created_at ?? "").localeCompare(b.pool_created_at ?? ""));
  if (!curves.length) return { kind: "not_launchpad", ...base(), dexes: [...new Set(pools.map((p) => p.dex ?? "unknown"))].sort() };
  const curve0 = curves[0]!;
  // 3. pools/multi of the curve and every other pool: launchpad_details and the current reserves, in the same pass
  const pm = parsePoolList(await up.get(`${S}/pools/multi/${[curve0.address, ...pools.filter((p) => p !== curve0).map((p) => p.address)].join(",")}`));
  const byAddr = new Map(pm.map((p) => [p.address, p]));
  const curve = byAddr.get(curve0.address);
  if (!curve) throw new Stop(502, "upstream_error", "CoinGecko did not return the token's launchpad pool.");
  const ld = curve.launchpad_details;
  const graduated = ld?.completed === true;
  const completedAt = graduated ? ld!.completed_at : null;
  const destination = graduated ? ld!.destination : null;
  const createdAt = curve.pool_created_at ?? curve0.pool_created_at;
  // 4. extra pools (token as base, neither curve nor destination): the pipeline's own rule
  const extras = extraPools(mint, pools, curve.address, destination).map((e) => e.address);
  const withheld: string[] = [];
  if (pools.length >= LIMITS.tpPageSize) withheld.push(`the token has more pools than one page (${LIMITS.tpPageSize}); some were not read`);
  if (graduated && destination && !completedAt) withheld.push("graduated, but CoinGecko gives no completion time");
  if (!createdAt) withheld.push("CoinGecko gives no creation time for the launchpad pool");
  const ohlcvPools = [curve.address, ...(destination ? [destination] : []), ...extras];
  if (ohlcvPools.length > LIMITS.maxOhlcvPools) withheld.push(`the token has ${ohlcvPools.length} pools to read, more than ${LIMITS.maxOhlcvPools} per check`);

  // 5. OHLCV hour, one page per pool (skipped entirely when the status could not be published anyway)
  const candles = new Map<string, Candle[]>();
  const empty: string[] = [];
  let fetchedAtMs: number | null = null;
  if (ohlcvPools.length <= LIMITS.maxOhlcvPools && createdAt) {
    for (const addr of ohlcvPools) {
      fetchedAtMs ??= ctx.now();
      const r = await up.get(`${S}/pools/${addr}/ohlcv/hour`, { limit: LIMITS.ohlcvLimit }, true);
      const list = r === null ? [] : parseOhlcv(r);
      if (!list.length) empty.push(addr);
      if (list.length >= LIMITS.ohlcvLimit) withheld.push(`pool ${addr} has more hourly history than one page (${LIMITS.ohlcvLimit} candles)`);
      candles.set(addr, list);
    }
  }
  const lp = curve.dex ?? curve0.dex!;
  const common = { ...base(), launchpad: lp, curve: curve.address, pool_created_at: createdAt ?? undefined, graduated,
    completed_at: completedAt, destination, extra_pools: extras, pools_without_candles: empty };
  const reserve = reserveOf(curve, destination ? byAddr.get(destination) ?? null : null);

  if (fetchedAtMs === null || !createdAt) {
    return { kind: "ok", ...common, age_h: createdAt ? hoursSince(createdAt, ctx.now()) : undefined,
      status: { value: null, withheld_reasons: withheld, T: null, h_star: null, revivals: null }, sustained: null, active_now: null,
      last_observed_hour: null, reserve: { ...reserve, alive_by_activity: null }, position: { available: false, reason: "no status" } };
  }
  // 6. series + rule: the pipeline's functions, margin 0, fetchedAt = first OHLCV request
  const series = buildSeries({ createdAt, completedAt: destination ? completedAt : null, curve: candles.get(curve.address) ?? [],
    destination: destination && completedAt ? candles.get(destination) ?? [] : null, extras: extras.map((a) => candles.get(a) ?? []),
    fetchedAt: fetchedAtMs / 1000, marginH: 0 });
  const ageH = (fetchedAtMs / 1000 - series.h0) / 3600;
  if (ageH > LIMITS.maxAgeH) withheld.push(`older than ${LIMITS.maxAgeH.toLocaleString("en-US")} h: the rule needs the full hourly history since creation`);
  const sus = sustainedHours(series.volumes, series.lastObservedHour);
  const active = activeNow(sus, series.lastObservedHour);
  const d = withheld.length ? null : deathOf(series.volumes, series.lastObservedHour);
  return {
    kind: "ok", ...common, age_h: Math.floor(ageH),
    status: { value: d?.status ?? null, withheld_reasons: withheld, T: d?.T ?? null, h_star: d?.h_star ?? null, revivals: d?.revivals ?? null },
    // with a withheld status only the last 48 h are reliable: "active now", not the list of hours
    sustained: d ? { count: sus.length, first: sus[0] ?? null, last: sus.at(-1) ?? null, hours: sus } : null,
    active_now: active, last_observed_hour: series.lastObservedHour,
    reserve: { ...reserve, alive_by_activity: d ? d.status === "censored" : null },
    position: d ? positionOf(ctx.km, lp, d.status, d.T) : { available: false, reason: "no status" },
  };
}

const hoursSince = (iso: string, nowMs: number) => Math.floor((nowMs - Date.parse(iso)) / 3.6e6);

function reserveOf(curve: PoolRec, dest: PoolRec | null) {
  const c = curve.reserve_usd, de = dest ? dest.reserve_usd : null;
  const total = c === null && de === null ? null : (c ?? 0) + (de ?? 0);
  return { curve_usd: c, destination_usd: de, total_usd: total,
    alive_by_reserve: RESERVE_THRESHOLDS_USD.map((t) => ({ threshold_usd: t, alive: total === null ? null : t === 0 ? total > 0 : total >= t })) };
}

/** Where T falls on the launchpad's KM curve (main variant of data/findings/km.json); "no data" is kept as such. */
export function positionOf(km: KmFile | null, launchpad: string, status: Status, T: number | null): Position {
  if (!km) return { available: false, reason: "no survival curves published yet" };
  if (status === "not_followed_48h" || T === null) return { available: false, reason: "not followed 48 h yet: fewer than 48 h observed" };
  const lp = km.variants.find((v) => v.main)?.launchpads.find((l) => l.launchpad === launchpad);
  if (!lp) return { available: false, reason: `no survival curve for ${launchpad}` };
  const last = Math.max(...lp.horizons.map((h) => h.horizon_h), ...lp.curve.map((p) => p.t_h));
  const pt = [...lp.curve].reverse().find((p) => p.t_h <= T) ?? null;
  const test_sample = km.meta.params.test_sample === true;
  const min_at_risk = typeof km.meta.params.min_at_risk === "number" ? km.meta.params.min_at_risk : null;
  if (T > last) return { available: true, launchpad, at_h: T, S: null, ci_low: null, ci_high: null, n_at_risk: null, no_data: true,
    beyond_published: true, km_generated_at: km.meta.generated_at, test_sample, min_at_risk };
  return { available: true, launchpad, at_h: T, S: pt?.S ?? null, ci_low: pt?.ci_low ?? null, ci_high: pt?.ci_high ?? null,
    n_at_risk: pt?.n_at_risk ?? null, no_data: !pt || pt.no_data, beyond_published: false, km_generated_at: km.meta.generated_at, test_sample, min_at_risk };
}
