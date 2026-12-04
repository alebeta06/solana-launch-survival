// Spike d/e/f/h: download for the samples drawn by dfh-sample.ts. One question per run.
//   d       holders_chart?days=7 for d (10/launchpad) + top_holders?holders=40 for the first 5 of d.
//   e       pools/multi (≤50 per call) for e (200/launchpad).
//   e-tp    TP(mint) for the 10 cases listed in data/raw/spike/e/tp-cases.json (drawn by dfh-analyze.ts e).
//   f       token info for f (20/launchpad).
//   h       OHLCV hour limit=1000 for data/raw/spike/h/ohlcv-stability-pools.json.
//           With scope "pipeline" (stability reads 2 and 3) it spends the pipeline budget, question "stability",
//           and writes to data/raw/pipeline/stability/. Default scope: spike, question "h".
// Writes an index (request, status, raw file) to <scope folder>/<q>/index-<phase>-<ts>.json. 4xx are recorded, not fatal.
// Usage: tsx scripts/spike/dfh-fetch.ts d|e|e-tp|f|h [spike|pipeline]
import fs from "node:fs";
import path from "node:path";
import { createClient, SCOPES, type Question } from "../lib/cg.js";

const phase = process.argv[2] ?? "";
const scopeName = process.argv[3] ?? "spike";
const scope = SCOPES[scopeName];
if (!scope) throw new Error(`unknown scope: ${scopeName}`);
if (scopeName !== "spike" && phase !== "h") throw new Error(`phase ${phase} only runs in the spike scope`);
const S = JSON.parse(fs.readFileSync("data/raw/spike/samples-2026-12-03.json", "utf8"));
const dexes = Object.keys(S.per_dex).sort();
const N = "/onchain/networks/solana";
type Req = { key: string; dex: string; endpoint: string; query: Record<string, string | number> };
const reqs: Req[] = [];
let question: Question;

if (phase === "d") {
  question = "d";
  for (const dex of dexes) S.per_dex[dex].d.forEach((t: any, i: number) => {
    reqs.push({ key: t.base_token_mint, dex, endpoint: `${N}/tokens/${t.base_token_mint}/holders_chart`, query: { days: "7" } });
    if (i < 5) reqs.push({ key: t.base_token_mint, dex, endpoint: `${N}/tokens/${t.base_token_mint}/top_holders`, query: { holders: 40 } });
  });
} else if (phase === "e") {
  question = "e";
  for (const dex of dexes) {
    const pools: string[] = S.per_dex[dex].e.map((t: any) => t.pool_address);
    for (let i = 0; i < pools.length; i += 50)
      reqs.push({ key: `${dex}#${i / 50}`, dex, endpoint: `${N}/pools/multi/${pools.slice(i, i + 50).join(",")}`, query: {} });
  }
} else if (phase === "e-tp") {
  question = "e";
  for (const c of JSON.parse(fs.readFileSync("data/raw/spike/e/tp-cases.json", "utf8")).cases)
    reqs.push({ key: c.base_token_mint, dex: c.dex, endpoint: `${N}/tokens/${c.base_token_mint}/pools`, query: {} });
} else if (phase === "f") {
  question = "f";
  for (const dex of dexes) for (const t of S.per_dex[dex].f)
    reqs.push({ key: t.base_token_mint, dex, endpoint: `${N}/tokens/${t.base_token_mint}/info`, query: {} });
} else if (phase === "h") {
  question = scopeName === "pipeline" ? "stability" : "h";
  for (const p of JSON.parse(fs.readFileSync("data/raw/spike/h/ohlcv-stability-pools.json", "utf8")).pools)
    reqs.push({ key: p.pool_address, dex: p.dex, endpoint: `${N}/pools/${p.pool_address}/ohlcv/hour`, query: { limit: 1000 } });
} else throw new Error("usage: dfh-fetch.ts d|e|e-tp|f|h");

console.log(`phase=${phase} scope=${scope.name} question=${question} expected calls=${reqs.length} (+ retries)`);
const client = createClient({ scope });
const index: any[] = [];
try {
  for (const r of reqs) {
    try {
      const ev = await client.getWithEvidence<any>(r.endpoint, r.query, question);
      index.push({ ...r, status: 200, pathQuery: ev.pathQuery, rawFile: ev.rawFile });
    } catch (e: any) {
      if (typeof e?.status !== "number") throw e; // budget/auth/lock/429-stop: abort the run
      index.push({ ...r, status: e.status, error: String(e.message).slice(0, 300) });
      console.log(`  ${r.key} → ${e.status}`);
    }
  }
} finally {
  const out = path.relative(process.cwd(), path.join(client.dataDir, question!, `index-${phase}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ phase, generated_at: new Date().toISOString(), requests: index }, null, 2));
  client.close();
  console.log(`saved ${out}; statuses ${JSON.stringify(index.reduce((m, x) => ((m[x.status] = (m[x.status] ?? 0) + 1), m), {}))}`);
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
