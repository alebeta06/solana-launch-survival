// Spike (c), set B: 10 random pump-fun pools from the edge of megafilter's dense zone (~7 days old).
// Today: pool + OHLCV hour; the list is saved to data/raw/spike/c/boundary-pools.json so the same
// pools can be re-queried later, after megafilter has pruned them (NOT done by this script).
// Usage: tsx scripts/spike/c-boundary.ts [hourMin=162] [hourMax=168]
import fs from "node:fs";
import { randomInt } from "node:crypto";
import { createClient } from "../lib/cg.js";

const OUT = "data/raw/spike/c/boundary-pools.json";
if (fs.existsSync(OUT)) throw new Error(`${OUT} already exists; not overwriting`);
const hourMin = Number(process.argv[2] ?? 162), hourMax = Number(process.argv[3] ?? 168);
const MF = "/onchain/pools/megafilter";
const baseQ = { networks: "solana", dexes: "pump-fun", sort: "pool_created_at_desc",
  pool_created_hour_min: hourMin, pool_created_hour_max: hourMax };
const iso = (s: number) => new Date(s * 1000).toISOString().replace(".000", "");

const client = createClient();
const evidence: { label: string; pathQuery: string; rawFile: string }[] = [];
async function mf(page: number) {
  const ev = await client.getWithEvidence<any>(MF, { ...baseQ, page }, "c");
  evidence.push({ label: `megafilter page ${page}`, pathQuery: ev.pathQuery, rawFile: ev.rawFile });
  console.log(`page ${page}: n=${ev.data.data.length}`);
  return ev;
}
try {
  // 1) Number of pages in the window: probes x10, then bisection.
  let lo = 0, hi = 0;
  for (const p of [1, 10, 100, 1000]) {
    if ((await mf(p)).data.data.length > 0) lo = p; else { hi = p; break; }
  }
  if (!lo || !hi) throw new Error(`could not bracket page count (lo=${lo}, hi=${hi})`);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if ((await mf(mid)).data.data.length > 0) lo = mid; else hi = mid;
  }
  // 2) Random page in [1, lo], then 10 random pools from it.
  const page = randomInt(1, lo + 1);
  const pg = await mf(page);
  const pool: any[] = [...pg.data.data];
  const chosen: any[] = [];
  while (chosen.length < 10 && pool.length) chosen.push(pool.splice(randomInt(0, pool.length), 1)[0]);
  // 3) Today: pool endpoint + OHLCV hour for each.
  const pools = [];
  for (const p of chosen) {
    const addr = p.attributes.address as string;
    const pe = await client.getWithEvidence<any>(`/onchain/networks/solana/pools/${addr}`, {}, "c");
    const oe = await client.getWithEvidence<any>(`/onchain/networks/solana/pools/${addr}/ohlcv/hour`, { limit: 1000 }, "c");
    const a = pe.data.data.attributes;
    const list: number[][] = oe.data.data.attributes.ohlcv_list;
    const ts = list.map((c) => c[0]!).sort((x, y) => x - y);
    const r = {
      pool_id: p.id, address: addr, name: p.attributes.name, pool_created_at: p.attributes.pool_created_at,
      today: {
        pool: { pathQuery: pe.pathQuery, rawFile: pe.rawFile, reserve_in_usd: a.reserve_in_usd,
                volume_h24: a.volume_usd?.h24, tx_h24: a.transactions?.h24, launchpad_details: a.launchpad_details ?? null },
        ohlcv_hour: { pathQuery: oe.pathQuery, rawFile: oe.rawFile, candles: list.length,
                      first: ts.length ? iso(ts[0]!) : null, last: ts.length ? iso(ts.at(-1)!) : null },
      },
    };
    pools.push(r);
    console.log(`${addr} created=${r.pool_created_at} res=${a.reserve_in_usd} vol24=${a.volume_usd?.h24} ` +
      `grad=${a.launchpad_details?.completed} candles=${list.length} ${r.today.ohlcv_hour.first}..${r.today.ohlcv_hour.last}`);
  }
  fs.writeFileSync(OUT, JSON.stringify({
    generated_at: new Date().toISOString(),
    purpose: "re-query later (after megafilter prunes them); decided by the user",
    window: { pool_created_hour_min: hourMin, pool_created_hour_max: hourMax },
    pages_in_window: lo, random_page: page, random_page_rawFile: pg.rawFile,
    selection: "page uniform in [1, pages_in_window] and 10 pools uniform without replacement (node:crypto randomInt)",
    pools, megafilter_evidence: evidence,
  }, null, 2));
  console.log(`pages_in_window=${lo} random_page=${page} saved ${OUT}`);
} finally {
  client.close();
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
