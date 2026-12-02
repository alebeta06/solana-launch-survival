// Spike (c), set A: 17 Meteora DBC tokens launched 2026-09-26 (from a recording of another
// project, parsed offline). Do pools megafilter no longer lists still answer by address?
// Usage: tsx scripts/spike/c-old.ts <setA.txt>   (lines: "<mint> <pool>", create then graduation order)
import fs from "node:fs";
import path from "node:path";
import { createClient, HttpError } from "../lib/cg.js";

const N = "/onchain/networks/solana";
const lines = fs.readFileSync(process.argv[2]!, "utf8").trim().split("\n").map((l) => l.split(" ") as [string, string]);
// The recording lists 17 token_create (mint, curve pool) and then 17 graduation (mint, destination pool).
const curve = new Map<string, string>(), dest = new Map<string, string>();
for (const [m, p] of lines) (curve.has(m) ? dest : curve).set(m, p);
const mints = [...curve.keys()];
if (mints.length !== 17 || dest.size !== 17) throw new Error(`expected 17+17, got ${mints.length}+${dest.size}`);
const FIVE = mints.slice(0, 5); // first 5 by launch time (file order)

const client = createClient();
const log: unknown[] = [];
async function call(label: string, endpoint: string, query: Record<string, string | number> = {}) {
  try {
    const ev = await client.getWithEvidence<any>(endpoint, query, "c");
    log.push({ label, pathQuery: ev.pathQuery, rawFile: ev.rawFile, status: 200 });
    return { ok: true as const, data: ev.data, rawFile: ev.rawFile, pathQuery: ev.pathQuery };
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    const pathQuery = JSON.parse(fs.readFileSync(client.ledgerPath, "utf8").trim().split("\n").at(-1)!).path;
    log.push({ label, pathQuery, rawFile: null, status: e.status, body: e.body });
    console.log(`  ${label}: HTTP ${e.status} ${e.body.slice(0, 200)}`);
    return { ok: false as const, status: e.status, body: e.body, pathQuery };
  }
}
const iso = (s: number) => new Date(s * 1000).toISOString().replace(".000", "");
function ohlcvSummary(d: any) {
  const list: number[][] = d?.data?.attributes?.ohlcv_list ?? [];
  const ts = list.map((c) => c[0]!).sort((a, b) => a - b);
  return { candles: list.length, first: ts.length ? iso(ts[0]!) : null, last: ts.length ? iso(ts.at(-1)!) : null,
           zero_volume: list.filter((c) => Number(c[5]) === 0).length };
}

