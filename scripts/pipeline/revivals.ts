// Revivals in the cohort vs the megafilter 30 d tail (FINDINGS F4). No network.
//   node --import tsx scripts/pipeline/revivals.ts [--lote test]
// Reads data/raw/pilot/death-recompute.json, data/derived/<lote>/{tokens,series}.jsonl (derive.ts) and
// data/raw/pipeline/naive/naive-summary.json; writes data/derived/<lote>/revivals.json.
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { ACTIVE_HOUR_USD, QUIET_H, SUSTAIN_WINDOW_H } from "../../src/survival/death.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";

const lote = process.argv[2] === "--lote" && process.argv[3] ? process.argv[3] : "test";
const dir = path.join(REPO_ROOT, "data/derived", lote);
const jsonl = (f: string) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : null; };

const P = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/raw/pilot/death-recompute.json"), "utf8"));
const pRisk = P.rows.filter((r: any) => r.revival_observable);
const pilot = { source: "data/raw/pilot/death-recompute.json", dead: P.rows.filter((r: any) => r.status === "dead").length,
  at_risk: pRisk.length, revived: pRisk.filter((r: any) => r.revivals > 0).length,
  hours_after_quiet_window_median: median(pRisk.map((r: any) => r.lastObservedHour - r.h_star - QUIET_H)) };

const tokens = jsonl(path.join(dir, "tokens.jsonl"));
const series = new Map(jsonl(path.join(dir, "series.jsonl")).map((s: any) => [s.mint, s]));
const risk = tokens.filter((t: any) => t.status === "dead" && t.lastObservedHour > t.h_star + QUIET_H);
let anyVolume = 0, activeHour = 0, max24 = 0;
for (const t of risk) {
  const tail: number[] = (series.get(t.mint) as any).volumes.slice(t.h_star + QUIET_H + 1);
  if (tail.some((x) => x > 0)) anyVolume++;
  if (tail.some((x) => x >= ACTIVE_HOUR_USD)) activeHour++;
  for (let i = 0; i < tail.length; i++) max24 = Math.max(max24, tail.slice(Math.max(0, i - SUSTAIN_WINDOW_H + 1), i + 1).reduce((a, b) => a + b, 0));
}
const cohort = { source: `data/derived/${lote}/{tokens,series}.jsonl`, dead: tokens.filter((t: any) => t.status === "dead").length, at_risk: risk.length,
  revived: risk.filter((t: any) => t.revivals > 0).length, hours_after_quiet_window_median: median(risk.map((t: any) => t.lastObservedHour - t.h_star - QUIET_H)),
  after_quiet_window: { any_volume: anyVolume, active_hour_ge_1usd: activeHour, max_24h_volume_usd: max24 } };

const N = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/raw/pipeline/naive/naive-summary.json"), "utf8"));
const o = N.groups["pump-fun"].ohlcv_subset;
const tail = { source: "data/raw/pipeline/naive/naive-summary.json → groups.pump-fun.ohlcv_subset", with_revivals: o.with_revivals, status: o.status };

const out = { generated_at: new Date().toISOString(), generator: "scripts/pipeline/revivals.ts", calls: 0,
  definition: `revival = sustained hour after h* + ${QUIET_H}; at risk = dead with more than ${QUIET_H} h observed after h*`, pilot, cohort, megafilter_tail_30d: tail };
writeJsonAtomic(path.join(dir, "revivals.json"), out);
console.log(JSON.stringify(out, null, 1));
