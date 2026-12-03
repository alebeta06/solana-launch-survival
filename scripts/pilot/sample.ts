// Pilot: draw 50 random tokens per launchpad (no network), saved BEFORE any request.
// Frame: cohort snapshot, captured_at − pool_created_at < 7 d, excluding every pool/mint already used
// in spike samples d, e, f (samples-2026-12-03.json, e ⊇ f ⊇ d) and h (ohlcv-stability-pools.json).
// These 300 tokens are EXCLUDED from the final analysis (rule in CLAUDE.md).
// Usage: tsx scripts/pilot/sample.ts
import fs from "node:fs";
import { randomInt } from "node:crypto";

const SNAP = "data/raw/snapshots/cohorts-2026-12-02.jsonl";
const OUT = "data/raw/pilot/pilot-tokens.json";
if (fs.existsSync(OUT)) throw new Error(`${OUT} already exists; not overwriting`);

const used = new Set<string>();
const S = JSON.parse(fs.readFileSync("data/raw/spike/samples-2026-12-03.json", "utf8"));
for (const dex of Object.keys(S.per_dex)) for (const t of S.per_dex[dex].e) { used.add(t.pool_address); used.add(t.base_token_mint); }
const H = JSON.parse(fs.readFileSync("data/raw/spike/h/ohlcv-stability-pools.json", "utf8"));
for (const p of H.pools) { used.add(p.pool_address); used.add(p.base_token_mint); }

const rows = fs.readFileSync(SNAP, "utf8").trim().split("\n").map((l) => JSON.parse(l))
  .filter((r) => Date.parse(r.captured_at) - Date.parse(r.pool_created_at) < 7 * 864e5)
  .filter((r) => !used.has(r.pool_address) && !used.has(r.base_token_mint));
const byDex = new Map<string, any[]>();
for (const r of rows) (byDex.get(r.dex) ?? byDex.set(r.dex, []).get(r.dex)!).push(r);

const per: Record<string, any> = {};
const tokens: any[] = [];
for (const [dex, list] of [...byDex].sort()) {
  const x = [...list];
  for (let i = x.length - 1; i > 0; i--) { const j = randomInt(0, i + 1); [x[i], x[j]] = [x[j]!, x[i]!]; }
  const seen = new Set<string>(), got: any[] = [];
  for (const r of x) { if (got.length === 50) break; if (seen.has(r.base_token_mint)) continue; seen.add(r.base_token_mint);
    got.push({ dex, base_token_mint: r.base_token_mint, pool_address: r.pool_address, pool_created_at: r.pool_created_at, captured_at: r.captured_at }); }
  per[dex] = { frame_n_after_exclusion: list.length, picked: got.length };
  tokens.push(...got);
  console.log(`${dex}: frame=${list.length} picked=${got.length}`);
}
fs.mkdirSync("data/raw/pilot", { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), frame: SNAP,
  frame_rule: "captured_at - pool_created_at < 7 d; excluding pools and mints of spike samples d, e, f, h",
  rng: "node:crypto randomInt, Fisher-Yates; one per mint", excluded_ids: used.size,
  note: "these tokens are excluded from the final analysis", per_dex: per, tokens }, null, 2));
console.log(`saved ${OUT} (${tokens.length} tokens; ${used.size} ids excluded)`);
