// Spike d/e/f/h: draw the random samples from the cohort snapshot BEFORE any request (no network).
// Frame: data/raw/snapshots/cohorts-2026-12-02.jsonl, only pools with captured_at − pool_created_at < 7 d.
// Per launchpad: a uniform random permutation (node:crypto randomInt, Fisher–Yates), deduplicated by mint.
//   e = first 200 · f = first 20 · d = first 10 (nested prefixes of the same permutation).
// h (OHLCV stability): pools created 2026-12-01T00:00Z ≤ t < 2026-12-03T00:00Z; 20 pump-fun + 4 from each
// of the other 5 launchpads (20), drawn independently.
// Usage: tsx scripts/spike/dfh-sample.ts
import fs from "node:fs";
import { randomInt } from "node:crypto";

const SNAP = "data/raw/snapshots/cohorts-2026-12-02.jsonl";
const OUT = "data/raw/spike/samples-2026-12-03.json";
const OUT_H = "data/raw/spike/h/ohlcv-stability-pools.json";
for (const f of [OUT, OUT_H]) if (fs.existsSync(f)) throw new Error(`${f} already exists; not overwriting`);

const SEVEN_D = 7 * 864e5;
const rows = fs.readFileSync(SNAP, "utf8").trim().split("\n").map((l) => JSON.parse(l))
  .filter((r) => Date.parse(r.captured_at) - Date.parse(r.pool_created_at) < SEVEN_D);
const byDex = new Map<string, any[]>();
for (const r of rows) (byDex.get(r.dex) ?? byDex.set(r.dex, []).get(r.dex)!).push(r);

function shuffle<T>(a: T[]): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = randomInt(0, i + 1); [x[i], x[j]] = [x[j]!, x[i]!]; }
  return x;
}
const pick = (r: any) => ({ pool_address: r.pool_address, base_token_mint: r.base_token_mint, dex: r.dex,
  pool_created_at: r.pool_created_at, captured_at: r.captured_at });

const perDex: Record<string, any> = {};
for (const [dex, list] of [...byDex].sort()) {
  const seen = new Set<string>(); const perm: any[] = [];
  for (const r of shuffle(list)) if (!seen.has(r.base_token_mint)) { seen.add(r.base_token_mint); perm.push(pick(r)); }
  const e = perm.slice(0, 200);
  perDex[dex] = { frame_n: list.length, e, f: e.slice(0, 20), d: e.slice(0, 10) };
  console.log(`${dex}: frame=${list.length} e=${e.length}`);
}

const hFrom = Date.parse("2026-12-01T00:00:00Z"), hTo = Date.parse("2026-12-03T00:00:00Z");
const hPools: any[] = [];
for (const [dex, list] of [...byDex].sort()) {
  const inWin = list.filter((r) => { const t = Date.parse(r.pool_created_at); return t >= hFrom && t < hTo; });
  const k = dex === "pump-fun" ? 20 : 4;
  const got = shuffle(inWin).slice(0, k).map(pick);
  if (got.length < k) throw new Error(`${dex}: only ${got.length} pools in the h window`);
  hPools.push(...got);
  console.log(`h ${dex}: window=${inWin.length} picked=${got.length}`);
}

const meta = { generated_at: new Date().toISOString(), frame: SNAP,
  frame_rule: "captured_at - pool_created_at < 7 d", rng: "node:crypto randomInt, Fisher-Yates" };
fs.writeFileSync(OUT, JSON.stringify({ ...meta,
  design: "per launchpad one random permutation deduplicated by base_token_mint; e = first 200, f = first 20, d = first 10",
  per_dex: perDex }, null, 2));
fs.mkdirSync("data/raw/spike/h", { recursive: true });
fs.writeFileSync(OUT_H, JSON.stringify({ ...meta,
  design: "pool_created_at in [2026-12-01T00:00Z, 2026-12-03T00:00Z); 20 pump-fun + 4 per other launchpad",
  purpose: "download OHLCV hour today and again tomorrow (by the user) to measure retroactive candles",
  pools: hPools }, null, 2));
console.log(`saved ${OUT} and ${OUT_H}`);
