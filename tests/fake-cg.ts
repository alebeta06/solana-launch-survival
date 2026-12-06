// A small simulated CoinGecko (on-chain endpoints the pipeline uses), shared by the pipeline tests.
import type { PopulationRow } from "../scripts/pipeline/lib/population.js";
import { reply } from "./helpers.js";

/** Start of an hour (OHLCV hour candles are aligned to the hour). */
export const T_FAKE = 1_789_999_200;
export const LPS = ["pump-fun", "meteora-dbc", "raydium-launchlab", "letsbonk-fun", "stonkfun", "bags-fm"];
// ---------------------------------------------------------------------------------------
// token i: mint Mi, curve Ci; graduated if i % 3 == 0 (destination Di); extra base pool Xi if i % 5 == 0;
// a pool Qi where Mi is the QUOTE (must never count as extra); token 7 has 23 pools (tokens/{mint}/pools page 2);
// pool C11 has 1000 candles (OHLCV page 2); OHLCV day: extra pool Xi has volume only if i % 10 == 0.
export const isGrad = (i: number) => i % 3 === 0;
export const pool = (address: string, base: string, dex: string, lp?: object) => ({
  id: `solana_${address}`, type: "pool",
  attributes: { address, reserve_in_usd: "10", pool_created_at: "2026-12-01T00:00:00Z", launchpad_details: lp ?? null },
  relationships: { base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: "solana_SOL" } }, dex: { data: { id: dex } } },
});
/** ghost: token whose tokens/multi lists a pool "Z<i>" that is neither in `included` nor in tokens/{mint}/pools (base unknown). */
export function world(n: number, opts: { tmTruncated?: boolean; ghost?: number } = {}) {
  const lpOf = (i: number) => LPS[i % LPS.length]!;
  const poolsOf = (i: number) => {
    const ps = [pool(`C${i}`, `M${i}`, lpOf(i), { completed: isGrad(i), completed_at: isGrad(i) ? "2026-12-01T01:00:00Z" : null, migrated_destination_pool_address: isGrad(i) ? `D${i}` : null, graduation_percentage: isGrad(i) ? 100 : 40 })];
    if (isGrad(i)) ps.push(pool(`D${i}`, `M${i}`, "pumpswap"));
    if (i % 5 === 0) ps.push(pool(`X${i}`, `M${i}`, "raydium"));
    ps.push({ ...pool(`Q${i}`, `OTHER${i}`, "pump-fun"), relationships: { ...pool(`Q${i}`, `OTHER${i}`, "pump-fun").relationships, quote_token: { data: { id: `solana_M${i}` } } } });
    if (i === 7) for (let k = 0; k < 21; k++) ps.push(pool(`Q7_${k}`, `OTHER7_${k}`, "pump-fun"));
    return ps;
  };
  const byAddr = new Map<string, object>();
  for (let i = 0; i < n; i++) for (const p of poolsOf(i)) byAddr.set((p as { attributes: { address: string } }).attributes.address, p);
  const rows: PopulationRow[] = Array.from({ length: n }, (_, i) => ({
    mint: `M${i}`, pool_address: `C${i}`, launchpad: lpOf(i), cohort: "2026-12-02", capture_file: "x", pool_created_at: "2026-12-01T00:00:00Z",
    captured_at: "2026-12-02T00:00:00Z", age_at_capture_h: 24, page: null, cluster: null, sampling_fraction: 1, weight: 1,
  }));
  const urls: { url: string; status: number }[] = [];
  let failOn: RegExp | null = null;
  const fetchImpl = (async (url: string) => {
    const u = new URL(url);
    const p = u.pathname.replace(/^.*\/onchain\/networks\/solana/, "");
    const status = failOn?.test(p) ? 500 : 200;
    urls.push({ url: p + u.search, status });
    if (status !== 200) return reply(status, "boom");
    let m: RegExpMatchArray | null;
    if ((m = p.match(/^\/pools\/multi\/(.+)$/))) return reply(200, { data: m[1]!.split(",").map((a) => byAddr.get(a)).filter(Boolean) });
    if ((m = p.match(/^\/tokens\/multi\/(.+)$/))) {
      const mints = m[1]!.split(",");
      const data = mints.map((mint) => {
        const i = Number(mint.slice(1));
        const all = poolsOf(i);
        const top = opts.tmTruncated ? [all.find((q) => q.attributes.address === (isGrad(i) ? `D${i}` : `C${i}`))!] : all;
        const ids = top.map((q) => ({ id: q.id, type: "pool" })).concat(i === opts.ghost ? [{ id: `solana_Z${i}`, type: "pool" }] : []);
        return { id: `solana_${mint}`, type: "token", attributes: { address: mint, launchpad_details: null }, relationships: { top_pools: { data: ids } } };
      });
      const included = mints.flatMap((mint) => poolsOf(Number(mint.slice(1))));
      return reply(200, { data, included });
    }
    if ((m = p.match(/^\/tokens\/([^/]+)\/pools$/))) {
      const all = poolsOf(Number(m[1]!.slice(1))), page = Number(u.searchParams.get("page") ?? 1);
      return reply(200, { data: all.slice((page - 1) * 20, page * 20) });
    }
    if ((m = p.match(/^\/pools\/([^/]+)\/ohlcv\/hour$/))) {
      const before = u.searchParams.get("before_timestamp");
      if (m[1] === "C11" && !before) return reply(200, { data: { attributes: { ohlcv_list: Array.from({ length: 1000 }, (_, k) => [T_FAKE + (k + 3) * 3600, 1, 1, 1, 1, 2]) } } });
      if (m[1] === "C11") return reply(200, { data: { attributes: { ohlcv_list: [0, 1, 2].map((k) => [T_FAKE + k * 3600, 1, 1, 1, 1, 2]) } } });
      return reply(200, { data: { attributes: { ohlcv_list: [[T_FAKE, 1, 1, 1, 1, 5], [T_FAKE + 3600, 1, 1, 1, 1, 7]] } } });
    }
    if ((m = p.match(/^\/pools\/([^/]+)\/ohlcv\/day$/))) {
      const i = Number(m[1]!.replace(/^[A-Z]+/, "").split("_")[0]);
      return reply(200, { data: { attributes: { ohlcv_list: [[T_FAKE, 1, 1, 1, 1, m[1]!.startsWith("X") && i % 10 === 0 ? 9 : 0]] } } });
    }
    if ((m = p.match(/^\/tokens\/([^/]+)\/info$/))) return reply(200, { data: { attributes: { address: m[1] } } });
    throw new Error(`unexpected URL ${p}`);
  }) as typeof fetch;
  return { rows, fetchImpl, urls, setFail: (r: RegExp | null) => (failOn = r) };
}

