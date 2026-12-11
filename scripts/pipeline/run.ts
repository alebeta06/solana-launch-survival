// Execution pipeline, stages 1 → 1b → 2 → 3 (+ 3b) by blocks of 50 (docs/pipeline-plan.md § a, d, e, f).
//   node --import tsx scripts/pipeline/run.ts --lote <name> [--dry-run] [--limit N] [--seed S] [--cohort 12-02]…
//        [--stage2 tp|both] [--tokeninfo N] [--concurrency K] [--sink derived] [--inferred-tokens N (dry run only)]
// --stage2: tp (default) = tokens/{mint}/pools for every token (H-TM rejected on 6-dic, data/derived/htm/htm-report.md);
// both = tp + tokens/multi (only to feed htm-compare.ts). tokens/multi alone (tm) is not offered here.
// Input: data/raw/pipeline/run/<lote>/population.jsonl (scripts/pipeline/population.ts). Output: checkpoints in the same folder.
// --dry-run reads the checkpoints and the ledger only: it never creates the HTTP client.
// Exit codes: 0 done · 1 error/interrupted · 2 budget cap · 3 consecutive 429 · 5 5xx/408/network error after the patient retries (cg.ts)
// (4 = --dry-run --check-budget over budget). Ctrl+C once = stop launching (in-flight calls
// finish and are recorded); twice = immediate exit (≤ concurrency calls repeat on relaunch).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT } from "../lib/budget.js";
import { createClient, PIPELINE_SCOPE, type CgClient } from "../lib/cg.js";
import { limitPerLaunchpad, type PopulationRow } from "./lib/population.js";
import { planLote, runLote, tokeninfoSample, type Plan, type Stage2 } from "./lib/run-lote.js";

export interface Args { lote: string; dryRun: boolean; checkBudget: boolean; limit?: number; seed: number; cohorts: string[]; stage2: Stage2; tokeninfo: number; concurrency: number; sink: "derived"; inferredTokens: number }

