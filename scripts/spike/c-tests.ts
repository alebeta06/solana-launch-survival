// Spike (c): two OHLCV behaviour tests on one graduated destination pool (set A, 9F8f… → damm-v2).
import { createClient } from "../lib/cg.js";

const POOL = "3GyzhWCPYooCys5QuVtVCsLBPNp7BQ4mQygT9ffCd3QU";
const P = `/onchain/networks/solana/pools/${POOL}/ohlcv`;
const iso = (s: number) => new Date(s * 1000).toISOString().replace(".000", "");
const client = createClient();
try {
  for (const [tf, q] of [
    ["hour", { limit: 1000, before_timestamp: 1793786399 }], // 1s before the only hour candle returned without it (2026-11-04T10:00Z)
    ["day", { limit: 1000, include_empty_intervals: "true" }],
  ] as const) {
    const ev = await client.getWithEvidence<any>(`${P}/${tf}`, q, "c");
    const list: number[][] = ev.data.data.attributes.ohlcv_list;
    const ts = list.map((c) => c[0]!).sort((a, b) => a - b);
    console.log(`${ev.pathQuery}\n  candles=${list.length} first=${ts.length ? iso(ts[0]!) : "-"} last=${ts.length ? iso(ts.at(-1)!) : "-"} ` +
      `zero_volume=${list.filter((c) => Number(c[5]) === 0).length}  ${ev.rawFile}`);
  }
} finally {
  client.close();
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
