// H-TM test (docs/pipeline-plan.md § H-TM): tokens/multi?include=top_pools against tokens/{mint}/pools.
//   node --import tsx scripts/pipeline/htm-compare.ts [--e2e test|none] [--dry-run] [--concurrency K]
// Tokens: the 104 of data/raw/pipeline/run/htm/htm-sample.json (asked here) + the end-to-end lote (already asked by
// run.ts --stage2 both; read from its checkpoints, no new call). For the sample, 1 OHLCV `day` call per extra pool
// (token as base) to know whether it ever traded; for the e2e tokens, the OHLCV `hour` run.ts already fetched.
// Writes data/derived/htm/htm-report.{json,md}. Exit codes as run.ts (0 done · 1 error · 2 cap · 3 429).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT } from "../lib/budget.js";
import { createClient, PIPELINE_SCOPE, type CgClient } from "../lib/cg.js";
import { Checkpoint, writeJsonAtomic, type CheckpointLine } from "./lib/checkpoint.js";
import { extraPools, type PoolRec, type TokenMultiRec } from "./lib/cg-parse.js";
import { compareToken, decide, type TokenComparison, type TokenInput } from "./lib/htm.js";
import type { PopulationRow } from "./lib/population.js";
import { BLOCK_SIZE, fetchOhlcv, fetchTokenPools, fetchTokensMulti, INACTIVE, loteView, type ApiClient } from "./lib/run-lote.js";
import { runStage, type RunResult, type Task } from "./lib/runner.js";

interface SampleEntry { mint: string; launchpad: string | null; group: string; curve: string | null; destination: string | null; extra_pools?: { address: string }[] }
export interface Args { e2e: string; dryRun: boolean; concurrency: number }

