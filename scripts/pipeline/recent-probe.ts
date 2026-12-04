// Recent-indexing probe (scope pipeline, question "stability"): are RECENT trades indexed late in the hourly OHLCV?
//   tsx scripts/pipeline/recent-probe.ts sample <snapshot.jsonl>  -> draw 5 pump-fun + 5 other pools created in the last 2 h
//                                                                    (node:crypto), saved to recent-pools.json. No network.
//   tsx scripts/pipeline/recent-probe.ts fetch                     -> OH(addr, hour, limit=1000) for the saved list
//                                                                    (10 calls); index in data/raw/pipeline/stability/.
// Day 0 = the fetch right after the draw; the next day the same `fetch` is run again and compared with day 0.
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { createClient, PIPELINE_SCOPE } from "../lib/cg.js";

const LIST = "data/raw/pipeline/stability/recent-pools.json";
const N_PER_GROUP = 5, RECENT_MS = 2 * 3.6e6;
const [cmd, snap] = process.argv.slice(2);

function draw<T>(xs: T[], k: number): T[] {
  const a = [...xs];
  if (a.length < k) throw new Error(`only ${a.length} candidates for ${k}`);
  for (let i = 0; i < k; i++) { const j = randomInt(i, a.length); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a.slice(0, k);
}

if (cmd === "sample") {
  if (!snap) throw new Error("usage: recent-probe.ts sample <snapshot.jsonl>");
  if (fs.existsSync(LIST)) throw new Error(`${LIST} exists`);
  const drawnAt = Date.now(), since = drawnAt - RECENT_MS;
  const rows = fs.readFileSync(snap, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    .filter((r) => Date.parse(r.pool_created_at) >= since);
  const pump = rows.filter((r) => r.dex === "pump-fun"), rest = rows.filter((r) => r.dex !== "pump-fun");
  const pick = (r: any) => ({ pool_address: r.pool_address, base_token_mint: r.base_token_mint, dex: r.dex,
    pool_created_at: r.pool_created_at, captured_at: r.captured_at });
  const pools = [...draw(pump, N_PER_GROUP), ...draw(rest, N_PER_GROUP)].map(pick);
  fs.mkdirSync(path.dirname(LIST), { recursive: true });
  fs.writeFileSync(LIST, JSON.stringify({ drawn_at: new Date(drawnAt).toISOString(), frame: snap,
    frame_rule: `pool_created_at >= drawn_at - 2 h (${new Date(since).toISOString()})`, rng: "node:crypto randomInt, Fisher-Yates",
    candidates: { "pump-fun": pump.length, rest: rest.length }, design: "5 pump-fun + 5 from the other launchpads", pools }, null, 2));
  console.log(`saved ${LIST}: candidates pump-fun=${pump.length} rest=${rest.length}`);
  for (const p of pools) console.log(`  ${p.dex} ${p.pool_address} ${p.pool_created_at}`);
} else if (cmd === "fetch") {
  const L = JSON.parse(fs.readFileSync(LIST, "utf8"));
  console.log(`expected calls=${L.pools.length} (+ retries), scope=pipeline question=stability`);
  const client = createClient({ scope: PIPELINE_SCOPE });
  const index: any[] = [];
  try {
    for (const p of L.pools) {
      const endpoint = `/onchain/networks/solana/pools/${p.pool_address}/ohlcv/hour`, query = { limit: 1000 };
      try {
        const ev = await client.getWithEvidence<any>(endpoint, query, "stability");
        index.push({ key: p.pool_address, dex: p.dex, endpoint, query, status: 200, pathQuery: ev.pathQuery, rawFile: ev.rawFile,
          candles: ev.data.data.attributes.ohlcv_list.length });
      } catch (e: any) {
        if (typeof e?.status !== "number") throw e;
        index.push({ key: p.pool_address, dex: p.dex, endpoint, query, status: e.status, error: String(e.message).slice(0, 300) });
      }
    }
  } finally {
    const out = path.join(path.dirname(LIST), `index-recent-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(out, JSON.stringify({ phase: "recent", generated_at: new Date().toISOString(), requests: index }, null, 2));
    client.close();
    console.log(`saved ${out}`);
    for (const r of index) console.log(`  ${r.dex} ${r.key} status=${r.status} candles=${r.candles ?? "-"}`);
    console.log("ledger usage:", JSON.stringify(client.usage()));
  }
} else throw new Error("usage: recent-probe.ts sample <snapshot.jsonl> | fetch");
