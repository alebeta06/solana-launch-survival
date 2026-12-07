// On-chain census analysis (no network): summary of the UNION of every data/raw/rpc/census-*.jsonl (one row per mint, the
// oldest read kept; repeats and disagreements reported), a summary per census file (by_date), and contrast (b):
// CoinGecko token info (spike f sample, 120 tokens) vs the chain for mint/freeze authority, on the union.
// maximumFee is read EXACT from each row's raw file (rows before 2026-12-07 store it rounded).
// Authorities (transfer-fee config/withdraw, transfer-hook) are classified "pda" (off the ed25519 curve: no private key) or
// "wallet" (on the curve), with src/chain/ed25519.ts.
// The census includes the 300 pilot tokens (the pilot exclusion applies to survival/signal figures, not to this census).
// Usage: tsx scripts/rpc/census-analyze.ts   -> data/raw/rpc/census-union.summary.json
// (The per-day census-<day>.summary.json files written by the previous version are not touched.)
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { keyClass } from "../../src/chain/ed25519.js";
import { parseRawExact, unionCensus, type CensusFile } from "./lib/census-lib.js";

const DIR = "data/raw/rpc";
const files: CensusFile[] = fs.readdirSync(path.join(REPO_ROOT, DIR)).filter((f) => /^census-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort()
  .map((f) => ({ day: f.slice(7, 17), rows: fs.readFileSync(path.join(REPO_ROOT, DIR, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) }));
if (!files.length) throw new Error(`no census-*.jsonl in ${DIR}`);
const U = unionCensus(files);
const R = U.rows;
const pilot = new Set<string>(JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/raw/pilot/pilot-tokens.json"), "utf8")).tokens.map((t: any) => t.base_token_mint));
const pct = (k: number, n: number) => (n ? +((100 * k) / n).toFixed(2) : null);
const count = (xs: unknown[]) => xs.reduce((m: Record<string, number>, x) => ((m[String(x)] = (m[String(x)] ?? 0) + 1), m), {});
const top = (m: Record<string, number>, k: number) => Object.entries(m).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k);
const ext = (r: any, name: string) => (r.extensions ?? []).find((e: any) => e.extension === name);
const DANGER = ["permanentDelegate", "transferHook", "transferFeeConfig", "mintCloseAuthority", "defaultAccountState"];
const bpsGt0 = (e: any) => (e.newerBps ?? 0) > 0 || (e.olderBps ?? 0) > 0;

// Exact maximumFee from the raw files (one parse per file).
const rawCache = new Map<string, any[]>();
function exactFees(r: any): { older: string | null; newer: string | null } {
  if (!rawCache.has(r.raw_file)) rawCache.set(r.raw_file, parseRawExact(fs.readFileSync(path.join(REPO_ROOT, r.raw_file), "utf8")).result.value);
  const v = rawCache.get(r.raw_file)![r.index_in_batch];
  if (v?.data?.parsed?.info === undefined) throw new Error(`${r.mint}: raw ${r.raw_file}[${r.index_in_batch}] has no parsed info`);
  const s = (v.data.parsed.info.extensions ?? []).find((e: any) => e.extension === "transferFeeConfig")?.state;
  if (!s) throw new Error(`${r.mint}: raw ${r.raw_file}[${r.index_in_batch}] has no transferFeeConfig`);
  return { older: s.olderTransferFee?.maximumFee ?? null, newer: s.newerTransferFee?.maximumFee ?? null };
}

const cls = (a: string | null) => (a === null ? "null" : keyClass(a));
function authorityClasses(addrs: (string | null)[]) {
  const set = [...new Set(addrs.filter((a): a is string => a !== null))];
  return { mints: count(addrs.map(cls)), distinct: { n: set.length, ...count(set.map(cls)) } };
}

function summarize(xs: any[], withAuthorities: boolean) {
  const ex = xs.filter((r) => r.exists);
  const extNames = [...new Set(ex.flatMap((r) => (r.extensions ?? []).map((e: any) => e.extension)))].sort();
  const tfRows = ex.filter((r) => ext(r, "transferFeeConfig"));
  const tf = tfRows.map((r) => ext(r, "transferFeeConfig"));
  const hookRows = ex.filter((r) => ext(r, "transferHook"));
  const hook = hookRows.map((r) => ext(r, "transferHook"));
  const out: any = {
    n: xs.length, n_without_pilot: xs.filter((r) => !pilot.has(r.mint)).length,
    not_exists: xs.length - ex.length, not_a_mint: ex.filter((r) => r.parsed_type !== "mint").length,
    program: count(ex.map((r) => r.program)), token2022_pct: pct(ex.filter((r) => r.program === "spl-token-2022").length, ex.length),
    mint_authority_active: ex.filter((r) => r.mintAuthority !== null).length,
    freeze_authority_active: ex.filter((r) => r.freezeAuthority !== null).length,
    mint_or_freeze_active_pct: pct(ex.filter((r) => r.mintAuthority !== null || r.freezeAuthority !== null).length, ex.length),
    extensions: Object.fromEntries(extNames.map((name) => { const k = ex.filter((r) => ext(r, name)).length; return [name, { n: k, pct: pct(k, ex.length) }]; })),
    dangerous: Object.fromEntries(DANGER.map((d) => [d, ex.filter((r) => ext(r, d)).length])),
    transferFee: tf.length ? {
      n: tf.length, bps_gt_0: tf.filter(bpsGt0).length, bps_newer: count(tf.map((e: any) => e.newerBps)),
      older_ne_newer: tf.filter((e: any) => e.olderBps !== e.newerBps).length,
      config_authority_set: tf.filter((e: any) => e.configAuthority).length,
      config_authority_top: top(count(tf.map((e: any) => e.configAuthority)), 3),
      withdraw_authority_distinct: new Set(tf.map((e: any) => e.withdrawAuthority)).size,
      withdraw_authority_top: top(count(tf.map((e: any) => e.withdrawAuthority)), 3),
    } : null,
    transferHook: hook.length ? {
      n: hook.length, programId_null: hook.filter((e: any) => !e.programId).length,
      programs: top(count(hook.map((e: any) => e.programId)), 50), authority: count(hook.map((e: any) => e.authority)),
    } : null,
    metadata_update_authority_set: ex.filter((r) => ext(r, "tokenMetadata")?.updateAuthority).length,
    metadata_pointer_authority_set: ex.filter((r) => ext(r, "metadataPointer")?.authority).length,
    decimals: count(ex.map((r) => r.decimals)),
  };
  if (withAuthorities && tf.length) {
    const fees = tfRows.map(exactFees);
    const gt = tfRows.map((r) => bpsGt0(ext(r, "transferFeeConfig")));
    Object.assign(out.transferFee, {
      // exact (from the raw text); u64 max = 18446744073709551615 = no cap in practice
      maximum_fee_newer_exact_bps_gt_0: top(count(fees.filter((_, i) => gt[i]).map((f) => f.newer)), 50),
      maximum_fee_older_ne_newer: fees.filter((f) => f.older !== f.newer).length,
      // configAuthority (null / present) × bps (0 / > 0)
      config_authority_x_bps: {
        null_bps_0: tf.filter((e: any) => !e.configAuthority && !bpsGt0(e)).length, null_bps_gt_0: tf.filter((e: any) => !e.configAuthority && bpsGt0(e)).length,
        present_bps_0: tf.filter((e: any) => e.configAuthority && !bpsGt0(e)).length, present_bps_gt_0: tf.filter((e: any) => e.configAuthority && bpsGt0(e)).length,
      },
      config_authority_class: authorityClasses(tf.map((e: any) => e.configAuthority ?? null)),
      withdraw_authority_class: authorityClasses(tf.map((e: any) => e.withdrawAuthority ?? null)),
    });
  }
  if (withAuthorities && hook.length) out.transferHook.authority_class = authorityClasses(hook.map((e: any) => e.authority ?? null));
  if (withAuthorities && (tf.length || hook.length)) {
    // Top 5 authorities over the three roles: config + withdraw (mints with transferFeeConfig) and hook (mints with transferHook).
    const roles = new Map<string, { mints: Set<string>; roles: Set<string> }>();
    const add = (a: string | null, mint: string, role: string) => {
      if (!a) return;
      const x = roles.get(a) ?? { mints: new Set(), roles: new Set() };
      x.mints.add(mint); x.roles.add(role); roles.set(a, x);
    };
    for (const r of tfRows) { const e = ext(r, "transferFeeConfig"); add(e.configAuthority, r.mint, "config"); add(e.withdrawAuthority, r.mint, "withdraw"); }
    for (const r of hookRows) add(ext(r, "transferHook").authority, r.mint, "hook");
    out.top_authorities = [...roles.entries()].map(([address, x]) => ({ address, mints: x.mints.size, class: keyClass(address), roles: [...x.roles].sort() }))
      .sort((a, b) => b.mints - a.mints || (a.address < b.address ? -1 : 1)).slice(0, 5);
  }
  return out;
}

const perLaunchpad = (xs: any[], withAuthorities: boolean) => {
  const dexes = [...new Set(xs.map((r) => r.dex))].sort();
  return Object.fromEntries([...dexes, "ALL"].map((d) => [d, summarize(xs.filter((r) => d === "ALL" || r.dex === d), withAuthorities)]));
};
const per = perLaunchpad(R, true);
const byDate = Object.fromEntries(files.map((f) => [f.day, { file: `${DIR}/census-${f.day}.jsonl`, n_rows: f.rows.length,
  slots: [Math.min(...f.rows.map((r) => r.slot)), Math.max(...f.rows.map((r) => r.slot))], per_launchpad: perLaunchpad(f.rows, false) }]));

// Contrast (b): spike f sample (CoinGecko token info, read 2026-12-03) vs chain, on the union.
const fIndex = fs.readdirSync(path.join(REPO_ROOT, "data/raw/spike/f")).filter((f) => f.startsWith("index-f-")).sort().at(-1)!;
const fReq: any[] = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/raw/spike/f", fIndex), "utf8")).requests;
const byMint = new Map(R.map((r) => [r.mint, r]));
const contrast = fReq.map((q) => {
  const a = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, q.rawFile), "utf8")).data.attributes;
  const c = byMint.get(q.key);
  return { mint: q.key, dex: q.dex, cg_mint_authority: a.mint_authority ?? null, cg_freeze_authority: a.freeze_authority ?? null,
    chain_found: !!c, chain_census_day: c?.census_day ?? null, chain_exists: c?.exists ?? null, chain_program: c?.program ?? null,
    chain_mint_authority: c ? c.mintAuthority : undefined, chain_freeze_authority: c ? c.freezeAuthority : undefined,
    cg_rawFile: q.rawFile, chain_raw_file: c?.raw_file ?? null };
});
const label = (cg: unknown, chain: unknown) => `CG ${cg === null ? "null" : JSON.stringify(cg)} · chain ${chain === undefined ? "not in census" : chain === null ? "none (revoked)" : "ACTIVE"}`;
const table = (key: "mint" | "freeze") => count(contrast.map((x) => label(x[`cg_${key}_authority`], x[`chain_${key}_authority`])));
const cgNull = contrast.filter((x) => x.cg_mint_authority === null && x.cg_freeze_authority === null);

