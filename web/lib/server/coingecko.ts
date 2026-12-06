// Server-only CoinGecko access. The key is read from process.env here and nowhere else; it never reaches the client.
import "server-only";

export const CG_BASE = "https://pro-api.coingecko.com/api/v3";

/** The API key, or null in the no-key mode (frozen snapshot). Never log or return it. */
export function apiKey(): string | null {
  const k = process.env.COINGECKO_API_KEY;
  return k && k.trim() ? k : null;
}

/** An upstream answer: the parsed body when 2xx; otherwise ONLY the status (0 = network error or timeout). The error body is
 *  never read, so nothing it says (it could echo a header) can reach a response or a log. */
export type Upstream = { ok: true; json: unknown } | { ok: false; status: number };

export type CgFetch = (path: string, query: Readonly<Record<string, string | number>>) => Promise<Upstream>;

/** GET {CG_BASE}{path}?{query} with the key in the x-cg-pro-api-key header (never in the URL). */
export function cgFetcher(key: string, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000): CgFetch {
  return async (path, query) => {
    const qs = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
    let r: Response;
    try {
      r = await fetchImpl(`${CG_BASE}${path}${qs ? `?${qs}` : ""}`, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json", "x-cg-pro-api-key": key } });
    } catch { return { ok: false, status: 0 }; }
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return { ok: false, status: r.status }; }
    try { return { ok: true, json: await r.json() }; } catch { return { ok: false, status: 0 }; }
  };
}