export function parseArgs(argv: string[]): Args {
  const a: Args = { lote: "", dryRun: false, checkBudget: false, seed: 20261206, cohorts: [], stage2: "tp", tokeninfo: 0, concurrency: 4, sink: "derived", inferredTokens: 0 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!, v = argv[i + 1];
    const need = () => { if (v === undefined) throw new Error(`${k} needs a value`); i++; return v; };
    if (k === "--lote") a.lote = need();
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--check-budget") a.checkBudget = true;
    else if (k === "--limit") a.limit = Number(need());
    else if (k === "--seed") a.seed = Number(need());
    else if (k === "--cohort") a.cohorts.push(need());
    else if (k === "--stage2") { const s = need(); if (s !== "tp" && s !== "both") throw new Error("--stage2 must be tp or both (tokens/multi alone was rejected as H-TM: see data/derived/htm/htm-report.md)"); a.stage2 = s; }
    else if (k === "--tokeninfo") a.tokeninfo = Number(need());
    else if (k === "--concurrency") a.concurrency = Number(need());
    else if (k === "--inferred-tokens") a.inferredTokens = Number(need());
    else if (k === "--sink") { const s = need(); if (s !== "derived") throw new Error("--sink: only 'derived' exists until stages 4–6 are written (never data/findings from a test)"); a.sink = s; }
    else throw new Error(`unknown argument: ${k}`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(a.lote)) throw new Error("--lote <name> is required (letters, digits, _ or -)");
  if (a.limit !== undefined && !(Number.isInteger(a.limit) && a.limit > 0)) throw new Error("--limit must be a positive integer");
  if (!(Number.isInteger(a.concurrency) && a.concurrency >= 1 && a.concurrency <= 5)) throw new Error("--concurrency must be 1–5");
  if (!(Number.isInteger(a.tokeninfo) && a.tokeninfo >= 0)) throw new Error("--tokeninfo must be a non-negative integer");
  if (!(Number.isInteger(a.inferredTokens) && a.inferredTokens >= 0)) throw new Error("--inferred-tokens must be a non-negative integer");
  if (a.inferredTokens && !a.dryRun) throw new Error("--inferred-tokens is for --dry-run only");
  if (a.checkBudget && !a.dryRun) throw new Error("--check-budget is for --dry-run only");
  return a;
}

/**
 * The rows a lote runs on are fixed at its first real run (run-rows.jsonl): block ids depend on them, so a relaunch with
 * another --limit/--cohort/--seed would ask everything again under new keys. A different selection is refused.
 */
export function lockSelection(dir: string, rows: readonly PopulationRow[]): "written" | "same" {
  const file = path.join(dir, "run-rows.jsonl");
  const text = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  if (fs.existsSync(file)) {
    if (fs.readFileSync(file, "utf8") !== text) throw new Error(`lote ${path.basename(dir)} was started with another selection (run-rows.jsonl differs): relaunch with the same --limit/--cohort/--seed, or use a new --lote`);
    return "same";
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${file}.tmp-${process.pid}`, text);
  fs.renameSync(`${file}.tmp-${process.pid}`, file);
  return "written";
}

export function loadRows(dir: string, a: Args): PopulationRow[] {
  const file = path.join(dir, "population.jsonl");
  if (!fs.existsSync(file)) throw new Error(`${path.relative(REPO_ROOT, file)} missing: run scripts/pipeline/population.ts --lote ${a.lote} first`);
  let rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as PopulationRow);
  if (a.cohorts.length) rows = rows.filter((r) => a.cohorts.some((c) => r.cohort === c || r.cohort.endsWith(`-${c}`)));
  if (a.limit !== undefined) rows = limitPerLaunchpad(rows, a.limit, a.seed);
  return rows;
}

export const ledgerUsage = () => {
  const by: Record<string, number> = {};
  let total = 0;
  if (fs.existsSync(PIPELINE_SCOPE.ledgerPath))
    for (const l of fs.readFileSync(PIPELINE_SCOPE.ledgerPath, "utf8").split("\n")) if (l.trim()) { total++; const q = (JSON.parse(l) as { question: string }).question; by[q] = (by[q] ?? 0) + 1; }
  return { total, by };
};

/** Pace used to estimate durations: limiter 450 RPM, 4 in flight; [medido] latency + slot wait 0,571 s mean (n = 730, 6-dic) → ≤ 4 × 60 / 0,571 ≈ 420. */
export const PLAN_RPM = 420;

export interface Scenario { label: string; plan: Plan }

/** Pending calls by sub-budget for one or more scenarios of `o` (the first is the one the "left after" column uses). */
export function formatPlan(scenarios: readonly Scenario[], inferredTokens = 0): string {
  const used = ledgerUsage();
  const p0 = scenarios[0]!.plan;
  const L: string[] = [`dry run: ${p0.tokens} tokens in ${p0.blocks} blocks${inferredTokens ? ` (${inferredTokens} of them [inferido], not on disk)` : ""} (no client created, no call made)`, ""];
  L.push(`| question | known | ${scenarios.map((s) => `estimated (${s.label})`).join(" | ")} | ${scenarios.map((s) => `total (${s.label})`).join(" | ")} | used | sub-budget | left after (${scenarios.at(-1)!.label}) |`);
  L.push(`|---|---|${scenarios.map(() => "---|").join("")}${scenarios.map(() => "---|").join("")}---|---|---|`);
  for (const q of ["graduation", "tokenpools", "ohlcv", "tokeninfo"] as const) {
    const k = p0.calls[q].known, est = scenarios.map((s) => Math.ceil(s.plan.calls[q].estimated));
    const cap = PIPELINE_SCOPE.subBudgets[q]!, u = used.by[q] ?? 0;
    L.push(`| ${q} | ${k} | ${est.join(" | ")} | ${est.map((e) => k + e).join(" | ")} | ${u} | ${cap} | ${cap - u - k - est.at(-1)!} |`);
  }
  L.push(`| **total** | | ${scenarios.map(() => "").join(" | ")} | ${scenarios.map((s) => `**${s.plan.total}**`).join(" | ")} | ${used.total} | ${PIPELINE_SCOPE.totalCap} | ${PIPELINE_SCOPE.totalCap - used.total - scenarios.at(-1)!.plan.total} |`);
  const h = (n: number, rpm: number) => `${(n / rpm / 60).toFixed(2)} h`;
  L.push("", `duration at ${PLAN_RPM} RPM: ${scenarios.map((s) => `${s.label} ${h(s.plan.total, PLAN_RPM)}`).join(" · ")}`);
  L.push("estimates: destinations from GRAD_RATE (spike.md § e) until pools/multi is known; extra pools = o per token until stage 2 is known; tokens/{mint}/pools page 2 and stale pools/multi refreshes not counted.");
  return L.join("\n");
}

/** Exit code of `--dry-run --check-budget` when the pending calls (worst scenario) do not fit in what is left. */
export const EXIT_OVER_BUDGET = 4;

/**
 * Machine-readable plan (one line, "plan-json: {...}") for scripts/night/*.sh: pending calls of the WORST scenario (the last one)
 * per sub-budget, what is left of each, and whether everything fits (per sub-budget and in total).
 */
export function planJson(scenarios: readonly Scenario[], used: { total: number; by: Record<string, number> }) {
  const p = scenarios.at(-1)!.plan;
  const by = Object.fromEntries((["graduation", "tokenpools", "ohlcv", "tokeninfo"] as const).map((q) => {
    const pending = p.calls[q].known + Math.ceil(p.calls[q].estimated), left = PIPELINE_SCOPE.subBudgets[q]! - (used.by[q] ?? 0);
    return [q, { pending, left, fits: pending <= left }];
  }));
  const left = PIPELINE_SCOPE.totalCap - used.total;
  return { scenario: scenarios.at(-1)!.label, pending: p.total, left, by, fits: p.total <= left && Object.values(by).every((x) => x.fits) };
}

/** `o` by launchpad measured by scripts/pipeline/o-measure.ts (null if the file is not there). */
export function loadO(root: string): { file: string; generated_at: string; o: Record<string, number>; o_high: Record<string, number> } | null {
  const file = path.join(root, "data/derived/htm/o-by-launchpad.json");
  if (!fs.existsSync(file)) return null;
  const j = JSON.parse(fs.readFileSync(file, "utf8")) as { generated_at: string; e2e: { by_launchpad: Record<string, { o: number; o_high: number }> } };
  const by = Object.entries(j.e2e.by_launchpad);
  return { file: path.relative(root, file), generated_at: j.generated_at, o: Object.fromEntries(by.map(([k, v]) => [k, v.o])), o_high: Object.fromEntries(by.map(([k, v]) => [k, v.o_high])) };
}

/** [inferido] N synthetic tokens split by the launchpad mix of `rows` (largest remainder), for captures not yet on disk. */
export function inferredRows(rows: readonly PopulationRow[], n: number): PopulationRow[] {
  if (n <= 0) return [];
  if (!rows.length) throw new Error("--inferred-tokens needs real rows to take the launchpad mix from");
  const count = new Map<string, number>();
  for (const r of rows) count.set(r.launchpad, (count.get(r.launchpad) ?? 0) + 1);
  const share = [...count].map(([lp, c]) => ({ lp, exact: (n * c) / rows.length }));
  const alloc = share.map((s) => ({ ...s, k: Math.floor(s.exact) }));
  let left = n - alloc.reduce((s, a) => s + a.k, 0);
  for (const a of [...alloc].sort((x, y) => (y.exact - y.k) - (x.exact - x.k) || x.lp.localeCompare(y.lp))) { if (left <= 0) break; a.k++; left--; }
  return alloc.flatMap((a) => Array.from({ length: a.k }, (_, i) => ({ mint: `inferred:${a.lp}:${i}`, pool_address: `inferred-pool:${a.lp}:${i}`, launchpad: a.lp,
    cohort: "inferred", capture_file: "", pool_created_at: "", captured_at: "", age_at_capture_h: 0, page: null, cluster: null, sampling_fraction: 1, weight: 1 } as unknown as PopulationRow)));
}

export interface Deps {
  createClient: (opts: Parameters<typeof createClient>[0]) => Pick<CgClient, "getWithEvidence" | "usage" | "close">;
  out: (s: string) => void;
  err: (s: string) => void;
  /** Repository root (tests point it to a temporary folder). */
  root?: string;
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const a = parseArgs(argv);
  const dir = path.join(deps.root ?? REPO_ROOT, "data/raw/pipeline/run", a.lote);
  const rows = loadRows(dir, a);
  const tokeninfo = tokeninfoSample(rows, a.tokeninfo, a.seed);
  if (a.dryRun) {
    try { const f = path.join(dir, "run-rows.jsonl"); if (fs.existsSync(f) && fs.readFileSync(f, "utf8") !== rows.map((r) => JSON.stringify(r)).join("\n") + "\n") deps.out("WARNING: this lote was started with another selection; a real run with these arguments would be refused."); } catch { /* read-only hint */ }
    const all = rows.concat(inferredRows(rows, a.inferredTokens));
    const m = loadO(deps.root ?? REPO_ROOT);
    const sc: Scenario[] = m
      ? [{ label: "o measured", plan: planLote(dir, all, a.stage2, tokeninfo, m.o) }, { label: "o high", plan: planLote(dir, all, a.stage2, tokeninfo, m.o_high) }]
      : [{ label: "o = 0", plan: planLote(dir, all, a.stage2, tokeninfo, 0) }, { label: "o = 0.2", plan: planLote(dir, all, a.stage2, tokeninfo, 0.2) }];
    deps.out(formatPlan(sc, a.inferredTokens));
    const pj = planJson(sc, ledgerUsage());
    deps.out(`plan-json: ${JSON.stringify(pj)}`);
    if (a.checkBudget && !pj.fits) { deps.out(`OVER BUDGET: ${pj.pending} pending (${pj.scenario}) vs ${pj.left} left, or a sub-budget short: ${JSON.stringify(pj.by)}`); return EXIT_OVER_BUDGET; }
    deps.out(m ? `o by launchpad from ${m.file} (${m.generated_at}): ${Object.entries(m.o).map(([k, v]) => `${k} ${v}`).join(" · ")}; high: ${Object.entries(m.o_high).map(([k, v]) => `${k} ${v}`).join(" · ")}` : "o: no measured file (data/derived/htm/o-by-launchpad.json): generic 0 … 0.2");
    return 0;
  }
  lockSelection(dir, rows);
  // A lock left by a dead run.ts (killed by a Windows update, a closed terminal…) is released and logged; a live one still fails.
  const client = deps.createClient({ scope: PIPELINE_SCOPE, log: deps.err, reclaimStaleLock: true });
  let interrupts = 0;
  const onSig = () => { interrupts++; if (interrupts > 1) process.exit(1); deps.err("signal: stopping after the calls in flight (again = exit now)"); };
  process.on("SIGINT", onSig); process.on("SIGTERM", onSig);
  const oLive = loadO(deps.root ?? REPO_ROOT)?.o_high ?? 0.2; // ETA errs long
  const history: { t: number; calls: number }[] = [];
  const startCalls = client.usage().total;
  const ticker = setInterval(() => {
    const t = Date.now(), calls = client.usage().total;
    history.push({ t, calls });
    while (history.length && history[0]!.t < t - 5 * 60_000) history.shift();
    const rpm = history.length > 1 ? ((calls - history[0]!.calls) / ((t - history[0]!.t) / 60_000)) : 0;
    let prog: { blocks_done?: number; blocks_total?: number } = {};
    try { prog = JSON.parse(fs.readFileSync(path.join(dir, "progress.json"), "utf8")); } catch { /* first block */ }
    const left = planLote(dir, rows, a.stage2, tokeninfo, oLive).total;
    deps.err(`[progress ${new Date(t).toISOString()}] blocks ${prog.blocks_done ?? 0}/${prog.blocks_total ?? "?"} · calls this run ${calls - startCalls} · ledger ${calls} · ${rpm.toFixed(0)} RPM (5 min) · ~${left} calls left · ETA ${rpm > 0 ? (left / rpm / 60).toFixed(2) + " h" : "?"}`);
  }, 60_000);
  ticker.unref();
  try {
    const r = await runLote(client, { dir, rows, stage2: a.stage2, tokeninfo, concurrency: a.concurrency, log: deps.err, cancelled: () => interrupts > 0 });
    deps.out(`run ${a.lote}: ${r.reason} (exit ${r.exitCode}) · blocks ${r.blocksDone}/${r.blocksTotal}${r.stopMessage ? ` · ${r.stopMessage}` : ""}`);
    return r.exitCode;
  } finally {
    clearInterval(ticker);
    process.off("SIGINT", onSig); process.off("SIGTERM", onSig);
    client.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), { createClient, out: (s) => console.log(s), err: (s) => console.error(s) })
    .then((code) => { process.exitCode = code; })
    .catch((e) => { console.error(`run: ${(e as Error).message}`); process.exitCode = 1; });
}
