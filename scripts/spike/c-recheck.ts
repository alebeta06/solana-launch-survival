// Spike (c), set B re-check, two phases (run separately; phase "pools" only after "mf" says pruned):
//   mf    — ≤5 megafilter calls on the creation-minute window of set B; are the 10 ids still listed?
//   pools — P(addr) + OH(addr, hour, limit=1000) for the 10 pools; compare with boundary-pools.json.
// Usage: tsx scripts/spike/c-recheck.ts mf [fromISO toISO] [maxPages=5] | pools
import fs from "node:fs";
import { createClient } from "../lib/cg.js";

const B = JSON.parse(fs.readFileSync("data/raw/spike/c/boundary-pools.json", "utf8"));
const ids = new Set<string>(B.pools.map((p: any) => p.address));
const phase = process.argv[2];
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const iso = (s: number) => new Date(s * 1000).toISOString().replace(".000", "");
const client = createClient();

try {
  if (phase === "mf") {
    // Window = creation minute 01:03–01:04Z inclusive → [01:03:00, 01:05:00), as pool ages in hours.
    const now = Date.now();
    const from = Date.parse(process.argv[3] ?? "2026-11-26T01:03:00Z");
    const to = Date.parse(process.argv[4] ?? "2026-11-26T01:05:00Z");
    const maxPages = Number(process.argv[5] ?? 5);
    const hMin = Math.floor(((now - to) / 3.6e6) * 1e4) / 1e4;   // youngest edge, rounded outward
    const hMax = Math.ceil(((now - from) / 3.6e6) * 1e4) / 1e4;  // oldest edge, rounded outward
    const q = { networks: "solana", dexes: "pump-fun", sort: "pool_created_at_desc",
      pool_created_hour_min: hMin, pool_created_hour_max: hMax };
    const pages = [];
    let found: string[] = [], ended = false, outside = 0;
    for (let page = 1; page <= maxPages; page++) {
      const ev = await client.getWithEvidence<any>("/onchain/pools/megafilter", { ...q, page }, "c");
      const rows: any[] = ev.data.data;
      const created = rows.map((r) => r.attributes.pool_created_at as string).sort();
      const out = created.filter((c) => Date.parse(c) < from - 60e3 || Date.parse(c) >= to + 60e3).length;
      outside += out;
      const hit = rows.map((r) => r.attributes.address as string).filter((a) => ids.has(a));
      found.push(...hit);
      pages.push({ page, pathQuery: ev.pathQuery, rawFile: ev.rawFile, n: rows.length,
        first_created: created[0] ?? null, last_created: created.at(-1) ?? null, outside_window: out, hits: hit });
      console.log(`page ${page}: n=${rows.length} ${created[0] ?? "-"}..${created.at(-1) ?? "-"} outside=${out} hits=${hit.length}`);
      if (rows.length < 20) { ended = true; break; }
    }
    const verdict = found.length ? "STILL_LISTED" : !ended ? "INCONCLUSIVE_NOT_EXHAUSTED"
      : outside ? "INCONCLUSIVE_FILTER_NOT_RESPECTED" : "PRUNED";
    const out = `data/raw/spike/c/recheck-mf-${stamp}.json`;
    fs.writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(),
      window: { minute_from: iso(from / 1000), minute_to_exclusive: iso(to / 1000), pool_created_hour_min: hMin,
        pool_created_hour_max: hMax }, pages, found, verdict }, null, 2));
    console.log(`verdict=${verdict} found=${found.length} saved ${out}`);
  } else if (phase === "pools") {
    const res = [];
    for (const p of B.pools) {
      const row: any = { address: p.address, yesterday: {
        reserve_in_usd: p.today.pool.reserve_in_usd, candles: p.today.ohlcv_hour.candles,
        first: p.today.ohlcv_hour.first, last: p.today.ohlcv_hour.last } };
      for (const [k, ep, query] of [["pool", `/onchain/networks/solana/pools/${p.address}`, {}],
        ["ohlcv_hour", `/onchain/networks/solana/pools/${p.address}/ohlcv/hour`, { limit: 1000 }]] as const) {
        try {
          const ev = await client.getWithEvidence<any>(ep, query, "c");
          row[k] = { status: 200, pathQuery: ev.pathQuery, rawFile: ev.rawFile };
          const a = ev.data.data.attributes;
          if (k === "pool") Object.assign(row[k], { reserve_in_usd: a.reserve_in_usd, volume_h24: a.volume_usd?.h24,
            tx_h24: a.transactions?.h24, launchpad_details: a.launchpad_details ?? null });
          else {
            const ts = (a.ohlcv_list as number[][]).map((c) => c[0]!).sort((x, y) => x - y);
            Object.assign(row[k], { candles: ts.length, first: ts.length ? iso(ts[0]!) : null,
              last: ts.length ? iso(ts.at(-1)!) : null });
          }
        } catch (e: any) {
          if (typeof e?.status !== "number") throw e;   // budget/auth/lock errors: stop
          row[k] = { status: e.status, error: e.message };
        }
      }
      res.push(row);
      console.log(`${p.address} pool=${row.pool.status} res ${row.yesterday.reserve_in_usd}→${row.pool.reserve_in_usd} ` +
        `vol24=${row.pool.volume_h24} oh=${row.ohlcv_hour.status} candles ${row.yesterday.candles}→${row.ohlcv_hour.candles} ` +
        `last ${row.yesterday.last}→${row.ohlcv_hour.last}`);
    }
    const out = `data/raw/spike/c/recheck-pools-${stamp}.json`;
    fs.writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), pools: res }, null, 2));
    console.log(`saved ${out}`);
  } else throw new Error("usage: c-recheck.ts mf|pools");
} finally {
  client.close();
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
