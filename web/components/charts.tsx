"use client";
// Client charts (Recharts). They only draw what they receive; every value comes from a validated findings file.
// Colors come from lib/colors (one fixed color per launchpad). Legends are HTML (components/common.tsx → Legend).
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { colorOf } from "@/lib/colors";
import { horizon, num, pct } from "@/lib/format";
import { atRiskKey, ciKey, LOG_T0, mergeKm, sKey, type KmSeries, type MergedRow } from "@/lib/km-merge";

const axis = { fill: "var(--text-secondary)", fontSize: 15 } as const;
const tLabel = (t_h: number) => horizon(t_h);

function KmTip({ active, payload, names }: { active?: boolean; payload?: Array<{ payload: MergedRow }>; names: string[] }) {
  const row = active && payload?.[0]?.payload;
  if (!row) return null;
  return (
    <div className="chart-tooltip" role="status" aria-live="polite">
      <div><strong>t = {tLabel(row.t_h)}</strong></div>
      {names.map((lp) => {
        const s = row[sKey(lp)] as number | null, ci = row[ciKey(lp)] as [number, number] | null;
        return (
          <div key={lp} className="tip-row">
            <span className="swatch" style={{ background: colorOf(lp) }} aria-hidden />{lp}: {pct(s)}
            {ci ? ` (CI ${pct(ci[0])}–${pct(ci[1])})` : ""} · at risk {num(row[atRiskKey(lp)] as number | null)}
          </div>
        );
      })}
    </div>
  );
}

/** Kaplan-Meier curves, overlaid or single; log x axis in hours with ticks at the published horizons. */
export function KmChart({ series, ticks, height = 440, label }: { series: KmSeries[]; ticks: number[]; height?: number; label: string }) {
  const data = mergeKm(series);
  const names = series.map((s) => s.launchpad);
  const maxT = Math.max(LOG_T0 * 2, ...data.map((r) => r.t));
  return (
    <figure className="chart" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 12, right: 24, bottom: 8, left: 4 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis stroke="var(--rule)" dataKey="t" type="number" scale="log" domain={[LOG_T0, maxT]} allowDataOverflow ticks={ticks.filter((t) => t <= maxT)}
            tickFormatter={tLabel} tick={axis} label={{ value: "hours since creation (log scale)", position: "insideBottom", offset: -4, fill: "var(--text-secondary)", fontSize: 15 }} height={48} />
          <YAxis stroke="var(--rule)" domain={[0, 1]} tickFormatter={(s: number) => pct(s, 0)} tick={axis} width={52} />
          <Tooltip content={<KmTip names={names} />} />
          {names.map((lp) => (
            <Area key={`ci-${lp}`} dataKey={ciKey(lp)} type="stepAfter" stroke="none" fill={colorOf(lp)} fillOpacity={0.12}
              isAnimationActive={false} connectNulls={false} legendType="none" />
          ))}
          {names.map((lp) => (
            <Line key={`s-${lp}`} dataKey={sKey(lp)} name={lp} type="stepAfter" stroke={colorOf(lp)} strokeWidth={2} dot={false}
              isAnimationActive={false} connectNulls={false} />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}

export type CountPoint = { label: string; n: number };

function CountTip({ active, payload }: { active?: boolean; payload?: Array<{ payload: CountPoint }> }) {
  const p = active && payload?.[0]?.payload;
  if (!p) return null;
  return <div className="chart-tooltip" role="status" aria-live="polite">{p.label}: {num(p.n)}</div>;
}

/** Counts on a LOG y axis, the figure above each bar. A count of 0 has no bar (log scale) but keeps its label. */
export function CountChart({ points, color, label }: { points: CountPoint[]; color: string; label: string }) {
  const data = points.map((p) => ({ ...p, plot: p.n > 0 ? p.n : null }));
  return (
    <figure className="chart" aria-label={label}>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} margin={{ top: 28, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis stroke="var(--rule)" dataKey="label" tick={axis} />
          <YAxis stroke="var(--rule)" scale="log" domain={[1, "dataMax"]} allowDataOverflow tickFormatter={(n: number) => num(n)} tick={axis} width={64} />
          <Tooltip content={<CountTip />} cursor={{ fill: "var(--rule)", fillOpacity: 0.4 }} />
          <Bar dataKey="plot" fill={color} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey="n" position="top" formatter={(v: unknown) => num(typeof v === "number" ? v : null)} fill="var(--text-primary)" fontSize={15} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}
