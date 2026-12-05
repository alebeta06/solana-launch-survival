// Parsers for the CoinGecko on-chain answers the pipeline uses (shapes as saved in data/raw/spike and in the API reference).
// They never guess: a field that is missing comes back as null.

export const LAUNCHPADS = ["pump-fun", "meteora-dbc", "raydium-launchlab", "letsbonk-fun", "stonkfun", "bags-fm"] as const;
export const NETWORK = "solana";

export interface LaunchpadDetails {
  completed: boolean;
  completed_at: string | null;
  destination: string | null;
  graduation_percentage: number | null;
}

export interface PoolRec {
  address: string;
  dex: string | null;
  base: string | null;
  quote: string | null;
  reserve_usd: number | null;
  pool_created_at: string | null;
  launchpad_details: LaunchpadDetails | null;
}

type Json = Record<string, unknown>;
const strip = (id: unknown) => (typeof id === "string" ? id.replace(/^solana_/, "") : null);
const relId = (p: Json, k: string) => strip(((p.relationships as Json | undefined)?.[k] as Json | undefined)?.data && (((p.relationships as Json)[k] as Json).data as Json).id);
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function parseLaunchpadDetails(v: unknown): LaunchpadDetails | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Json;
  return {
    completed: d.completed === true,
    completed_at: typeof d.completed_at === "string" ? d.completed_at : null,
    destination: typeof d.migrated_destination_pool_address === "string" ? d.migrated_destination_pool_address : null,
    graduation_percentage: num(d.graduation_percentage),
  };
}

export function parsePool(p: Json): PoolRec {
  const a = (p.attributes ?? {}) as Json;
  const address = typeof a.address === "string" ? a.address : strip(p.id);
  if (!address) throw new Error("pool without address");
  return {
    address,
    dex: relId(p, "dex"),
    base: relId(p, "base_token"),
    quote: relId(p, "quote_token"),
    reserve_usd: num(a.reserve_in_usd),
    pool_created_at: typeof a.pool_created_at === "string" ? a.pool_created_at : null,
    launchpad_details: parseLaunchpadDetails(a.launchpad_details),
  };
}

/** pools/multi, tokens/{mint}/pools, pools/{addr}: `data` is a list (or one object). */
export function parsePoolList(json: unknown): PoolRec[] {
  const d = (json as Json | null)?.data;
  if (d === undefined || d === null) return [];
  return (Array.isArray(d) ? d : [d]).map((p) => parsePool(p as Json));
}

export interface TokenMultiRec {
  mint: string;
  top_pool_ids: string[];
  /** The top pools as found in `included` (pools missing from `included` are absent here, but listed in top_pool_ids). */
  pools: PoolRec[];
  launchpad_details: LaunchpadDetails | null;
}

/** tokens/multi/{addresses}?include=top_pools. Tokens the API could not resolve are simply absent. */
export function parseTokensMulti(json: unknown): Map<string, TokenMultiRec> {
  const j = (json ?? {}) as Json;
  const included = new Map<string, PoolRec>();
  for (const x of (j.included as Json[] | undefined) ?? []) if (x.type === "pool") { const p = parsePool(x); included.set(p.address, p); }
  const out = new Map<string, TokenMultiRec>();
  for (const t of (j.data as Json[] | undefined) ?? []) {
    const a = (t.attributes ?? {}) as Json;
    const mint = typeof a.address === "string" ? a.address : strip(t.id);
    if (!mint) continue;
    const ids = ((((t.relationships as Json | undefined)?.top_pools as Json | undefined)?.data as Json[] | undefined) ?? []).map((r) => strip(r.id)!).filter(Boolean);
    out.set(mint, { mint, top_pool_ids: ids, pools: ids.map((id) => included.get(id)).filter((p): p is PoolRec => !!p), launchpad_details: parseLaunchpadDetails(a.launchpad_details) });
  }
  return out;
}

/** OHLCV: data.attributes.ohlcv_list = [[ts, o, h, l, c, volume], …]. */
export function parseOhlcv(json: unknown): number[][] {
  const l = (((json as Json | null)?.data as Json | undefined)?.attributes as Json | undefined)?.ohlcv_list;
  if (!Array.isArray(l)) throw new Error("OHLCV answer without data.attributes.ohlcv_list");
  return l as number[][];
}

/**
 * Extra pools of a token: the token is the BASE, and the pool is neither its launchpad curve nor its graduation destination.
 * `baseOf` resolves the base token of a pool whose own record does not say (e.g. a tokens/multi pool missing from `included`).
 */
export function extraPools(mint: string, pools: readonly PoolRec[], curve: string, destination: string | null, baseOf?: (address: string) => string | null): { address: string; base_known: boolean }[] {
  const out = new Map<string, { address: string; base_known: boolean }>();
  for (const p of pools) {
    if (p.address === curve || p.address === destination) continue;
    const base = p.base ?? baseOf?.(p.address) ?? null;
    if (base === null) out.set(p.address, { address: p.address, base_known: false });
    else if (base === mint) out.set(p.address, { address: p.address, base_known: true });
  }
  return [...out.values()];
}
