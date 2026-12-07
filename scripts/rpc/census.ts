// On-chain mint census (scope rpc, question "contrast"): getMultipleAccounts(jsonParsed) in batches of ≤ 100 mints
// (Helius doc: max 100 accounts per call). The response is checked POSITION BY POSITION: value[i] belongs to batch[i];
// null = the account does not exist (recorded as exists: false). A response whose length differs from the batch aborts.
//   tsx scripts/rpc/census.ts plan <day> <cohorts.jsonl,...>   -> unique mints and expected calls, no network
//   tsx scripts/rpc/census.ts run  <day> <cohorts.jsonl,...>   -> census (aborts if expected > 1000); resumable:
//                                                                 mints already in ANY data/raw/rpc/census-*.jsonl are
//                                                                 skipped, so only the missing mints are fetched
// Output: data/raw/rpc/census-<day>.jsonl, one line per mint. For captures 3 and 4 (after they exist):
//   tsx scripts/rpc/census.ts plan <day> data/raw/snapshots/cohorts-<d1>.jsonl,data/raw/snapshots/cohorts-<d2>.jsonl,...
//   then the same with run (scope rpc, question contrast, cap 3,000).
// maximumFee (u64) is stored EXACT as a string (olderMaximumFee/newerMaximumFee) from 2026-12-07 on; rows written before keep
// a rounded JS number in newerMaximumFee (census-analyze.ts reads the exact value from their raw files).
import fs from "node:fs";
import { createHeliusClient } from "../lib/helius.js";
import { REPO_ROOT } from "../lib/budget.js";
import { extSummary, parseRawExact } from "./lib/census-lib.js";
import path from "node:path";

const BATCH = 100, MAX_EXPECTED = 1000;
const PROGRAMS: Record<string, string> = {
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "spl-token",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "spl-token-2022",
};
const [cmd, day, cohortsArg] = process.argv.slice(2);
if (!["plan", "run"].includes(cmd ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !cohortsArg)
  throw new Error("usage: census.ts plan|run <YYYY-MM-DD> <cohorts.jsonl,...>");
const out = `data/raw/rpc/census-${day}.jsonl`;

const dexOf = new Map<string, string>();
for (const f of cohortsArg.split(",")) for (const l of fs.readFileSync(f, "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  const prev = dexOf.get(r.base_token_mint);
  if (prev && prev !== r.dex) throw new Error(`mint ${r.base_token_mint} in two launchpads: ${prev}, ${r.dex}`);
  dexOf.set(r.base_token_mint, r.dex);
}
const censusFiles = fs.readdirSync("data/raw/rpc").filter((f) => /^census-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map((f) => `data/raw/rpc/${f}`);
const done = new Set<string>(censusFiles.flatMap((f) =>
  fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).mint as string)));
const todo = [...dexOf.keys()].sort().filter((m) => !done.has(m));
const expected = Math.ceil(todo.length / BATCH);
console.log(`unique mints ${dexOf.size}; already in ${censusFiles.join(", ") || "no census"}: ${done.size}; to fetch ${todo.length} → expected calls ${expected} (limit ${MAX_EXPECTED})`);
if (expected > MAX_EXPECTED) throw new Error(`STOP: expected ${expected} > ${MAX_EXPECTED}`);
if (cmd === "plan") process.exit(0);

const client = createHeliusClient();
let calls = 0, rows = 0;
try {
  for (let b = 0; b < todo.length; b += BATCH) {
    const batch = todo.slice(b, b + BATCH);
    const r = await client.callWithEvidence<any>("getMultipleAccounts", [batch, { encoding: "jsonParsed" }], "contrast");
    calls++;
    // Re-read from the saved raw text so that maximumFee (u64) stays exact: r.result went through a plain JSON.parse.
    const exact = parseRawExact(fs.readFileSync(path.join(REPO_ROOT, r.rawFile), "utf8")).result;
    const value: unknown[] = exact?.value;
    if (!Array.isArray(value) || value.length !== batch.length)
      throw new Error(`batch ${b / BATCH}: value has ${Array.isArray(value) ? value.length : "no array"} items for ${batch.length} mints (${r.rawFile})`);
    const slot = exact?.context?.slot ?? null;
    const lines = batch.map((mint, i) => {
      const v = value[i] as any;
      const base = { mint, dex: dexOf.get(mint), slot, raw_file: r.rawFile, index_in_batch: i };
      if (v === null) return { ...base, exists: false };
      const parsed = v.data?.parsed;
      const info = parsed?.info ?? {};
      return { ...base, exists: true, owner: v.owner, program: PROGRAMS[v.owner] ?? null,
        parsed_program: v.data?.program ?? null, parsed_type: parsed?.type ?? null,
        mintAuthority: info.mintAuthority ?? null, freezeAuthority: info.freezeAuthority ?? null,
        supply: info.supply ?? null, decimals: info.decimals ?? null, isInitialized: info.isInitialized ?? null,
        extensions: (info.extensions ?? []).map(extSummary) };
    });
    fs.appendFileSync(out, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    rows += lines.length;
    if (calls % 50 === 0) console.log(`  ${calls}/${expected} calls, ${rows} rows`);
  }
} finally {
  client.close();
  console.log(`calls this run ${calls}; rows written ${rows}; rpc ledger usage: ${JSON.stringify(client.usage())}`);
}