export function parseArgs(argv: string[]): Args {
  const a: Args = { e2e: "test", dryRun: false, concurrency: 3 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!, v = argv[i + 1];
    const need = () => { if (v === undefined) throw new Error(`${k} needs a value`); i++; return v; };
    if (k === "--e2e") a.e2e = need();
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--concurrency") a.concurrency = Number(need());
    else throw new Error(`unknown argument: ${k}`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(a.e2e)) throw new Error("--e2e <lote name|none>");
  if (!(Number.isInteger(a.concurrency) && a.concurrency >= 1 && a.concurrency <= 5)) throw new Error("--concurrency must be 1–5");
  return a;
}

const batchKey = (mints: string[]) => `tm:${crypto.createHash("sha1").update(mints.join(",")).digest("hex").slice(0, 12)}`;
const batches = (mints: string[]) => Array.from({ length: Math.ceil(mints.length / BLOCK_SIZE) }, (_, i) => mints.slice(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE));

function sampleState(cp: Checkpoint, sample: SampleEntry[]) {
  const tm = new Map<string, TokenMultiRec | null>();
  const tmAsked = new Set<string>();
  for (const b of batches(sample.map((s) => s.mint))) {
    const l = cp.get(batchKey(b));
    if (l?.status !== "ok") continue;
    const tokens = l.tokens as Record<string, TokenMultiRec>;
    for (const m of b) { tmAsked.add(m); tm.set(m, tokens[m] ?? null); }
  }
  const tp = new Map<string, PoolRec[]>();
  for (const s of sample) { const l = cp.get(`tp:${s.mint}`); if (l?.status === "ok") tp.set(s.mint, l.pools as PoolRec[]); }
  /** extra pools (base = token) by token, from both answers; null until both answers are in */
  const extras = (s: SampleEntry) => {
    if (!tmAsked.has(s.mint) || !tp.has(s.mint)) return null;
    const t = tm.get(s.mint) ?? null, ps = tp.get(s.mint)!;
    const baseOf = new Map(ps.map((p) => [p.address, p.base]));
    const tmPools = t ? t.pools.concat(t.top_pool_ids.filter((id) => !t.pools.some((p) => p.address === id)).map((id) => ({ address: id, dex: null, base: null, quote: null, reserve_usd: null, pool_created_at: null, launchpad_details: null }))) : [];
    const all = [...extraPools(s.mint, ps, s.curve!, s.destination), ...extraPools(s.mint, tmPools, s.curve!, s.destination, (a) => baseOf.get(a) ?? null)];
    return [...new Map(all.map((e) => [e.address, e])).values()];
  };
  return { tm, tmAsked, tp, extras };
}

export interface Deps {
  createClient: (opts: Parameters<typeof createClient>[0]) => Pick<CgClient, "getWithEvidence" | "usage" | "close">;
  out: (s: string) => void;
  err: (s: string) => void;
  root?: string;
  now?: () => number;
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const a = parseArgs(argv);
  const root = deps.root ?? REPO_ROOT;
  const now = deps.now ?? Date.now;
  const htmDir = path.join(root, "data/raw/pipeline/run/htm");
  const sampleDoc = JSON.parse(fs.readFileSync(path.join(htmDir, "htm-sample.json"), "utf8")) as { tokens: SampleEntry[] };
  let sample = sampleDoc.tokens;
  for (const s of sample) if (!s.curve) throw new Error(`htm-sample.json: ${s.mint} without curve (regenerate it with htm-sample.ts)`);

  // end-to-end tokens (read only)
  let e2e: ReturnType<typeof loteView> = [];
  if (a.e2e !== "none") {
    const dir = path.join(root, "data/raw/pipeline/run", a.e2e);
    const popFile = path.join(dir, "run-rows.jsonl"); // the rows run.ts actually ran on (block ids depend on them)
    if (!fs.existsSync(popFile)) throw new Error(`${path.relative(root, popFile)} missing: run run.ts --lote ${a.e2e} first (or pass --e2e none)`);
    const rows = fs.readFileSync(popFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as PopulationRow);
    e2e = loteView(dir, rows).filter((t) => t.tm !== undefined && t.tp !== undefined); // only tokens asked with both endpoints
    const inE2e = new Set(e2e.map((t) => t.mint));
    sample = sample.filter((s) => !inE2e.has(s.mint)); // never count a token twice
  }

  const cp = new Checkpoint(path.join(htmDir, "htm.jsonl"), deps.err);
  if (a.dryRun) {
    cp.load({ readOnly: true });
    const st = sampleState(cp, sample);
    const tmCalls = batches(sample.map((s) => s.mint)).filter((b) => !cp.has(batchKey(b))).length;
    const tpCalls = sample.filter((s) => !cp.has(`tp:${s.mint}`)).length;
    let odKnown = 0, odPending = 0;
    for (const s of sample) {
      const ex = st.extras(s);
      if (ex) odKnown += ex.filter((e) => e.base_known && !cp.has(`od:${e.address}`)).length;
      else odPending += s.extra_pools?.length ?? 0; // at least the extra pools already seen on disk
    }
    deps.out([
      `htm-compare dry run: ${sample.length} sample tokens + ${e2e.length} end-to-end tokens (no client created, no call made)`, "",
      "| call | pending |", "|---|---|",
      `| tokens/multi?include=top_pools (batches of ${BLOCK_SIZE}) | ${tmCalls} |`,
      `| tokens/{mint}/pools (page 1; + page 2 when a page comes full) | ${tpCalls} |`,
      `| OHLCV day of extra pools | ${odKnown} known + ≥ ${odPending} seen on disk (more if the answers show more) |`,
      `| **total** | **≥ ${tmCalls + tpCalls + odKnown + odPending}** |`,
      "", `end-to-end tokens are read from run/${a.e2e}: 0 calls. Query: include_inactive_source=${INACTIVE.include_inactive_source}.`,
    ].join("\n"));
    return 0;
  }

  const client = deps.createClient({ scope: PIPELINE_SCOPE, log: deps.err });
  const iso = () => new Date(now()).toISOString();
  const stage = async (name: string, tasks: Task[]): Promise<RunResult | null> => {
    if (!tasks.length) return null;
    const r = await runStage({ stage: name, tasks, checkpoint: cp, progressFile: path.join(htmDir, "progress.json"), concurrency: a.concurrency, usage: () => client.usage(), now, log: deps.err });
    return r.exitCode === 0 ? null : r;
  };
  try {
    cp.load();
    // 1. both endpoints for the sample
    const t1: Task[] = [
      ...batches(sample.map((s) => s.mint)).map((b) => ({ key: batchKey(b), run: async () => ({ t_request: iso(), ...(await fetchTokensMulti(client as ApiClient, b)) }) })),
      ...sample.map((s) => ({ key: `tp:${s.mint}`, run: async () => ({ t_request: iso(), ...(await fetchTokenPools(client as ApiClient, s.mint)) }) })),
    ];
    let r = await stage("htm-token-pools", t1);
    if (r) { deps.out(`htm-compare: ${r.reason} (exit ${r.exitCode})${r.stopMessage ? ` · ${r.stopMessage}` : ""}`); return r.exitCode; }
    // 2. OHLCV day of every extra pool whose base is the token
    let st = sampleState(cp, sample);
    const pools = new Map<string, string>();
    for (const s of sample) for (const e of st.extras(s) ?? []) if (e.base_known) pools.set(e.address, s.mint);
    r = await stage("htm-ohlcv-day", [...pools].map(([pool, mint]) => ({ key: `od:${pool}`, run: async () => ({ mint, t_request: iso(), ...(await fetchOhlcv(client as ApiClient, pool, "day")) }) })));
    if (r) { deps.out(`htm-compare: ${r.reason} (exit ${r.exitCode})${r.stopMessage ? ` · ${r.stopMessage}` : ""}`); return r.exitCode; }
    st = sampleState(cp, sample);

    // 3. compare and decide
    const od = (pool: string) => { const l = cp.get(`od:${pool}`) as (CheckpointLine & { volume_usd?: number }) | undefined; return l === undefined ? undefined : l.status === "ok" ? l.volume_usd! : null; };
    const inputs: TokenInput[] = [
      ...sample.map((s) => ({ mint: s.mint, launchpad: s.launchpad, set: "sample" as const, curve: s.curve!, destination: s.destination, tm: st.tm.get(s.mint) ?? null, tp: st.tp.get(s.mint) ?? [], volume: od })),
      ...e2e.map((t) => ({ mint: t.mint, launchpad: t.launchpad, set: "e2e" as const, curve: t.curve, destination: t.destination, tm: t.tm ?? null, tp: t.tp!, volume: (p: string) => t.volume.get(p) })),
    ];
    const missingTp = sample.filter((s) => !st.tp.has(s.mint)).map((s) => s.mint);
    const rows = inputs.filter((i) => !missingTp.includes(i.mint)).map(compareToken);
    const report = buildReport(rows, { generated_at: iso(), e2e_lote: a.e2e, sample_tokens: sample.length, e2e_tokens: e2e.length, sample_without_tp_answer: missingTp, ledger: client.usage() });
    const outDir = path.join(root, "data/derived/htm");
    fs.mkdirSync(outDir, { recursive: true });
    writeJsonAtomic(path.join(outDir, "htm-report.json"), report);
    fs.writeFileSync(path.join(outDir, "htm-report.md"), reportMd(report));
    deps.out(`htm-compare: ${report.decision.accepted ? "H-TM ACCEPTED" : "H-TM REJECTED → R1"} (${report.decision.rule}) · ${report.decision.why}`);
    return 0;
  } finally {
    client.close();
  }
}

export function buildReport(rows: TokenComparison[], meta: { generated_at: string } & Record<string, unknown>) {
  const decision = decide(rows);
  const count = (f: (r: TokenComparison) => boolean) => rows.filter(f).length;
  return {
    ...meta,
    query: { tokens_multi: "include=top_pools&include_inactive_source=true", token_pools: "include_inactive_source=true&page=N", volume: "sample: OHLCV day, limit 1000 · e2e: OHLCV hour from run.ts" },
    rule: "≥ 10 tokens with volume outside curve+destination → accept iff ≥ 99 % same extra set and 100 % of volume tokens covered; < 10 → accept and publish the bound (k = 0: 3/n; k > 0: Clopper-Pearson 95 %). Unknown volume counts as volume.",
    n: { compared: rows.length, sample: count((r) => r.set === "sample"), e2e: count((r) => r.set === "e2e"),
      with_extra_tp: count((r) => r.extras_tp.length > 0), with_extra_tm: count((r) => r.extras_tm.length > 0),
      with_volume_outside: decision.n_with_volume_outside, same_set: decision.n_same_set,
      tm_token_absent: count((r) => !r.tm_found), tm_single_top_pool: count((r) => r.tm_top_pools === 1),
      missed_by_tm: decision.k_missed_by_tm, missed_by_tp: count((r) => r.missed_by_tp.length > 0),
      base_unknown: count((r) => r.base_unknown.length > 0), volume_unknown: count((r) => r.volume_unknown.length > 0) },
    /** o = extra pools per token according to tokens/{mint}/pools, on the end-to-end tokens (random, not forced) */
    o_e2e: (() => { const e = rows.filter((r) => r.set === "e2e"); const k = e.reduce((s, r) => s + r.extras_tp.length, 0); return { extra_pools_tp: k, tokens: e.length, o: e.length ? k / e.length : null }; })(),
    decision,
    discrepancies: rows.filter((r) => !r.same_set || r.missed_by_tm.length || r.missed_by_tp.length || r.base_unknown.length || r.volume_unknown.length || !r.tm_found),
  };
}

const pct = (x: number) => `${(100 * x).toFixed(2)} %`;
export function reportMd(r: ReturnType<typeof buildReport>): string {
  const d = r.decision, n = r.n;
  const L = [
    `# H-TM: tokens/multi frente a tokens/{mint}/pools`, "",
    `Generado por \`scripts/pipeline/htm-compare.ts\` el ${r.generated_at}. Datos: \`data/derived/htm/htm-report.json\`.`, "",
    `**Decisión: ${d.accepted ? "se acepta H-TM" : "NO se acepta H-TM → R1"}** (regla ${d.rule === "strict" ? "estricta" : "de cota"}). ${d.why}.`, "",
    "| n | valor |", "|---|---|",
    `| tokens comparados | ${n.compared} (muestra ${n.sample} + punta a punta ${n.e2e}) |`,
    `| con pools extra según tokens/{mint}/pools | ${n.with_extra_tp} |`,
    `| con pools extra según tokens/multi | ${n.with_extra_tm} |`,
    `| con volumen fuera de la curva y el destino | ${n.with_volume_outside} |`,
    `| mismo conjunto de pools extra | ${n.same_set} (${pct(d.match_rate)}) |`,
    `| tokens/multi pierde un pool con volumen (k) | ${n.missed_by_tm} |`,
    `| tokens/{mint}/pools pierde un pool con volumen | ${n.missed_by_tp} |`,
    `| token ausente en tokens/multi | ${n.tm_token_absent} |`,
    `| tokens/multi con 1 solo pool en top_pools | ${n.tm_single_top_pool} |`,
    `| base desconocida / volumen desconocido | ${n.base_unknown} / ${n.volume_unknown} |`,
    `| \`o\` (pools extra por token, tokens/{mint}/pools, solo punta a punta) | ${r.o_e2e.o === null ? "sin dato" : `${r.o_e2e.extra_pools_tp} / ${r.o_e2e.tokens} = ${r.o_e2e.o.toFixed(3)}`} |`,
  ];
  if (d.bound) L.push("", `**Cota** (${d.bound.method}): k = ${d.bound.k} de n = ${d.bound.n} → fracción de tokens en los que tokens/multi pierde volumen entre ${pct(d.bound.lower)} y ${pct(d.bound.upper)} (95 %).`);
  L.push("", `## Discrepancias (${r.discrepancies.length})`, "", "| token | launchpad | conjunto | solo en tp | solo en tm | perdidos por tm (con volumen) | notas |", "|---|---|---|---|---|---|---|");
  for (const x of r.discrepancies) L.push(`| \`${x.mint}\` | ${x.launchpad ?? "?"} | ${x.set} | ${x.only_tp.join(" ") || "—"} | ${x.only_tm.join(" ") || "—"} | ${x.missed_by_tm.join(" ") || "—"} | ${[!x.tm_found && "ausente en tm", x.tm_top_pools === 1 && "top_pools = 1", x.base_unknown.length && "base desconocida", x.volume_unknown.length && "volumen desconocido"].filter(Boolean).join(", ") || "—"} |`);
  return L.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), { createClient, out: (s) => console.log(s), err: (s) => console.error(s) })
    .then((code) => { process.exitCode = code; })
    .catch((e) => { console.error(`htm-compare: ${(e as Error).message}`); process.exitCode = 1; });
}
