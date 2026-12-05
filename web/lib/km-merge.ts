// Overlaid KM curves need ONE data array for a shared x axis and tooltip. Each launchpad's curve is a right-continuous
// step function, so its value at any t is the last published point with t_h ≤ t (exact, nothing interpolated).
// After a launchpad's last point the value is null (the curve is not extended), and "no data" points stay null.
// Log x axis: t = 0 cannot be drawn, so the t = 0 point is drawn at LOG_T0 = 0.5 h. Under the step function this is
// exactly S(0): events happen at whole hours (end-of-hour convention), so S is constant on [0, 1).
export const LOG_T0 = 0.5;

export type KmSeriesPoint = { t_h: number; S: number | null; ci_low: number | null; ci_high: number | null; n_at_risk: number; no_data: boolean };
export type KmSeries = { launchpad: string; points: KmSeriesPoint[] };
export type MergedRow = { t: number; t_h: number } & Record<string, number | [number, number] | null>;

export const sKey = (lp: string) => `S:${lp}`;
export const ciKey = (lp: string) => `ci:${lp}`;
export const atRiskKey = (lp: string) => `risk:${lp}`;

export function mergeKm(series: KmSeries[]): MergedRow[] {
  const sorted = series.map((s) => ({ ...s, points: [...s.points].sort((a, b) => a.t_h - b.t_h) }));
  const ts = [...new Set(sorted.flatMap((s) => s.points.map((p) => p.t_h)))].sort((a, b) => a - b);
  return ts.map((t_h) => {
    const row: MergedRow = { t: t_h === 0 ? LOG_T0 : t_h, t_h };
    for (const s of sorted) {
      const last = s.points.at(-1);
      let p: KmSeriesPoint | undefined;
      for (const q of s.points) if (q.t_h <= t_h) p = q; else break;
      const ok = p && last && t_h <= last.t_h && !p.no_data && p.S !== null;
      row[sKey(s.launchpad)] = ok ? p!.S : null;
      row[ciKey(s.launchpad)] = ok && p!.ci_low !== null && p!.ci_high !== null ? [p!.ci_low, p!.ci_high] : null;
      row[atRiskKey(s.launchpad)] = ok ? p!.n_at_risk : null;
    }
    return row;
  });
}
