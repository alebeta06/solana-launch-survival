// Stages 4–5 (docs/pipeline-plan.md § a) for one lote, from its checkpoints and raw files. No network.
//   series: buildSeries (curve until the completion hour, destination from it, extra pools whole)
//   tokens: deathOf + "active now" + the reserve of the SAME pass (pools/multi of the block) with both times.
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../../lib/budget.js";
import { activeNow, deathOf, sustainedHours, type DeathResult } from "../../../src/survival/death.js";
import { extraPools } from "./cg-parse.js";
import type { CheckpointLine } from "./checkpoint.js";
import type { PopulationRow } from "./population.js";
import { blocksOf, blockState, loteFiles } from "./run-lote.js";
import { buildSeries, type Candle, type Series } from "./series.js";

export const MARGIN_H = 0; // stability margin, provisional (CLAUDE.md § Decisiones; revisited with reading 2, 8-dic)
export const PM_GAP_MAX_H = 1;

export interface TokenRow {
  mint: string;
  launchpad: string;
  cohort: string;
  cluster: string | null;
  weight: number;
  pool_created_at: string;
  curve: string;
  destination: string | null;
  completed_at: string | null;
  extra_pools: string[];
  /** false when an OHLCV of the token is missing or failed: the token stays out of KM and of the matrix */
  complete: boolean;
  missing_ohlcv: string[];
  lastObservedHour: number;
  status: DeathResult["status"] | "unobserved";
  T: number | null;
  h_star: number | null;
  revivals: number;
  last_sustained_hour: number | null;
  active_now: boolean;
  reserve: { curve_usd: number | null; destination_usd: number | null; t_pm_curve: string | null; t_pm_destination: string | null };
  t_ohlcv_first: string | null;
  t_ohlcv_last: string | null;
  /** largest |OHLCV request − pools/multi request| over the token's pools, hours */
  pm_ohlcv_gap_h: number | null;
  pm_gap_flag: boolean;
  excluded_usd: Series["excluded_usd"];
}

interface OhLine extends CheckpointLine { mint: string; role: string; t_request: string; pm_t_request: string | null; raw_files: string[] }

/** `dir`: the lote's run folder. Raw files are resolved against REPO_ROOT, as cg.ts records them. */
export function deriveLote(dir: string, rows: readonly PopulationRow[]): { series: (Series & { mint: string })[]; tokens: TokenRow[] } {
  const f = loteFiles(dir, () => {});
  for (const cp of Object.values(f)) cp.load({ readOnly: true });
  const candles = (files: string[]): Candle[] =>
    files.flatMap((rf) => JSON.parse(fs.readFileSync(path.resolve(REPO_ROOT, rf), "utf8")).data.attributes.ohlcv_list as Candle[]);
  const series: (Series & { mint: string })[] = [];
  const tokens: TokenRow[] = [];
  for (const b of blocksOf(rows)) {
    const st = blockState(f, b);
    for (const r of b.rows) {
      const curveRec = st.curveOf.get(r.mint);
      const dest = st.destOf.get(r.mint) ?? null;
      const destRec = dest ? st.pmd?.pools.find((p) => p.address === dest) : undefined;
      const completedAt = curveRec?.launchpad_details?.completed ? curveRec.launchpad_details.completed_at : null;
      const tp = st.tp.get(r.mint);
      const extras = tp ? extraPools(r.mint, tp, r.pool_address, dest).filter((e) => e.base_known).map((e) => e.address) : [];
      const pools = [r.pool_address, ...(dest ? [dest] : []), ...extras];
      const lines = pools.map((p) => f.ohlcv.get(`oh:${p}`) as OhLine | undefined);
      const missing = pools.filter((_, i) => lines[i]?.status !== "ok");
      const ok = lines.filter((l): l is OhLine => l?.status === "ok");
      const complete = missing.length === 0 && !!curveRec && !!tp && (!dest || !!destRec);
      const tReq = ok.map((l) => Date.parse(l.t_request));
      const gaps = ok.filter((l) => l.pm_t_request).map((l) => Math.abs(Date.parse(l.t_request) - Date.parse(l.pm_t_request!)) / 3.6e6);
      const base = {
        mint: r.mint, launchpad: r.launchpad, cohort: r.cohort, cluster: r.cluster, weight: r.weight, pool_created_at: r.pool_created_at,
        curve: r.pool_address, destination: dest, completed_at: completedAt, extra_pools: extras, complete, missing_ohlcv: missing,
        reserve: { curve_usd: curveRec?.reserve_usd ?? null, destination_usd: destRec?.reserve_usd ?? null,
          t_pm_curve: st.pmc?.t_request ?? null, t_pm_destination: dest ? st.pmd?.t_request ?? null : null },
        t_ohlcv_first: tReq.length ? new Date(Math.min(...tReq)).toISOString() : null,
        t_ohlcv_last: tReq.length ? new Date(Math.max(...tReq)).toISOString() : null,
        pm_ohlcv_gap_h: gaps.length ? Math.max(...gaps) : null,
        pm_gap_flag: gaps.some((g) => g > PM_GAP_MAX_H),
      };
      const unobserved = { lastObservedHour: -1, status: "unobserved" as const, T: null, h_star: null, revivals: 0, last_sustained_hour: null, active_now: false,
        excluded_usd: { curve_after_completion: 0, destination_before_completion: 0, before_h0: 0, after_last_observed: 0 } };
      if (!complete) { tokens.push({ ...base, ...unobserved }); continue; }
      const byPool = new Map(pools.map((p, i) => [p, lines[i]!]));
      const s = buildSeries({
        createdAt: r.pool_created_at, completedAt, marginH: MARGIN_H,
        curve: candles(byPool.get(r.pool_address)!.raw_files),
        destination: dest ? candles(byPool.get(dest)!.raw_files) : null,
        extras: extras.map((e) => candles(byPool.get(e)!.raw_files)),
        fetchedAt: Math.min(...tReq) / 1000,
      });
      series.push({ mint: r.mint, ...s });
      if (s.lastObservedHour < 0) { tokens.push({ ...base, ...unobserved, excluded_usd: s.excluded_usd }); continue; }
      const d = deathOf(s.volumes, s.lastObservedHour);
      const sus = sustainedHours(s.volumes, s.lastObservedHour);
      tokens.push({ ...base, lastObservedHour: s.lastObservedHour, status: d.status, T: d.T, h_star: d.h_star, revivals: d.revivals,
        last_sustained_hour: sus.length ? sus.at(-1)! : null, active_now: activeNow(sus, s.lastObservedHour), excluded_usd: s.excluded_usd });
    }
  }
  return { series, tokens };
}
