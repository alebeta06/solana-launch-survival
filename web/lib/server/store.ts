// Shared counters and cache for /api/check (docs/check-plan.md § 3). One small interface; the only production
// implementation is Upstash Redis over its REST API (no SDK, no new dependency). Without the Upstash variables there is NO
// store and /api/check answers 503 (fail-closed): it never falls back to memory, whose counters would be per instance.
// The in-memory fake lives in web/tests/ and is for tests only.
import "server-only";

export interface KvStore {
  /** INCR key. With ttlSec, the key is created with that expiry (fixed window); null = no expiry (running total). */
  incr(key: string, ttlSec: number | null): Promise<number>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
}

/** Any store failure. Its message never carries the URL or the token. */
export class StoreError extends Error { override name = "StoreError"; }

type Env = Record<string, string | undefined>;

/** Upstash variables: UPSTASH_REDIS_REST_* or the KV_REST_API_* names set by the Vercel Marketplace integration. */
export function upstashFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): KvStore | null {
  const url = (env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL ?? "").trim();
  const token = (env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN ?? "").trim();
  if (!url || !token) return null;
  return upstashStore(url.replace(/\/+$/, ""), token, fetchImpl);
}

export function upstashStore(url: string, token: string, fetchImpl: typeof fetch, timeoutMs = 3000): KvStore {
  /** Commands as one transaction (POST /multi-exec): all or nothing, results in order. */
  async function tx(cmds: (string | number)[][]): Promise<unknown[]> {
    let r: Response;
    try {
      r = await fetchImpl(`${url}/multi-exec`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(cmds) });
    } catch { throw new StoreError("store unreachable"); }
    if (!r.ok) throw new StoreError(`store HTTP ${r.status}`);
    const j: unknown = await r.json().catch(() => null);
    if (!Array.isArray(j) || j.length !== cmds.length) throw new StoreError("store: unexpected answer");
    return j.map((x) => {
      if (!x || typeof x !== "object" || "error" in x) throw new StoreError("store: command failed");
      return (x as { result: unknown }).result;
    });
  }
  return {
    async incr(key, ttlSec) {
      const res = await tx(ttlSec === null ? [["INCR", key]] : [["SET", key, "0", "EX", ttlSec, "NX"], ["INCR", key]]);
      const n = Number(res.at(-1));
      if (!Number.isInteger(n)) throw new StoreError("store: INCR did not return an integer");
      return n;
    },
    async get(key) {
      const [v] = await tx([["GET", key]]);
      return typeof v === "string" ? v : null;
    },
    async set(key, value, ttlSec) { await tx([["SET", key, value, "EX", ttlSec]]); },
  };
}
