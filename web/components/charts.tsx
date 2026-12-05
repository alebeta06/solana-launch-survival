"use client";
// Client charts (Recharts). They only draw what they receive; every value comes from a validated findings file.
// Single-series small multiples: series-1 for the line, the same hue at low opacity for the CI band.
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { hours, num, pct } from "@/lib/format";

export type KmChartPoint = { t_h: number; S: number | null; ci_low: number | null; ci_high: number | null; n_at_risk: number };

const axis = { stroke: "var(--text-secondary)", fontSize: 11 } as const;

function KmTip({ active, payload }: { active?: boolean; payload?: Array<{ payload: KmChartPoint }> }) {
  const p = active && payload?.[0]?.payload;
  if (!p) return null;
  return (
    <div className="chart-tooltip" role="status" aria-live="polite">
      <div>t = {hours(p.t_h)}</div>
      <div>S(t) = {pct(p.S)} (IC {pct(p.ci_low)} – {pct(p.ci_high)})</div>
      <div>en riesgo: {num(p.n_at_risk)}</div>
    </div>
  );
}

/** Kaplan-Meier step curve with its confidence band. Points without data (S = null) leave a gap. */
export function KmChart({ title, points }: { title: string; points: KmChartPoint[] }) {
  const data = points.map((p) => ({ ...p, ci: p.ci_low === null || p.ci_high === null ? null : [p.ci_low, p.ci_high] }));
  return (
    <figure style={{ margin: 0 }} aria-label={`Curva de supervivencia: ${title}`}>
      <figcaption><strong>{title}</strong></figcaption>
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--rule)" vertical={false} />
          <XAxis dataKey="t_h" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(h: number) => hours(h)} tick={axis} />
          <YAxis domain={[0, 1]} tickFormatter={(s: number) => pct(s, 0)} tick={axis} width={44} />
          <Tooltip content={<KmTip />} />
          <Area dataKey="ci" type="stepAfter" stroke="none" fill="var(--series-1)" fillOpacity={0.15} isAnimationActive={false} connectNulls={false} />
          <Line dataKey="S" type="stepAfter" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />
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

/** One bar per category, one series. */
export function CountChart({ title, points }: { title: string; points: CountPoint[] }) {
  return (
    <figure style={{ margin: 0 }} aria-label={title}>
      <figcaption><strong>{title}</strong></figcaption>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--rule)" vertical={false} />
          <XAxis dataKey="label" tick={axis} />
          <YAxis tickFormatter={(n: number) => num(n)} tick={axis} width={56} />
          <Tooltip content={<CountTip />} cursor={{ fill: "var(--rule)", fillOpacity: 0.4 }} />
          <Bar dataKey="n" fill="var(--series-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}
