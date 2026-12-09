// Stages 4–6 (docs/pipeline-plan.md § a) for one lote, with NO network call:
//   node --import tsx scripts/pipeline/derive.ts --lote test
// Reads data/raw/pipeline/run/<lote>/ (run-rows.jsonl + checkpoints + raw OHLCV) and writes data/derived/<lote>/:
//   series.jsonl (stage 4) · tokens.jsonl (stage 5) · km.json + naive.json (stage 6, validated with web/lib/schemas.ts)
//   + km-raw.json (S with no minimum at risk: internal check, never published).
// Never writes data/findings/ (that is for the final lotes, once reviewed). Every file: temporary + rename.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SCHEMAS } from "../../web/lib/schemas.js";
import { REPO_ROOT } from "../lib/budget.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";
import { buildKm, buildNaive, checkSamplingFractions, rawHorizons, type MegafilterSnapshot, type MegafilterWindow } from "./lib/findings-out.js";
import type { PopulationRow } from "./lib/population.js";
import { deriveLote, MARGIN_H } from "./lib/tokens.js";

/** Lotes that are not the study (the 6-dic test sample, the night-kit rehearsal): marked as such in every file, and refused by publish.ts. */
export const NOT_STUDY_LOTES: ReadonlySet<string> = new Set(["test", "rehearsal"]);
const NOT_STUDY: Record<string, { note: string; sample: string; label: string }> = {
  test: { note: "TEST SAMPLE, NOT THE STUDY: run/test of Dec 6, 50 random tokens per launchpad from cohort 12-02 (pilots excluded)",
    sample: "50 random per launchpad (limitPerLaunchpad, seed 20261206)", label: "Test sample, Dec 6 (50 per launchpad, not the study)" },
  rehearsal: { note: "TEST SAMPLE, NOT THE STUDY: run/rehearsal, rehearsal of the night kit (a few random tokens per launchpad, see its run-rows.jsonl; pilots excluded)",
    sample: "rehearsal: --limit per launchpad (limitPerLaunchpad), see run-rows.jsonl", label: "Night-kit rehearsal (not the study)" },
};
/** The "not the study" note of a lote, or null for a study lote. */
export const notStudyNote = (lote: string): string | null => (NOT_STUDY_LOTES.has(lote) ? NOT_STUDY[lote]!.note : null);

export function outDir(root: string, lote: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(lote)) throw new Error("--lote <name> (letters, digits, _ or -)");
  const dir = path.resolve(root, "data/derived", lote);
  const derived = path.resolve(root, "data/derived") + path.sep, findings = path.resolve(root, "data/findings");
  if (!dir.startsWith(derived) || dir.startsWith(findings)) throw new Error(`refusing to write outside data/derived/: ${dir}`);
  return dir;
}

export const naiveLabel = (lote: string) => (NOT_STUDY_LOTES.has(lote) ? NOT_STUDY[lote]!.label : `Batch ${lote}`) // user-visible: English ("lote" stays the internal field);

export const MEGAFILTER_FILE = "data/raw/pipeline/naive/naive-counts.json";
/** The megafilter-by-age snapshot of naive.ts (one file, never per lote). Missing file → no windows and t0 null ("no data"). */
export function loadMegafilter(root: string): MegafilterSnapshot {
  const f = path.join(root, MEGAFILTER_FILE);
  if (!fs.existsSync(f)) return { t0: null, source: `${MEGAFILTER_FILE} (missing)`, windows: [] };
  const d = JSON.parse(fs.readFileSync(f, "utf8")) as { T0?: string; windows: MegafilterWindow[] };
  return { t0: d.T0 ?? null, source: MEGAFILTER_FILE, windows: d.windows };
}

const writeJsonlAtomic = (file: string, rows: readonly unknown[]) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  fs.renameSync(tmp, file);
};

export function main(argv: string[], root = REPO_ROOT, now = () => new Date()): { dir: string; tokens: number } {
  let lote = "test";
  for (let i = 0; i < argv.length; i++) { if (argv[i] === "--lote" && argv[i + 1]) lote = argv[++i]!; else throw new Error(`unknown argument: ${argv[i]}`); }
  const runDir = path.join(root, "data/raw/pipeline/run", lote);
  const rows = fs.readFileSync(path.join(runDir, "run-rows.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as PopulationRow);
  const dir = outDir(root, lote);
  const { series, tokens } = deriveLote(runDir, rows);
  const sampling = checkSamplingFractions(tokens); // throws → nothing written

  const generated_at = now().toISOString();
  const isTest = NOT_STUDY_LOTES.has(lote), note = notStudyNote(lote);
  const meta = { schema_version: 1 as const, generated_at, generator: "scripts/pipeline/derive.ts",
    query: `${note ? note + ". " : ""}OHLCV hour (curve until completion hour, destination from it, extra pools of tokens/{mint}/pools) + pools/multi of the same block; data/raw/pipeline/run/${lote}`,
    params: { lote, test_sample: isTest, sample: isTest ? NOT_STUDY[lote]!.sample : "lote population", margin_h: MARGIN_H, pumpfun_fractions: sampling.by_cohort, cohorts: [...new Set(rows.map((r) => r.cohort))] } };
  const km = SCHEMAS.km.parse(buildKm(tokens, meta)); // throws → nothing written
  const naive = SCHEMAS.naive.parse(buildNaive([{ lote, label: naiveLabel(lote), tokens }], loadMegafilter(root), meta));

  writeJsonlAtomic(path.join(dir, "series.jsonl"), series);
  writeJsonlAtomic(path.join(dir, "tokens.jsonl"), tokens);
  writeJsonAtomic(path.join(dir, "km.json"), km);
  writeJsonAtomic(path.join(dir, "naive.json"), naive);
  writeJsonAtomic(path.join(dir, "km-raw.json"), { note: "NOT PUBLISHABLE: S with no minimum at risk, internal check only; the published values are in km.json (no data below 30 at risk)",
    generated_at, lote, launchpads: rawHorizons(tokens) });
  return { dir, tokens: tokens.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const r = main(process.argv.slice(2)); console.log(`derive: ${r.tokens} tokens → ${path.relative(REPO_ROOT, r.dir)}/{series,tokens}.jsonl, km.json, naive.json (0 calls)`); }
  catch (e) { console.error(`derive: ${(e as Error).message}`); process.exitCode = 1; }
}
