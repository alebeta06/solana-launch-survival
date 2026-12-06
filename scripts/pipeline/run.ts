// Execution pipeline, stages 1 → 1b → 2 → 3 (+ 3b) by blocks of 50 (docs/pipeline-plan.md § a, d, e, f).
//   node --import tsx scripts/pipeline/run.ts --lote <name> [--dry-run] [--limit N] [--seed S] [--cohort 12-02]…
//        [--stage2 tp|both] [--tokeninfo N] [--concurrency K] [--sink derived]
// --stage2: tp (default) = tokens/{mint}/pools for every token (H-TM rejected on 6-dic, data/derived/htm/htm-report.md);
// both = tp + tokens/multi (only to feed htm-compare.ts). tokens/multi alone (tm) is not offered here.
// Input: data/raw/pipeline/run/<lote>/population.jsonl (scripts/pipeline/population.ts). Output: checkpoints in the same folder.
// --dry-run reads the checkpoints and the ledger only: it never creates the HTTP client.
// Exit codes: 0 done · 1 error/interrupted · 2 budget cap · 3 consecutive 429. Ctrl+C once = stop launching (in-flight calls
// finish and are recorded); twice = immediate exit (≤ concurrency calls repeat on relaunch).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT } from "../lib/budget.js";
import { createClient, PIPELINE_SCOPE, type CgClient } from "../lib/cg.js";
import { limitPerLaunchpad, type PopulationRow } from "./lib/population.js";
import { planLote, runLote, tokeninfoSample, type Plan, type Stage2 } from "./lib/run-lote.js";

export interface Args { lote: string; dryRun: boolean; limit?: number; seed: number; cohorts: string[]; stage2: Stage2; tokeninfo: number; concurrency: number; sink: "derived" }

export function parseArgs(argv: string[]): Args {
  const a: Args = { lote: "", dryRun: false, seed: 20261206, cohorts: [], stage2: "tp", tokeninfo: 0, concurrency: 4, sink: "derived" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!, v = argv[i + 1];
    const need = () => { if (v === undefined) throw new Error(`${k} needs a value`); i++; return v; };
    if (k === "--lote") a.lote = need();
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--limit") a.limit = Number(need());
    else if (k === "--seed") a.seed = Number(need());
    else if (k === "--cohort") a.cohorts.push(need());
    else if (k === "--stage2") { const s = need(); if (s !== "tp" && s !== "both") throw new Error("--stage2 must be tp or both (tokens/multi alone was rejected as H-TM: see data/derived/htm/htm-report.md)"); a.stage2 = s; }
    else if (k === "--tokeninfo") a.tokeninfo = Number(need());
    else if (k === "--concurrency") a.concurrency = Number(need());
    else if (k === "--sink") { const s = need(); if (s !== "derived") throw new Error("--sink: only 'derived' exists until stages 4–6 are written (never data/findings from a test)"); a.sink = s; }
    else throw new Error(`unknown argument: ${k}`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(a.lote)) throw new Error("--lote <name> is required (letters, digits, _ or -)");
  if (a.limit !== undefined && !(Number.isInteger(a.limit) && a.limit > 0)) throw new Error("--limit must be a positive integer");
  if (!(Number.isInteger(a.concurrency) && a.concurrency >= 1 && a.concurrency <= 5)) throw new Error("--concurrency must be 1–5");
  if (!(Number.isInteger(a.tokeninfo) && a.tokeninfo >= 0)) throw new Error("--tokeninfo must be a non-negative integer");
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

const ledgerUsage = () => {
  const by: Record<string, number> = {};
  let total = 0;
  if (fs.existsSync(PIPELINE_SCOPE.ledgerPath))
    for (const l of fs.readFileSync(PIPELINE_SCOPE.ledgerPath, "utf8").split("\n")) if (l.trim()) { total++; const q = (JSON.parse(l) as { question: string }).question; by[q] = (by[q] ?? 0) + 1; }
  return { total, by };
};

export function formatPlan(p0: Plan, p2: Plan): string {
  const used = ledgerUsage();
  const L: string[] = [`dry run: ${p0.tokens} tokens in ${p0.blocks} blocks (no client created, no call made)`, ""];
  L.push("| question | known | estimated (o = 0 … 0.2) | total (o = 0 … 0.2) | used | sub-budget | left after |");
  L.push("|---|---|---|---|---|---|---|");
  for (const q of ["graduation", "tokenpools", "ohlcv", "tokeninfo"] as const) {
    const k = p0.calls[q].known, e0 = Math.ceil(p0.calls[q].estimated), e2 = Math.ceil(p2.calls[q].estimated);
    const cap = PIPELINE_SCOPE.subBudgets[q]!, u = used.by[q] ?? 0;
    L.push(`| ${q} | ${k} | ${e0} … ${e2} | ${k + e0} … ${k + e2} | ${u} | ${cap} | ${cap - u - k - e2} |`);
  }
  L.push(`| **total** | | | **${p0.total} … ${p2.total}** | ${used.total} | ${PIPELINE_SCOPE.totalCap} | ${PIPELINE_SCOPE.totalCap - used.total - p2.total} |`);
  const h = (n: number, rpm: number) => `${(n / rpm / 60).toFixed(2)} h`;
  L.push("", `duration: at 300 RPM ${h(p0.total, 300)} … ${h(p2.total, 300)} · at 130 RPM (serial, measured 113–149) ${h(p0.total, 130)} … ${h(p2.total, 130)}`);
  L.push("estimates: destinations from GRAD_RATE (spike.md § e) until pools/multi is known; extra pools = o per token until stage 2 is known; tokens/{mint}/pools page 2 and stale pools/multi refreshes not counted.");
  return L.join("\n");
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
    deps.out(formatPlan(planLote(dir, rows, a.stage2, tokeninfo, 0), planLote(dir, rows, a.stage2, tokeninfo, 0.2)));
    return 0;
  }
  lockSelection(dir, rows);
  const client = deps.createClient({ scope: PIPELINE_SCOPE, log: deps.err });
  let interrupts = 0;
  const onSig = () => { interrupts++; if (interrupts > 1) process.exit(1); deps.err("signal: stopping after the calls in flight (again = exit now)"); };
  process.on("SIGINT", onSig); process.on("SIGTERM", onSig);
  const history: { t: number; calls: number }[] = [];
  const startCalls = client.usage().total;
  const ticker = setInterval(() => {
    const t = Date.now(), calls = client.usage().total;
    history.push({ t, calls });
    while (history.length && history[0]!.t < t - 5 * 60_000) history.shift();
    const rpm = history.length > 1 ? ((calls - history[0]!.calls) / ((t - history[0]!.t) / 60_000)) : 0;
    let prog: { blocks_done?: number; blocks_total?: number } = {};
    try { prog = JSON.parse(fs.readFileSync(path.join(dir, "progress.json"), "utf8")); } catch { /* first block */ }
    const left = planLote(dir, rows, a.stage2, tokeninfo, 0.2).total;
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
