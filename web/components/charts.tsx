"use client";
// Client charts (Recharts). They only draw what they receive; every value comes from a validated findings file.
// Colors come from lib/colors (one fixed color per launchpad). Legends are HTML (components/common.tsx → Legend).
import { useState } from "react";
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

/** Below this chart width the horizon ticks alternate between two rows: on a log axis 7 d and 14 d sit ~25 px apart on a phone. */
export const STAGGER_BELOW_PX = 560;
const STAGGER_DY = 18;
export function StaggerTick({ x, y, payload, index }: { x?: number; y?: number; payload?: { value: number }; index?: number }) {
  if (x === undefined || y === undefined || !payload) return null;
  return <text x={x} y={y + ((index ?? 0) % 2 ? STAGGER_DY : 0)} dy="0.71em" textAnchor="middle" {...axis}>{tLabel(payload.value)}</text>;
}

/** Kaplan-Meier curves, overlaid or single; log x axis in hours with ticks at the published horizons (never hidden: interval 0). */
export function KmChart({ series, ticks, height = 440, label }: { series: KmSeries[]; ticks: number[]; height?: number; label: string }) {
  const [width, setWidth] = useState(0);
  const narrow = width > 0 && width < STAGGER_BELOW_PX;
  const data = mergeKm(series);
  const names = series.map((s) => s.launchpad);
  const maxT = Math.max(LOG_T0 * 2, ...data.map((r) => r.t));
  return (
    <figure className="chart" aria-label={label}>
      <ResponsiveContainer width="100%" height={height} onResize={(w) => setWidth(w)}>
        <ComposedChart data={data} margin={{ top: 12, right: 24, bottom: 8, left: 4 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis stroke="var(--rule)" dataKey="t" type="number" scale="log" domain={[LOG_T0, maxT]} allowDataOverflow ticks={ticks.filter((t) => t <= maxT)}
            interval={0} tickFormatter={tLabel} tick={narrow ? <StaggerTick /> : axis}
            label={{ value: "hours since creation (log scale)", position: "insideBottom", offset: -4, fill: "var(--text-secondary)", fontSize: 15 }} height={narrow ? 48 + STAGGER_DY : 48} />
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

/** Log axis for counts: ticks at the powers of 10 (1, 10, 100, …) up to the first one ≥ the largest count, which closes the domain. */
export function logCountAxis(counts: readonly number[]): { domain: [number, number]; ticks: number[] } {
  const max = Math.max(1, ...counts.filter((n) => Number.isFinite(n)));
  const ticks = [1];
  while (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! * 10);
  return { domain: [1, ticks.at(-1)!], ticks };
}

/** Counts on a LOG y axis, the figure above each bar. A count of 0 has no bar (log scale) but keeps its label. */
export function CountChart({ points, color, label }: { points: CountPoint[]; color: string; label: string }) {
  const data = points.map((p) => ({ ...p, plot: p.n > 0 ? p.n : null }));
  const y = logCountAxis(points.map((p) => p.n));
  return (
    <figure className="chart" aria-label={label}>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} margin={{ top: 28, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis stroke="var(--rule)" dataKey="label" tick={axis} />
          <YAxis stroke="var(--rule)" scale="log" domain={y.domain} ticks={y.ticks} interval={0} allowDataOverflow tickFormatter={(n: number) => num(n)} tick={axis} width={64} />
          <Tooltip content={<CountTip />} cursor={{ fill: "var(--rule)", fillOpacity: 0.4 }} />
          <Bar dataKey="plot" fill={color} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey="n" position="top" formatter={(v: unknown) => num(typeof v === "number" ? v : null)} fill="var(--text-primary)" fontSize={15} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}
