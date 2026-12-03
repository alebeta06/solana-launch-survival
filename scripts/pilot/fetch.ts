// Pilot download: (1) pools/multi (≤50/call) for the 300 curves → launchpad_details;
// (2) OHLCV hour (limit=1000, token=<mint>) for each curve and for each graduated token's destination.
// No /tokens/{mint}/pools (pilot limitation). Raw files: data/raw/spike/pilot/; index: data/raw/pilot/index-*.json.
// Usage: tsx scripts/pilot/fetch.ts
import fs from "node:fs";
import { createClient } from "../lib/cg.js";

const P = JSON.parse(fs.readFileSync("data/raw/pilot/pilot-tokens.json", "utf8"));
const N = "/onchain/networks/solana";
const client = createClient();
const index: any[] = [];
const started = new Date().toISOString();

async function get(kind: string, key: string, endpoint: string, query: Record<string, string | number>) {
  try {
    const ev = await client.getWithEvidence<any>(endpoint, query, "pilot");
    index.push({ kind, key, status: 200, pathQuery: ev.pathQuery, rawFile: ev.rawFile });
    return ev.data;
  } catch (e: any) {
    if (typeof e?.status !== "number") throw e; // budget/auth/lock/429-stop: abort
    index.push({ kind, key, status: e.status, error: String(e.message).slice(0, 300) });
    console.log(`  ${kind} ${key} → ${e.status}`);
    return null;
  }
}

try {
  const curves: string[] = P.tokens.map((t: any) => t.pool_address);
  const lp = new Map<string, any>();
  for (let i = 0; i < curves.length; i += 50) {
    const d = await get("multi", `batch${i / 50}`, `${N}/pools/multi/${curves.slice(i, i + 50).join(",")}`, {});
    for (const p of d?.data ?? []) lp.set(p.attributes.address, p.attributes.launchpad_details ?? null);
  }
  const dests = P.tokens.filter((t: any) => lp.get(t.pool_address)?.completed && lp.get(t.pool_address)?.migrated_destination_pool_address);
  console.log(`multi: ${lp.size}/${curves.length} returned; graduated with destination: ${dests.length}; ` +
    `OHLCV calls to make: ${curves.length + dests.length}`);
  for (const t of P.tokens)
    await get("ohlcv_curve", t.pool_address, `${N}/pools/${t.pool_address}/ohlcv/hour`, { limit: 1000, token: t.base_token_mint });
  for (const t of dests) {
    const dest = lp.get(t.pool_address).migrated_destination_pool_address;
    await get("ohlcv_dest", dest, `${N}/pools/${dest}/ohlcv/hour`, { limit: 1000, token: t.base_token_mint });
  }
} finally {
  const out = `data/raw/pilot/index-${started.replace(/[:.]/g, "-")}.json`;
  fs.writeFileSync(out, JSON.stringify({ started_at: started, finished_at: new Date().toISOString(), requests: index }, null, 2));
  client.close();
  console.log(`saved ${out}; statuses ${JSON.stringify(index.reduce((m, x) => ((m[x.status] = (m[x.status] ?? 0) + 1), m), {}))}`);
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
