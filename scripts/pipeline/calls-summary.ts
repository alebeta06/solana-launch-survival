// data/findings/calls.json: the API calls spent, counted from the append-only ledgers (data/raw/<scope>/ledger.jsonl, which are
// not committed). No network. One ledger line = one attempt (retries and failed attempts included), so these are attempts.
//   node --import tsx scripts/pipeline/calls-summary.ts            (dry-run: prints, writes nothing)
//   node --import tsx scripts/pipeline/calls-summary.ts --write    (writes data/findings/calls.json)
// CoinGecko ledgers keep the request path (never the key), so they tell the endpoint apart; the Helius ledger keeps the JSON-RPC
// method (never the URL). The path's ids (pools, mints) are folded into the endpoint pattern; query strings are dropped.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT } from "../lib/budget.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";

export const CG_SCOPES = ["spike", "pipeline"] as const;
export const RPC_SCOPES = ["rpc"] as const;

/** Endpoint pattern of a CoinGecko request path ("/onchain/networks/solana/pools/<id>/ohlcv/hour?..." → ".../pools/{pool}/ohlcv/hour"). */
export function endpointOf(p: string): string {
  const bare = p.split("?")[0]!;
  const rules: [RegExp, string][] = [
    [/^\/key$/, "/key"],
    [/^\/onchain\/pools\/megafilter$/, "/onchain/pools/megafilter"],
    [/^\/onchain\/networks\/solana\/dexes$/, "/onchain/networks/solana/dexes"],
    [/^\/onchain\/networks\/solana\/new_pools$/, "/onchain/networks/solana/new_pools"],
    [/^\/onchain\/networks\/solana\/pools\/multi\/[^/]+$/, "/onchain/networks/solana/pools/multi/{pools}"],
    [/^\/onchain\/networks\/solana\/pools\/[^/]+\/ohlcv\/(hour|day|minute)$/, "/onchain/networks/solana/pools/{pool}/ohlcv/$1"],
    [/^\/onchain\/networks\/solana\/pools\/[^/]+$/, "/onchain/networks/solana/pools/{pool}"],
    [/^\/onchain\/networks\/solana\/tokens\/multi\/[^/]+$/, "/onchain/networks/solana/tokens/multi/{mints}"],
    [/^\/onchain\/networks\/solana\/tokens\/[^/]+\/(pools|info|holders_chart|top_holders)$/, "/onchain/networks/solana/tokens/{mint}/$1"],
  ];
  for (const [re, name] of rules) {
    const m = re.exec(bare);
    if (m) return name.replace("$1", m[1] ?? "");
  }
  throw new Error(`unknown CoinGecko endpoint in a ledger: ${bare.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, "<id>")}`);
}

interface Line { path?: string; rpc_method?: string; status?: number; question?: string }
const readLedger = (file: string): Line[] => fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line);
const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const sorted = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));

export function summarize(ledgers: { provider: "coingecko" | "helius"; scope: string; lines: Line[] }[]) {
  const providers: Record<string, { attempts: number; ok_200: number; by_endpoint: Record<string, number>; by_scope: Record<string, number> }> = {};
  for (const l of ledgers) {
    const p = (providers[l.provider] ??= { attempts: 0, ok_200: 0, by_endpoint: {}, by_scope: {} });
    for (const x of l.lines) {
      p.attempts++;
      if (x.status === 200) p.ok_200++;
      inc(p.by_scope, l.scope);
      inc(p.by_endpoint, l.provider === "coingecko" ? endpointOf(x.path ?? "") : `${x.rpc_method ?? "unknown"}`);
    }
  }
  for (const p of Object.values(providers)) { p.by_endpoint = sorted(p.by_endpoint); p.by_scope = sorted(p.by_scope); }
  return providers;
}

export function main(argv: string[], root = REPO_ROOT, now = new Date()) {
  const write = argv.includes("--write");
  const scopes = [...CG_SCOPES.map((s) => ({ provider: "coingecko" as const, scope: s })), ...RPC_SCOPES.map((s) => ({ provider: "helius" as const, scope: s }))];
  const ledgers = scopes.map((s) => {
    const file = path.join(root, "data/raw", s.scope, "ledger.jsonl");
    if (!fs.existsSync(file)) throw new Error(`missing ledger: data/raw/${s.scope}/ledger.jsonl`);
    return { ...s, lines: readLedger(file) };
  });
  const providers = summarize(ledgers);
  const out = {
    meta: { schema_version: 1, generated_at: now.toISOString(), generator: "scripts/pipeline/calls-summary.ts",
      query: "count of the lines of data/raw/{spike,pipeline,rpc}/ledger.jsonl (one line per attempt, retries and failures included)",
      n: ledgers.reduce((s, l) => s + l.lines.length, 0),
      params: { ledgers: scopes.map((s) => `data/raw/${s.scope}/ledger.jsonl`), unit: "attempt",
        note: "CoinGecko ledgers record the request path, so endpoints are told apart; the Helius ledger records the JSON-RPC method. The live check of the web app (/api/check) keeps its own budget in its store and is not in these ledgers." } },
    kind: "calls", providers,
  };
  console.log(JSON.stringify(out, null, 2));
  if (write) writeJsonAtomic(path.join(root, "data/findings/calls.json"), out);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(`calls-summary: ${(e as Error).message}`); process.exitCode = 1; }
}
