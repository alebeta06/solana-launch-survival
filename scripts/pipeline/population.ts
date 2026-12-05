// Stage 0 CLI (no network, no .env): data/raw/snapshots/cohorts-*.jsonl → <run dir>/population.jsonl + population.summary.json
//   node --import tsx scripts/pipeline/population.ts --lote <name> [--cohort 2026-12-02]… [--limit N] [--seed S]
// --cohort accepts "2026-12-02" or "12-02" and can repeat (default: every capture on disk).
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";
import { buildPopulation, limitPerLaunchpad, pumpfunSampling, type CaptureInput, type CohortRow } from "./lib/population.js";

const SNAP_DIR = path.join(REPO_ROOT, "data/raw/snapshots");
const PILOT_FILE = path.join(REPO_ROOT, "data/raw/pilot/pilot-tokens.json");

function args(argv: string[]) {
  const out = { lote: "", cohorts: [] as string[], limit: undefined as number | undefined, seed: 20261206 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === "--lote" && v) { out.lote = v; i++; }
    else if (a === "--cohort" && v) { out.cohorts.push(v); i++; }
    else if (a === "--limit" && v) { out.limit = Number(v); i++; }
    else if (a === "--seed" && v) { out.seed = Number(v); i++; }
    else throw new Error(`unknown or incomplete argument: ${a}`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(out.lote)) throw new Error("--lote <name> is required (letters, digits, _ or -)");
  return out;
}

const a = args(process.argv.slice(2));
const files = fs.readdirSync(SNAP_DIR).filter((f) => /^cohorts-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
const wanted = (cohort: string) => !a.cohorts.length || a.cohorts.some((c) => cohort === c || cohort.endsWith(`-${c}`));
const captures: CaptureInput[] = [];
for (const f of files) {
  const cohort = f.slice("cohorts-".length, -".jsonl".length);
  if (!wanted(cohort)) continue;
  const rows = fs.readFileSync(path.join(SNAP_DIR, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as CohortRow);
  const summary = JSON.parse(fs.readFileSync(path.join(SNAP_DIR, f.replace(/\.jsonl$/, ".summary.json")), "utf8"));
  captures.push({ cohort, file: path.relative(REPO_ROOT, path.join(SNAP_DIR, f)), rows, pumpfun: pumpfunSampling(summary, rows) });
}
if (!captures.length) throw new Error(`no capture matches --cohort ${a.cohorts.join(", ")}`);
for (const c of a.cohorts) if (!captures.some((x) => x.cohort === c || x.cohort.endsWith(`-${c}`))) throw new Error(`no capture for --cohort ${c}`);

const pilot = JSON.parse(fs.readFileSync(PILOT_FILE, "utf8")) as { tokens: { base_token_mint: string; pool_address: string }[] };
const { rows: all, report } = buildPopulation(captures, {
  mints: new Set(pilot.tokens.map((t) => t.base_token_mint)),
  pools: new Set(pilot.tokens.map((t) => t.pool_address)),
  listed: pilot.tokens.length,
});
const rows = a.limit === undefined ? all : limitPerLaunchpad(all, a.limit, a.seed);

const dir = path.join(REPO_ROOT, "data/raw/pipeline/run", a.lote);
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, "population.jsonl");
const tmp = `${out}.tmp-${process.pid}`;
fs.writeFileSync(tmp, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
fs.renameSync(tmp, out);

const perLaunchpad: Record<string, Record<string, number>> = {};
for (const r of rows) ((perLaunchpad[r.cohort] ??= {})[r.launchpad] = (perLaunchpad[r.cohort]![r.launchpad] ?? 0) + 1);
writeJsonAtomic(path.join(dir, "population.summary.json"), {
  generated_at: new Date().toISOString(),
  generator: "scripts/pipeline/population.ts",
  params: { cohorts: captures.map((c) => c.cohort), limit: a.limit ?? null, seed: a.limit === undefined ? null : a.seed, max_age: "7 d at captured_at (strict <)" },
  inputs: [...captures.map((c) => c.file), path.relative(REPO_ROOT, PILOT_FILE)],
  n_written: rows.length,
  written_per_cohort_launchpad: perLaunchpad,
  report,
});

for (const w of report.warnings) console.error(`warning: ${w}`);
console.log(`population: ${rows.length} tokens → ${path.relative(REPO_ROOT, out)}${a.limit !== undefined ? ` (--limit ${a.limit}, seed ${a.seed}; ${all.length} before the limit)` : ""}`);
for (const [cohort, cells] of Object.entries(report.per_cohort)) {
  console.log(cohort);
  for (const [lp, c] of Object.entries(cells).sort())
    console.log(`  ${lp.padEnd(18)} file ${String(c.n_file).padStart(6)} · age≥7d ${String(c.excluded_age_7d).padStart(4)} · pilot ${String(c.excluded_pilot).padStart(3)} · dup ${c.dup_within_capture + c.dup_previous_capture} · n ${c.n}`);
}
console.log(`pilots: ${report.pilots.excluded} of ${report.pilots.listed} excluded (mint only ${report.pilots.by_mint_only}, pool only ${report.pilots.by_pool_only}, both ${report.pilots.by_both}); not found ${report.pilots.not_found}`);
