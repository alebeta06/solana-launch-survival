// On-chain census analysis (no network): per-launchpad summary of data/raw/rpc/census-<day>.jsonl and contrast (b):
// CoinGecko token info (spike f sample, 120 tokens) vs the chain for mint/freeze authority.
// The census includes the 300 pilot tokens (the pilot exclusion applies to survival/signal figures, not to this census);
// the summary also gives the per-launchpad n without them.
// Usage: tsx scripts/rpc/census-analyze.ts <day>   -> data/raw/rpc/census-<day>.summary.json
import fs from "node:fs";
import path from "node:path";

const day = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) throw new Error("usage: census-analyze.ts <YYYY-MM-DD>");
const R: any[] = fs.readFileSync(`data/raw/rpc/census-${day}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const pilot = new Set<string>(JSON.parse(fs.readFileSync("data/raw/pilot/pilot-tokens.json", "utf8")).tokens.map((t: any) => t.base_token_mint));
const pct = (k: number, n: number) => (n ? +((100 * k) / n).toFixed(2) : null);
const count = (xs: unknown[]) => xs.reduce((m: Record<string, number>, x) => ((m[String(x)] = (m[String(x)] ?? 0) + 1), m), {});
const ext = (r: any, name: string) => (r.extensions ?? []).find((e: any) => e.extension === name);
const DANGER = ["permanentDelegate", "transferHook", "transferFeeConfig", "mintCloseAuthority", "defaultAccountState"];

function summarize(xs: any[]) {
  const ex = xs.filter((r) => r.exists);
  const extNames = [...new Set(ex.flatMap((r) => (r.extensions ?? []).map((e: any) => e.extension)))].sort();
  const tf = ex.map((r) => ext(r, "transferFeeConfig")).filter(Boolean);
  const hook = ex.map((r) => ext(r, "transferHook")).filter(Boolean);
  return {
    n: xs.length, n_without_pilot: xs.filter((r) => !pilot.has(r.mint)).length,
    not_exists: xs.length - ex.length, not_a_mint: ex.filter((r) => r.parsed_type !== "mint").length,
    program: count(ex.map((r) => r.program)), token2022_pct: pct(ex.filter((r) => r.program === "spl-token-2022").length, ex.length),
    mint_authority_active: ex.filter((r) => r.mintAuthority !== null).length,
    freeze_authority_active: ex.filter((r) => r.freezeAuthority !== null).length,
    mint_or_freeze_active_pct: pct(ex.filter((r) => r.mintAuthority !== null || r.freezeAuthority !== null).length, ex.length),
    extensions: Object.fromEntries(extNames.map((name) => {
      const k = ex.filter((r) => ext(r, name)).length;
      return [name, { n: k, pct: pct(k, ex.length) }];
    })),
    dangerous: Object.fromEntries(DANGER.map((d) => [d, ex.filter((r) => ext(r, d)).length])),
    transferFee: tf.length ? {
      n: tf.length, bps_gt_0: tf.filter((e: any) => (e.newerBps ?? 0) > 0 || (e.olderBps ?? 0) > 0).length,
      bps_newer: count(tf.map((e: any) => e.newerBps)), older_ne_newer: tf.filter((e: any) => e.olderBps !== e.newerBps).length,
      config_authority_set: tf.filter((e: any) => e.configAuthority).length,
      config_authority_top: Object.entries(count(tf.map((e: any) => e.configAuthority))).sort((a, b) => b[1] - a[1]).slice(0, 3),
      withdraw_authority_distinct: new Set(tf.map((e: any) => e.withdrawAuthority)).size,
      withdraw_authority_top: Object.entries(count(tf.map((e: any) => e.withdrawAuthority))).sort((a, b) => b[1] - a[1]).slice(0, 3),
      max_fee_u64_max: tf.filter((e: any) => e.newerMaximumFee >= 1.8e19).length,
    } : null,
    transferHook: hook.length ? {
      n: hook.length, programId_null: hook.filter((e: any) => !e.programId).length,
      programs: Object.entries(count(hook.map((e: any) => e.programId))).sort((a, b) => b[1] - a[1]),
      authority: count(hook.map((e: any) => e.authority)),
    } : null,
    metadata_update_authority_set: ex.filter((r) => ext(r, "tokenMetadata")?.updateAuthority).length,
    metadata_pointer_authority_set: ex.filter((r) => ext(r, "metadataPointer")?.authority).length,
    decimals: count(ex.map((r) => r.decimals)),
  };
}

const dexes = [...new Set(R.map((r) => r.dex))].sort();
const per: Record<string, any> = Object.fromEntries([...dexes, "ALL"].map((d) => [d, summarize(R.filter((r) => d === "ALL" || r.dex === d))]));

// Examples of dangerous extensions: up to 3 per (launchpad, extension), first by mint order.
const examples: any[] = [];
for (const d of dexes) for (const name of ["permanentDelegate", "transferHook", "transferFeeConfig"]) {
  const xs = R.filter((r) => r.dex === d && ext(r, name) && (name !== "transferFeeConfig" || (ext(r, name).newerBps ?? 0) > 0));
  for (const r of xs.slice(0, 3)) examples.push({ dex: d, extension: name, mint: r.mint, config: ext(r, name), raw_file: r.raw_file, index_in_batch: r.index_in_batch });
}

// Contrast (b): spike f sample (CoinGecko token info, read 2026-12-03) vs chain.
const fIndex = fs.readdirSync("data/raw/spike/f").filter((f) => f.startsWith("index-f-")).sort().at(-1)!;
const fReq: any[] = JSON.parse(fs.readFileSync(path.join("data/raw/spike/f", fIndex), "utf8")).requests;
const byMint = new Map(R.map((r) => [r.mint, r]));
const contrast = fReq.map((q) => {
  const a = JSON.parse(fs.readFileSync(q.rawFile, "utf8")).data.attributes;
  const c = byMint.get(q.key);
  return { mint: q.key, dex: q.dex, cg_mint_authority: a.mint_authority ?? null, cg_freeze_authority: a.freeze_authority ?? null,
    chain_found: !!c, chain_exists: c?.exists ?? null, chain_program: c?.program ?? null,
    chain_mint_authority: c ? c.mintAuthority : undefined, chain_freeze_authority: c ? c.freezeAuthority : undefined,
    cg_rawFile: q.rawFile, chain_raw_file: c?.raw_file ?? null };
});
const label = (cg: unknown, chain: unknown) => `CG ${cg === null ? "null" : JSON.stringify(cg)} · chain ${chain === undefined ? "not in census" : chain === null ? "none (revoked)" : "ACTIVE"}`;
const table = (key: "mint" | "freeze") => count(contrast.map((x) => label(x[`cg_${key}_authority`], x[`chain_${key}_authority`])));
const cgNull = contrast.filter((x) => x.cg_mint_authority === null && x.cg_freeze_authority === null);
const outFile = `data/raw/rpc/census-${day}.summary.json`;
fs.writeFileSync(outFile, JSON.stringify({ generated_at: new Date().toISOString(), census: `data/raw/rpc/census-${day}.jsonl`,
  slots: [Math.min(...R.map((r) => r.slot)), Math.max(...R.map((r) => r.slot))], pilot_mints_in_census: R.filter((r) => pilot.has(r.mint)).length,
  per_launchpad: per, dangerous_examples: examples,
  contrast_f: { source: `data/raw/spike/f/${fIndex}`, n: contrast.length, found_in_census: contrast.filter((x) => x.chain_found).length,
    mint_authority: table("mint"), freeze_authority: table("freeze"),
    cg_null_both: { n: cgNull.length, by_dex: count(cgNull.map((x) => x.dex)), chain_program: count(cgNull.map((x) => x.chain_program)),
      chain_mint_active: cgNull.filter((x) => x.chain_mint_authority).length, chain_freeze_active: cgNull.filter((x) => x.chain_freeze_authority).length },
    cg_no_by_program: count(contrast.filter((x) => x.cg_mint_authority === "no").map((x) => x.chain_program)),
    rows: contrast } }, null, 2));
console.log(`saved ${outFile}`);
for (const d of [...dexes, "ALL"]) {
  const s = per[d];
  console.log(d, JSON.stringify({ n: s.n, t22: s.token2022_pct, auth: s.mint_or_freeze_active_pct, dangerous: s.dangerous, tfBps0: s.transferFee?.bps_gt_0 }));
}
const cf = JSON.parse(fs.readFileSync(outFile, "utf8")).contrast_f;
console.log(JSON.stringify({ n: cf.n, found: cf.found_in_census, mint: cf.mint_authority, freeze: cf.freeze_authority, cg_null_both: cf.cg_null_both, cg_no_by_program: cf.cg_no_by_program }, null, 1));