const outFile = `${DIR}/census-union.summary.json`;
const summary = { generated_at: new Date().toISOString(), generator: "scripts/rpc/census-analyze.ts", calls: 0,
  census_files: files.map((f) => `${DIR}/census-${f.day}.jsonl`),
  union: { n_mints: R.length, rows_read: files.reduce((s, f) => s + f.rows.length, 0), duplicates: U.duplicates, conflicts: U.conflicts,
    rule: "one row per mint: the oldest census read is kept" },
  slots: [Math.min(...R.map((r) => r.slot)), Math.max(...R.map((r) => r.slot))], pilot_mints_in_census: R.filter((r) => pilot.has(r.mint)).length,
  definitions: { "mintOrFreezeActive%": "per_launchpad.*.mint_or_freeze_active_pct: % of existing mints with mint OR freeze authority set",
    pda: "off the ed25519 curve (no private key; derived from a program)", wallet: "on the curve (could be a keypair's public key)",
    bps_gt_0: "olderBps > 0 or newerBps > 0" },
  per_launchpad: per, by_date: byDate,
  contrast_f: { source: `data/raw/spike/f/${fIndex}`, n: contrast.length, found_in_census: contrast.filter((x) => x.chain_found).length,
    found_by_census_day: count(contrast.filter((x) => x.chain_found).map((x) => x.chain_census_day)),
    mint_authority: table("mint"), freeze_authority: table("freeze"),
    cg_null_both: { n: cgNull.length, by_dex: count(cgNull.map((x) => x.dex)), chain_program: count(cgNull.map((x) => x.chain_program)),
      chain_mint_active: cgNull.filter((x) => x.chain_mint_authority).length, chain_freeze_active: cgNull.filter((x) => x.chain_freeze_authority).length },
    cg_no_by_program: count(contrast.filter((x) => x.cg_mint_authority === "no").map((x) => x.chain_program)), rows: contrast } };