const out: Record<string, any> = {};
let inactiveRetries = 0;
try {
  for (const m of mints) {
    const r: any = (out[m] = { curve_pool: curve.get(m), dest_pool: dest.get(m) });
    const tp = await call(`token_pools ${m}`, `${N}/tokens/${m}/pools`);
    if (tp.ok) {
      r.token_pools = { rawFile: tp.rawFile, pools: tp.data.data.map((p: any) => ({ id: p.id,
        dex: p.relationships?.dex?.data?.id, created: p.attributes.pool_created_at,
        reserve_in_usd: p.attributes.reserve_in_usd, vol24: p.attributes.volume_usd?.h24 })) };
      if (tp.data.data.length === 0 && inactiveRetries < 3) {
        inactiveRetries++;
        const tp2 = await call(`token_pools_inactive ${m}`, `${N}/tokens/${m}/pools`, { include_inactive_source: "true" });
        if (tp2.ok) r.token_pools_inactive = { rawFile: tp2.rawFile, n: tp2.data.data.length };
      }
    } else r.token_pools = { status: tp.status, body: tp.body };
    const pool = await call(`pool ${curve.get(m)}`, `${N}/pools/${curve.get(m)}`);
    r.curve_pool_data = pool.ok ? { rawFile: pool.rawFile, attributes: pool.data.data?.attributes,
      dex: pool.data.data?.relationships?.dex?.data?.id } : { status: pool.status, body: pool.body };
    for (const tf of ["day", "hour"] as const) {
      const o = await call(`ohlcv_${tf} curve ${m}`, `${N}/pools/${curve.get(m)}/ohlcv/${tf}`, { limit: 1000 });
      r[`curve_ohlcv_${tf}`] = o.ok ? { rawFile: o.rawFile, ...ohlcvSummary(o.data) } : { status: o.status, body: o.body };
    }
    console.log(`${m}: token_pools=${r.token_pools.pools?.length ?? r.token_pools.status} pool=${pool.ok ? "ok" : pool.status} ` +
      `day=${JSON.stringify(r.curve_ohlcv_day)} hour=${JSON.stringify({ ...r.curve_ohlcv_hour, rawFile: undefined })}`);
  }
  // Destination pools of all 17 in one multi call.
  const multi = await call("pools_multi dest", `${N}/pools/multi/${[...dest.values()].join(",")}`);
  out._dest_multi = multi.ok ? { rawFile: multi.rawFile, returned: multi.data.data.length,
    ids: multi.data.data.map((p: any) => p.id) } : { status: multi.status, body: multi.body };
  console.log("dest multi:", JSON.stringify({ ...out._dest_multi, ids: undefined }));
  for (const m of FIVE) {
    for (const tf of ["day", "hour"] as const) {
      const o = await call(`ohlcv_${tf} dest ${m}`, `${N}/pools/${dest.get(m)}/ohlcv/${tf}`, { limit: 1000 });
      out[m][`dest_ohlcv_${tf}`] = o.ok ? { rawFile: o.rawFile, ...ohlcvSummary(o.data) } : { status: o.status, body: o.body };
    }
    const ti = await call(`token_info ${m}`, `${N}/tokens/${m}/info`);
    out[m].token_info = ti.ok ? { rawFile: ti.rawFile, attributes: ti.data.data?.attributes } : { status: ti.status, body: ti.body };
    console.log(`${m} dest: day=${JSON.stringify({ ...out[m].dest_ohlcv_day, rawFile: undefined })} hour=${JSON.stringify({ ...out[m].dest_ohlcv_hour, rawFile: undefined })} info=${ti.ok ? "ok" : ti.status}`);
  }
  // Behaviour tests on the first token's curve pool: default limit, empty intervals, before_timestamp paging.
  const p0 = curve.get(mints[0]!)!;
  const t1 = await call("test day default limit", `${N}/pools/${p0}/ohlcv/day`);
  const t2 = await call("test hour include_empty_intervals", `${N}/pools/${p0}/ohlcv/hour`, { limit: 1000, include_empty_intervals: "true" });
  out._tests = { day_default_limit: t1.ok ? { rawFile: t1.rawFile, ...ohlcvSummary(t1.data) } : t1,
                 hour_empty_intervals: t2.ok ? { rawFile: t2.rawFile, ...ohlcvSummary(t2.data) } : t2 };
  if (t2.ok) {
    const oldest = Math.min(...(t2.data.data.attributes.ohlcv_list as number[][]).map((c) => c[0]!));
    const t3 = await call("test hour empty+before_timestamp", `${N}/pools/${p0}/ohlcv/hour`,
      { limit: 1000, include_empty_intervals: "true", before_timestamp: oldest - 1 });
    out._tests.hour_empty_before = t3.ok ? { rawFile: t3.rawFile, before_timestamp: oldest - 1, ...ohlcvSummary(t3.data) } : t3;
  }
  const launch = Date.parse("2026-09-26T13:28:18Z") / 1000; // first token's launch (recording)
  const t4 = await call("test hour before_timestamp=launch+6h", `${N}/pools/${p0}/ohlcv/hour`, { limit: 1000, before_timestamp: launch + 6 * 3600 });
  out._tests.hour_before_launch6h = t4.ok ? { rawFile: t4.rawFile, ...ohlcvSummary(t4.data) } : t4;
  console.log("tests:", JSON.stringify(out._tests, (k, v) => (k === "rawFile" ? undefined : v)));
} finally {
  client.close();
  const file = path.join("data/raw/spike/c", `setA-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ generated_at: new Date().toISOString(), five: FIVE, results: out, calls: log }, null, 2));
  console.log("results:", file, "| ledger usage:", JSON.stringify(client.usage()));
}
