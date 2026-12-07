// signals.json + chain.json for one lote, with NO network call (docs/signals-plan.md):
//   node --import tsx scripts/pipeline/derive-signals.ts --lote test
// Reads data/derived/<lote>/{tokens,series}.jsonl (derive.ts), every data/raw/rpc/census-*.jsonl and
// data/raw/spike/f/summary.json and the contrast (b) rows of data/raw/rpc/census-union.summary.json (census-analyze.ts); writes data/derived/<lote>/{signals,chain}.json, validated with web/lib/schemas.ts.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SCHEMAS } from "../../web/lib/schemas.js";
import { REPO_ROOT } from "../lib/budget.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";
import { outDir } from "./derive.js";
import { checkSamplingFractions } from "./lib/findings-out.js";
import { buildChain, buildSignals, M_TESTS, q1q2Overlap, MIN_GROUP, P1_HORIZON_H, P2_HORIZON_H, P2_SECONDARY_H, SIGNAL_BOOTSTRAP, SIGNAL_DEFS,
  signalInputs, type CensusRow, type ContrastFRow } from "./lib/signals-out.js";
import type { TokenRow } from "./lib/tokens.js";

const jsonl = <T>(f: string): T[] => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);

/** Every census file, merged by mint. The same mint in two files must agree on program and extensions. */
export function loadCensus(root: string): { rows: CensusRow[]; files: string[] } {
  const dir = path.join(root, "data/raw/rpc");
  const files = fs.readdirSync(dir).filter((f) => /^census-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().map((f) => path.join("data/raw/rpc", f));
  const byMint = new Map<string, CensusRow>();
  for (const f of files) for (const r of jsonl<CensusRow>(path.join(root, f))) {
    const prev = byMint.get(r.mint);
    if (prev && (prev.program !== r.program || JSON.stringify(prev.extensions ?? []) !== JSON.stringify(r.extensions ?? [])))
      throw new Error(`census: mint ${r.mint} differs between files`);
    if (!prev) byMint.set(r.mint, r);
  }
  return { rows: [...byMint.values()], files };
}

const pct = (k: number, n: number) => `${((100 * k) / n).toFixed(2)} %`;

/** Candidates dropped before any test (methodology): each with its reason and, where a file has it, its datum. */
/** Q1/Q2 overlap measured on run/test (data/derived/test), the datum of Q2's exclusion (decision 10), whatever the lote. */
export function q2OverlapDatum(root: string): string {
  const d = path.join(root, "data/derived/test");
  if (!fs.existsSync(path.join(d, "tokens.jsonl")) || !fs.existsSync(path.join(d, "series.jsonl")))
    throw new Error("Q2 exclusion datum needs run/test: run `derive.ts --lote test` first (data/derived/test/{tokens,series}.jsonl)");
  const tokens = jsonl<TokenRow>(path.join(d, "tokens.jsonl"));
  const series = new Map(jsonl<{ mint: string; h0: number; volumes: number[] }>(path.join(d, "series.jsonl")).map((s) => [s.mint, s]));
  const ov = q1q2Overlap(tokens, signalInputs(tokens, series, new Map()));
  return `run/test (data/derived/test, tokens alive at +1 h): same value of Q1 and Q2 in ${ov.map((o) => `${o.launchpad} ${o.same} of ${o.n}`).join(", ")}`;
}

export function excludedBeforeTesting(census: readonly CensusRow[], censusFiles: readonly string[], spikeF: any, q2Datum: string) {
  const active = census.filter((c) => c.mintAuthority || c.freezeAuthority).length;
  const hooks = census.filter((c) => (c.extensions ?? []).some((e) => e.extension === "transferHook"));
  const hookLps = [...new Set(hooks.map((c) => c.dex))].sort();
  const hp = spikeF.per_dex.ALL.is_honeypot as Record<string, number>;
  const hpN = Object.values(hp).reduce((a, b) => a + b, 0);
  return [
    { id: "mint_freeze_authority", label: "Mint or freeze authority active", reason: "no variance on-chain",
      datum: `${active} of ${census.length} mints (${censusFiles.join(", ")})` },
    { id: "is_honeypot", label: "CoinGecko is_honeypot", reason: "always \"unknown\" on Solana",
      datum: Object.entries(hp).map(([k, v]) => `"${k}" ${v} of ${hpN}`).join(", ") + " (data/raw/spike/f/summary.json, docs/spike.md § f)" },
    { id: "holders_at_creation", label: "Holder concentration at creation", reason: "CoinGecko has no holder history backwards (docs/spike.md § d)", datum: "" },
    { id: "token_info_snapshot", label: "gt_score, holders, developer holding (token info)", reason:
      "leakage: the token info is read at download time, days after creation, and these fields depend on what happened since", datum: "" },
    { id: "transfer_hook", label: "Token-2022 transfer hook", reason: `too rare: fewer than ${MIN_GROUP} per group in any launchpad`,
      datum: `${hooks.length} of ${census.length} mints (${pct(hooks.length, census.length)}), launchpads: ${hookLps.join(", ") || "none"}` },
    { id: "graduated_1h", label: "Graduated before the end of hour 0 (Q2)", reason:
      "redundant with Q1: graduating in the first hour requires volume (dropped before seeing the real data)", datum: q2Datum },
    { id: "socials", label: "Website / X / Telegram listed (token info)", reason:
      "leakage by reverse causation: a token that survives tends to ADD socials later, and the token info has no date per field", datum: "" },
  ];
}

export function main(argv: string[], root = REPO_ROOT, now = () => new Date()) {
  let lote = "test";
  for (let i = 0; i < argv.length; i++) { if (argv[i] === "--lote" && argv[i + 1]) lote = argv[++i]!; else throw new Error(`unknown argument: ${argv[i]}`); }
  const dir = outDir(root, lote);
  const tokens = jsonl<TokenRow>(path.join(dir, "tokens.jsonl"));
  const sampling = checkSamplingFractions(tokens); // throws → nothing written
  const series = new Map(jsonl<{ mint: string; h0: number; volumes: number[] }>(path.join(dir, "series.jsonl")).map((s) => [s.mint, s]));
  const census = loadCensus(root);
  const byMint = new Map(census.rows.map((c) => [c.mint, c]));
  const inputs = signalInputs(tokens, series, byMint); // only hour 0 crosses into the signals
  const spikeF = JSON.parse(fs.readFileSync(path.join(root, "data/raw/spike/f/summary.json"), "utf8"));
  const isTest = lote === "test";
  const generated_at = now().toISOString();
  const note = isTest ? "TEST SAMPLE, NOT THE STUDY: run/test of 6-dic, 50 random tokens per launchpad from cohort 12-02 (pilots excluded). " : "";
  const signals = SCHEMAS.signals.parse(buildSignals(tokens, inputs, excludedBeforeTesting(census.rows, census.files, spikeF, q2OverlapDatum(root)), {
    schema_version: 1, generated_at, generator: "scripts/pipeline/derive-signals.ts",
    query: `${note}data/derived/${lote}/tokens.jsonl (deathOf, X = 10 USD) + series hour 0 + pools/multi completed_at + on-chain census (${census.files.join(", ")})`,
    params: { lote, test_sample: isTest, pumpfun_fractions: sampling.by_cohort, landmark_h: 1, horizons_h: { P1: P1_HORIZON_H, P2: P2_HORIZON_H, P2_descriptive: P2_SECONDARY_H },
      min_group: MIN_GROUP, m: M_TESTS, page_bootstrap: { ...SIGNAL_BOOTSTRAP, launchpads: ["pump-fun"] },
      pairs: SIGNAL_DEFS.map((d) => ({ id: d.id, question: d.question, launchpads: d.launchpads })), plan: "docs/signals-plan.md" },
  }));
  const contrastF = JSON.parse(fs.readFileSync(path.join(root, "data/raw/rpc/census-union.summary.json"), "utf8")).contrast_f; // census-analyze.ts
  const chain = SCHEMAS.chain.parse(buildChain(census.rows, contrastF.rows as ContrastFRow[], {
    schema_version: 1, generated_at, generator: "scripts/pipeline/derive-signals.ts",
    query: `getMultipleAccounts (Helius, jsonParsed) of every mint in the cohort snapshots: ${census.files.join(", ")}; contrast (b): ${contrastF.source} vs the census`,
    params: { census_files: census.files, contrast_source: contrastF.source, includes_pilot_mints: true },
  }));
  writeJsonAtomic(path.join(dir, "signals.json"), signals);
  writeJsonAtomic(path.join(dir, "chain.json"), chain);
  return { dir, signals, chain };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const r = main(process.argv.slice(2)); console.log(`derive-signals: ${r.signals.signals.length} tests, ${r.chain.meta.n} census mints → ${path.relative(REPO_ROOT, r.dir)}/{signals,chain}.json (0 calls)`); }
  catch (e) { console.error(`derive-signals: ${(e as Error).message}`); process.exitCode = 1; }
}