fs.writeFileSync(path.join(REPO_ROOT, outFile), JSON.stringify(summary, null, 2));

console.log(`saved ${outFile}`);
console.log(`union: ${R.length} mints from ${files.map((f) => `${f.day} (${f.rows.length})`).join(" + ")}; duplicates ${U.duplicates}; conflicts ${U.conflicts.length}`);
for (const d of Object.keys(per)) {
  const s = per[d];
  console.log(`\n${d}: ${JSON.stringify({ n: s.n, t22: s.token2022_pct, "mintOrFreezeActive%": s.mint_or_freeze_active_pct, dangerous: s.dangerous, tfBpsGt0: s.transferFee?.bps_gt_0 })}`);
  if (s.transferFee) {
    const t = s.transferFee;
    console.log(`  configAuthority × bps: ${JSON.stringify(t.config_authority_x_bps)}`);
    console.log(`  config class ${JSON.stringify(t.config_authority_class)} · withdraw class ${JSON.stringify(t.withdraw_authority_class)}`);
    console.log(`  maximumFee (newer, bps > 0, exact): ${JSON.stringify(t.maximum_fee_newer_exact_bps_gt_0)} · older ≠ newer: ${t.maximum_fee_older_ne_newer}`);
  }
  if (s.transferHook) console.log(`  hook: n ${s.transferHook.n}, programId null ${s.transferHook.programId_null}, authority class ${JSON.stringify(s.transferHook.authority_class)}`);
  for (const a of s.top_authorities ?? []) console.log(`  top: ${a.address} · ${a.mints} mints · ${a.class} · ${a.roles.join("+")}`);
}
for (const [day, b] of Object.entries(byDate)) console.log(`\nby_date ${day}: ${b.n_rows} rows · ` +
  Object.entries(b.per_launchpad).map(([d, s]: [string, any]) => `${d} ${s.n} (fee>0 ${s.transferFee?.bps_gt_0 ?? 0}, hook ${s.dangerous.transferHook})`).join(" · "));
const cf = summary.contrast_f;
console.log("\n" + JSON.stringify({ n: cf.n, found: cf.found_in_census, found_by_census_day: cf.found_by_census_day, mint: cf.mint_authority, freeze: cf.freeze_authority, cg_null_both: cf.cg_null_both }, null, 1));
