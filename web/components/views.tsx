// Presentational views. Each receives a validated findings file or null; null (or a missing field) renders "no data".
// No figure is written here: every number is read from the data passed in. Launchpad colors come from lib/colors.
import Link from "next/link";
import type { ChainFile, KmFile, NaiveFile, SignalsFile } from "@/lib/schemas";
import { colorOf } from "@/lib/colors";
import { horizon, hours, isoDate, isoMinute, kOfN, kPct, num, pct, ratio, usd } from "@/lib/format";
import type { ReactNode } from "react";
import { DataBlock, LaunchpadName, Legend, NoData, Provenance, Stat, TableWrap } from "./common";
import { CountChart, KmChart } from "./charts";

type Cells = NaiveFile["confusion_sets"][number]["rows"][number]["rule"];
type Row = NaiveFile["confusion_sets"][number]["rows"][number];
type Lp = KmFile["variants"][number]["launchpads"][number];
const activityAlive = (c: Cells) => c.reserve_alive_activity_alive + c.reserve_dead_activity_alive;
const reserveAlive = (c: Cells) => c.reserve_alive_activity_alive + c.reserve_alive_activity_dead;
const mainVariant = (km: KmFile | null) => km?.variants.find((v) => v.main) ?? null;
const numParam = (params: Record<string, unknown> | undefined, k: string): number | null =>
  typeof params?.[k] === "number" ? (params[k] as number) : null;
const ticksOf = (lps: Lp[]) => [...new Set(lps.flatMap((l) => l.horizons.map((h) => h.horizon_h)))].sort((a, b) => a - b);
const thresholdLabel = (t: number) => (t === 0 ? `> ${usd(0)}` : `≥ ${usd(t)}`);
const lowestRows = (rows: Row[]) => {
  const lo = Math.min(...rows.map((r) => r.reserve_threshold_usd));
  return rows.filter((r) => r.reserve_threshold_usd === lo);
};

// ---- Kaplan-Meier ------------------------------------------------------------------------------------------------
/** The out-of-KM column says what the variant leaves out: "Not followed <quiet_h>" (download − quiet_h censoring) or the old rule's "No info". */
const outOfKmCol = (c: KmFile["variants"][number]["censoring"], quietH: number | null) => (c === "download_minus_48h" ? `Not followed ${hours(quietH)}` : "No info (old rule)");
const kmCountCols = (c: KmFile["variants"][number]["censoring"], quietH: number | null) => ["Tokens", "In KM", outOfKmCol(c, quietH), "Dead at T = 0"] as const;
type HorizonPoint = Lp["horizons"][number];
/**
 * A withheld point (fewer than min_at_risk at risk after the horizon) says why, from the file's counts: how many are still at risk
 * out of the tokens in KM, how many died and how many left follow-up (censored) before the horizon. Separates "few survivors" from
 * "not followed long enough". "no data" when the file lacks a count.
 */
export function withheldCell(p: HorizonPoint, nInKm: number, minAtRisk: number | null): { head: string; detail: string | null } {
  if (minAtRisk === null) return { head: num(null), detail: null };
  return { head: `< ${num(minAtRisk)} at risk (${kOfN(p.n_at_risk, nInKm)})`,
    detail: `${num(p.events)} died · ${num(p.censored)} left follow-up before ${horizon(p.horizon_h)}` };
}
function WithheldCell({ p, nInKm, minAtRisk }: { p: HorizonPoint; nInKm: number; minAtRisk: number | null }) {
  const { head, detail } = withheldCell(p, nInKm, minAtRisk);
  return <span className="withheld">{head}{detail && <span className="ci">{detail}</span>}</span>;
}
function HorizonTables({ lps, ci, minAtRisk, censoring, quietH }: { lps: Lp[]; ci: number | null; minAtRisk: number | null; censoring: KmFile["variants"][number]["censoring"]; quietH: number | null }) {
  const hs = ticksOf(lps);
  const KM_COUNT_COLS = kmCountCols(censoring, quietH);
  if (!hs.length) return <NoData what="Horizons" />;
  const at = (lp: Lp, h: number) => lp.horizons.find((x) => x.horizon_h === h);
  return (
    <>
      <h3>Survival S(t) with its {pct(ci, 0)} CI</h3>
      <TableWrap><table className="numeric stackable km">
        <thead><tr>{["Launchpad", ...KM_COUNT_COLS].map((c) => <th key={c}>{c}</th>)}{hs.map((h) => <th key={h}>{horizon(h)}</th>)}</tr></thead>
        <tbody>{lps.map((lp) => (
          <tr key={lp.launchpad}>
            <td><LaunchpadName name={lp.launchpad} /></td>
            {[lp.n_tokens, lp.n_in_km, lp.n_out_of_km, lp.n_dead_T0].map((v, i) => <td key={KM_COUNT_COLS[i]} className="num" data-label={KM_COUNT_COLS[i]}>{num(v)}</td>)}
            {hs.map((h) => { const p = at(lp, h); return (
              <td key={h} className={p?.no_data ? "num wrap withheld-cell" : "num"} data-label={horizon(h)}>{p?.no_data ? <WithheldCell p={p} nInKm={lp.n_in_km} minAtRisk={minAtRisk} />
                : <span>{pct(p?.S)}{p && <span className="ci">{pct(p.ci_low)}–{pct(p.ci_high)}</span>}</span>}</td>
            ); })}
          </tr>
        ))}</tbody>
      </table></TableWrap>
      <h3>At risk</h3>
      <TableWrap><table className="numeric stackable">
        <thead><tr><th>Launchpad</th>{hs.map((h) => <th key={h}>{horizon(h)}</th>)}</tr></thead>
        <tbody>{lps.map((lp) => (
          <tr key={lp.launchpad}><td><LaunchpadName name={lp.launchpad} /></td>{hs.map((h) => <td key={h} className="num" data-label={horizon(h)}>{num(at(lp, h)?.n_at_risk)}</td>)}</tr>
        ))}</tbody>
      </table></TableWrap>
    </>
  );
}

const series = (lps: Lp[]) => lps.map((l) => ({ launchpad: l.launchpad, points: l.curve }));

export function KmView({ km, compact = false }: { km: KmFile | null; compact?: boolean }) {
  const v = mainVariant(km);
  if (!km || !v) return <NoData what="Survival curves" />;
  const sens = km.variants.filter((x) => !x.main);
  const ci = numParam(km.meta.params, "ci_level");
  const minAtRisk = numParam(km.meta.params, "min_at_risk");
  const quietH = numParam(km.meta.params, "quiet_h");
  const names = v.launchpads.map((l) => l.launchpad);
  return (
    <div className="stack">
      <p>Main variant: a sustained hour needs {usd(v.sustain_usd)} of volume in the {hours(numParam(km.meta.params, "sustain_window_h"))} ending at it.
        {" "}{v.launchpads.filter((l) => l.sampled).map((l) => `${l.launchpad} is a sample (fraction ${pct(l.sampling_fraction, 2)}).`).join(" ")}</p>
      {/* The chart and its horizon tables are the same data: one block, one attribution. */}
      <DataBlock source="coingecko" className="stack">
        <Legend names={names} />
        <KmChart series={series(v.launchpads)} ticks={ticksOf(v.launchpads)} label="Kaplan-Meier survival by launchpad" height={compact ? 360 : 460} />
        <HorizonTables lps={v.launchpads} ci={ci} minAtRisk={minAtRisk} censoring={v.censoring} quietH={quietH} />
      </DataBlock>
      {!compact && (
        <details>
          <summary>One chart per launchpad</summary>
          <DataBlock source="coingecko">
            <div className="grid">{v.launchpads.map((lp) => (
              <div className="card" key={lp.launchpad}>
                <LaunchpadName name={lp.launchpad} />
                <KmChart series={series([lp])} ticks={ticksOf([lp])} height={240} label={`Kaplan-Meier survival: ${lp.launchpad}`} />
              </div>
            ))}</div>
          </DataBlock>
        </details>
      )}
      {!compact && sens.map((s) => (
        <details key={`${s.sustain_usd}-${s.censoring}`}>
          <summary>{s.censoring === "last_sustained_hour" ? "Sensitivity: censoring at the last sustained hour (previous rule)"
            : `Sensitivity: sustained-hour threshold ${usd(s.sustain_usd)}`}</summary>
          {s.note && <p className="note">{s.note.charAt(0).toUpperCase() + s.note.slice(1)}.</p>}
          <DataBlock source="coingecko" className="stack">
            <Legend names={s.launchpads.map((l) => l.launchpad)} />
            <KmChart series={series(s.launchpads)} ticks={ticksOf(s.launchpads)} height={360} label={s.censoring === "last_sustained_hour" ? "Kaplan-Meier survival, censored at the last sustained hour" : `Kaplan-Meier survival, threshold ${usd(s.sustain_usd)}`} />
            <HorizonTables lps={s.launchpads} ci={ci} minAtRisk={minAtRisk} censoring={s.censoring} quietH={quietH} />
          </DataBlock>
        </details>
      ))}
      <Provenance meta={km.meta} />
    </div>
  );
}

// ---- Signals -----------------------------------------------------------------------------------------------------
// Main reading: S with and S without the signal (KM at the horizon) and the direction of the effect. Precision and recall are
// secondary: they are complete cases (the tokens censored before the horizon are left out), so they say how many.
/** P2's descriptive 24 h column: shown only in a table where some row has it (measured at 1280 px, 13-dic: a column of its own keeps
 *  the row height; in the 14 d cell it made each P2 row ~70% taller). */
const EARLY_COL = "+24 h after landmark (descriptive)";
const ALL_SIGNAL_COLS = ["Launchpad", "Status", "S with", "S without", "Effect", "Horizon", "n", "n+", "Log-rank p", "Bonferroni", "Page bootstrap CI (ΔS)",
  "Precision / recall (complete cases)", "Why discarded", EARLY_COL, "2nd horizon (descriptive)", "Period"] as const;
/** Text columns (left-aligned); the rest are numeric. "wrap" cells may break lines so the table fits a desktop column. */
const SIGNAL_TEXT = new Set(["Launchpad", "Status", "Effect", "Bonferroni", "Why discarded"]);
const SIGNAL_WRAP = new Set(["S with", "S without", "Effect", "Log-rank p", "Page bootstrap CI (ΔS)", "Precision / recall (complete cases)", EARLY_COL, "2nd horizon (descriptive)", "Period", "Why discarded"]);
type SignalRow = SignalsFile["signals"][number];
/** S of one group, or "fewer than <min> at risk (k)" when the file withholds it; "no data" when the file lacks the count. */
export function sCell(S: number | null | undefined, atRisk: number | undefined, minAtRisk: number | null): string {
  if (S !== null && S !== undefined) return pct(S);
  return atRisk === undefined || minAtRisk === null ? num(null) : `fewer than ${num(minAtRisk)} at risk (${num(atRisk)})`;
}
const EFFECT_TEXT = { higher: "↑ higher with the signal", lower: "↓ lower with the signal", none: "no difference" } as const;
const EFFECT_SOURCE = { logrank_o_minus_e: "log-rank", page_bootstrap_diff_S: "page bootstrap ΔS" } as const;
/** "↓ lower with the signal (log-rank) · curves cross at +X h": direction, where it comes from and, when S_with − S_without changes
 *  sign before the horizon (hours since the landmark, only hours with enough at risk in both groups), the first hour of the change. */
/** p-values for every signal table (main and by batch): 4 decimals, "< 0.0001" below that. */
/** P2's descriptive early horizon (column EARLY_COL): "S with … · S without …" with the rule of the minimum at risk; "" when absent. */
export const earlyCell = (e: SignalRow["early_horizon"], minAtRisk: number | null) => (e
  ? `S with ${sCell(e.km.with, e.km_at_risk.with, minAtRisk)} · S without ${sCell(e.km.without, e.km_at_risk.without, minAtRisk)}`
  : "");
export const pValue = (p: number | null) => (p === null ? num(null) : p < 1e-4 ? "< 0.0001" : num(p, 4));
export const effectCell = (e: SignalRow["effect"]) => (e
  ? `${EFFECT_TEXT[e.direction]} (${EFFECT_SOURCE[e.source]})${e.crosses ? ` · curves cross at +${e.crosses.first_h} h` : ""}`
  : num(null));
/** "complete cases, k censored excluded" (k from the file), or nothing when the file lacks k. */
export const completeCases = (k: number | undefined) => (k === undefined ? null : `complete cases, ${num(k)} censored excluded`);
/** The "not testable" reason written by derive-signals (signals-out.ts), parsed; null for any other reason (kept as written). */
const NOT_TESTABLE = /^not testable: (\d+) with the signal and (\d+) without \(minimum (\d+) in each group\)(?:; (\d+) without data)?$/;
export function notTestableCell(reason: string | null): string | null {
  const m = reason ? NOT_TESTABLE.exec(reason) : null;
  if (!m) return null;
  return [`${num(+m[1]!)} with`, `${num(+m[2]!)} without`, ...(m[4] ? [`${num(+m[4])} without data`] : [])].join(" · ");
}
/** Rows grouped by signal (id "<signal>@<launchpad>"), in the order of the file. */
function bySignal(rows: SignalRow[]): { key: string; label: string; rows: SignalRow[] }[] {
  const groups = new Map<string, { key: string; label: string; rows: SignalRow[] }>();
  for (const r of rows) {
    const key = r.id.split("@")[0]!;
    if (!groups.has(key)) groups.set(key, { key, label: r.label, rows: [] });
    groups.get(key)!.rows.push(r);
  }
  return [...groups.values()];
}
/** One group header row per signal (full colspan), then one row per launchpad. Under 720 px: the header is a title, each launchpad a card. */
function SignalTable({ rows, minGroup, minAtRisk }: { rows: SignalRow[]; minGroup: number | null; minAtRisk: number | null }) {
  if (!rows.length) return <NoData />;
  const anyNotTestable = rows.some((s) => notTestableCell(s.discard_reason) !== null);
  const cols: readonly string[] = rows.some((s) => s.early_horizon) ? ALL_SIGNAL_COLS : ALL_SIGNAL_COLS.filter((c) => c !== EARLY_COL);
  return (
    <>
    {anyNotTestable && <p className="note" data-not-testable-note>Not testable: fewer than {num(minGroup)} tokens with or without the signal (minimum {num(minGroup)} per group).</p>}
    <TableWrap><table className="stackable signals">
      <thead><tr>{cols.map((c) => <th key={c} className={SIGNAL_TEXT.has(c) ? undefined : "num"}>{c}</th>)}</tr></thead>
      {bySignal(rows).map((g) => (
        <tbody key={g.key}>
          <tr className="group"><th colSpan={cols.length} scope="colgroup">{g.label}</th></tr>
          {g.rows.map((s) => {
            const cc = completeCases(s.excluded_censored), sec = s.secondary_horizon, secCc = completeCases(sec?.excluded_censored);
            const cells: ReactNode[] = [s.status,
              sCell(s.km?.with, s.km_at_risk?.with, minAtRisk), sCell(s.km?.without, s.km_at_risk?.without, minAtRisk), effectCell(s.effect),
              horizon(s.horizon_h), num(s.n), num(s.n_positive),
              <span>{pValue(s.logrank.p)}{s.logrank_assumes_independence && <span className="ci"> (assumes independent tokens)</span>}</span>,
              s.passes_bonferroni === null ? num(null) : s.passes_bonferroni ? "pass" : "fail",
              s.cluster_bootstrap ? `${num(s.cluster_bootstrap.ci_low, 3)} – ${num(s.cluster_bootstrap.ci_high, 3)}` : "",
              <span>{pct(s.precision)} / {pct(s.recall)}{cc && <span className="ci"> ({cc})</span>}</span>,
              notTestableCell(s.discard_reason) ?? s.discard_reason ?? "",
              earlyCell(s.early_horizon, minAtRisk),
              sec ? <span>At {horizon(sec.horizon_h)}: S with {sCell(sec.km.with, sec.km_at_risk?.with, minAtRisk)} · S without {sCell(sec.km.without, sec.km_at_risk?.without, minAtRisk)}
                {" "}· precision {pct(sec.precision)}{secCc && <span className="ci"> ({secCc})</span>}</span> : "",
              <span><span className="nowrap">{isoDate(s.period.from)}</span> – <span className="nowrap">{isoDate(s.period.to)}</span></span>];
            return (
              <tr key={s.id}>
                <td>{s.launchpad ? <LaunchpadName name={s.launchpad} /> : num(null)}</td>
                {cells.map((v, i) => [v, ALL_SIGNAL_COLS[i + 1]] as const).filter(([, c]) => cols.includes(c)).map(([v, c]) => {
                  return <td key={c} data-label={c} className={[SIGNAL_TEXT.has(c) ? "" : "num", SIGNAL_WRAP.has(c) ? "wrap" : ""].filter(Boolean).join(" ") || undefined}>{v}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      ))}
    </table></TableWrap>
    </>
  );
}

/**
 * Why the periods start before the first cohort's date: each capture also takes the pools megafilter still lists that are younger
 * than max_age_at_capture_h. Every figure from the file (earliest period start, first cohort, max age); null when one is missing.
 */
export function periodNote(signals: SignalsFile): string | null {
  const maxAge = numParam(signals.meta.params, "max_age_at_capture_h");
  const lotes = signals.meta.params.lotes;
  const cohorts = Array.isArray(lotes) ? lotes.flatMap((l) => (Array.isArray((l as { cohorts?: unknown })?.cohorts) ? (l as { cohorts: unknown[] }).cohorts : []))
    .filter((c): c is string => typeof c === "string").sort() : [];
  const from = signals.signals.map((s) => s.period.from).sort()[0];
  if (maxAge === null || !cohorts.length || !from) return null;
  return `Periods start on ${isoDate(from)}, before the first cohort (${cohorts[0]}): each capture also takes the pools megafilter still lists that are younger than ${horizon(maxAge)}, so the first one reaches back about that far.`;
}

export function SignalsView({ signals }: { signals: SignalsFile | null }) {
  if (!signals) return <NoData what="Signals" />;
  const m = signals.multiple_testing;
  const landmark = numParam(signals.meta.params, "landmark_h");
  const minGroup = numParam(signals.meta.params, "min_group"); // MIN_GROUP as written by derive-signals
  const minAtRisk = numParam(signals.meta.params, "min_at_risk"); // MIN_AT_RISK as written by buildSignals
  return (
    <div className="stack">
      <DataBlock source="coingecko" className="stack">
      <div className="stats">
        <Stat value={num(m.signals_tested)} label="signals tested" />
        <Stat value={num(m.bonferroni_threshold, 5)} label="Bonferroni threshold" sub={`α = ${num(m.alpha, 2)}`} />
      </div>
      <h3>P1 · surviving the first hour (only what is known at creation)</h3>
      <SignalTable rows={signals.signals.filter((s) => s.question === "P1")} minGroup={minGroup} minAtRisk={minAtRisk} />
      <h3>P2 · among tokens alive at the landmark (+{hours(landmark)}), reaching the long horizons</h3>
      <SignalTable rows={signals.signals.filter((s) => s.question === "P2")} minGroup={minGroup} minAtRisk={minAtRisk} />
      {periodNote(signals) && <p className="note" data-period-note>{periodNote(signals)}</p>}
      </DataBlock>
      <Provenance meta={signals.meta} />
    </div>
  );
}

// ---- Obvious vs correct ------------------------------------------------------------------------------------------
type ConfusionSet = NaiveFile["confusion_sets"][number];
/** Each set is one lote, downloaded at its own time: the set says when (never a figure mixing download times). */
function Downloaded({ set }: { set: ConfusionSet }) {
  return set.download ? <p className="provenance" data-download>Downloaded {isoMinute(set.download.from)}–{isoMinute(set.download.to)} UTC</p> : null;
}

export function MegafilterByAge({ naive }: { naive: NaiveFile | null }) {
  if (!naive || !naive.megafilter_by_age.length) return <NoData what="Megafilter by age" />;
  const dexes = [...new Set(naive.megafilter_by_age.map((r) => r.dex))];
  const widths = [...new Set(naive.megafilter_by_age.map((r) => Math.round(((Date.parse(r.window_to) - Date.parse(r.window_from)) / 36e5) * 100) / 100))];
  return (
    <DataBlock source="coingecko" className="stack">
      <p>Pools listed from one creation window of {widths.length === 1 ? hours(widths[0], 2) : num(null)}, by age. Log scale.</p>
      <p className="provenance" data-megafilter-t0>Megafilter read at {isoMinute(typeof naive.meta.params.megafilter_by_age_t0 === "string" ? naive.meta.params.megafilter_by_age_t0 : null)} UTC; ages are counted from that moment.</p>
      <div className="grid two">{dexes.map((d) => {
        const rows = naive.megafilter_by_age.filter((r) => r.dex === d).sort((a, b) => a.age_d - b.age_d);
        return (
          <div className="card" key={d}>
            <LaunchpadName name={d} />
            <CountChart color={colorOf(d)} label={`${d}: pools listed by megafilter, by age`} points={rows.map((r) => ({ label: `${num(r.age_d)} d`, n: r.n }))} />
          </div>
        );
      })}</div>
    </DataBlock>
  );
}

/** Rule and "active now" (with revivals) always together: the schema makes both required per row. */
const matrixCols = (quietH: number | null) => ["Launchpad", "Reserve", "n", "“Alive” by reserve", `Alive by rule at download − ${hours(quietH)}`, "Reserve “alive”, rule dead", "Active now",
  "Reserve “alive”, inactive now", "Revived"] as const;
/** Headers wrap so the matrix fits a desktop column; under 720 px each row stacks as a card, every cell with its column name (data-label). */
function MatrixTable({ rows, quietH }: { rows: Row[]; quietH: number | null }) {
  const MATRIX_COLS = matrixCols(quietH);
  return (
    <TableWrap><table className="numeric matrix stackable">
      <thead><tr>{MATRIX_COLS.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((r) => {
        const cells = [thresholdLabel(r.reserve_threshold_usd), num(r.n), kOfN(reserveAlive(r.rule), r.n), kOfN(activityAlive(r.rule), r.n),
          kOfN(r.rule.reserve_alive_activity_dead, r.n), kOfN(activityAlive(r.active_now), r.n), kOfN(r.active_now.reserve_alive_activity_dead, r.n),
          kOfN(r.revivals.k, r.revivals.n)];
        return (
          <tr key={`${r.launchpad}-${r.reserve_threshold_usd}`}>
            <td><LaunchpadName name={r.launchpad} /></td>
            {cells.map((v, i) => <td key={MATRIX_COLS[i + 1]} className="num" data-label={MATRIX_COLS[i + 1]}>{v}</td>)}
          </tr>
        );
      })}</tbody>
    </table></TableWrap>
  );
}

function ContrastCard({ r, quietH }: { r: Row; quietH: number | null }) {
  return (
    <div className="card" data-launchpad-card={r.launchpad}>
      <LaunchpadName name={r.launchpad} />
      <div className="stats pair">
        <Stat value={ratio(reserveAlive(r.rule), r.n)} label={`Looks “alive” (reserve ${thresholdLabel(r.reserve_threshold_usd)})`} sub={kOfN(reserveAlive(r.rule), r.n)} />
        <Stat value={ratio(activityAlive(r.active_now), r.n)} label={`Actually active (last ${hours(quietH)})`} sub={kOfN(activityAlive(r.active_now), r.n)} />
      </div>
      <div className="stats pair small">
        <Stat value={ratio(r.n - activityAlive(r.rule), r.n)} label="Dead by our rule" sub={kOfN(r.n - activityAlive(r.rule), r.n)} />
        <Stat value={ratio(r.revivals.k, r.revivals.n)} label="Revived" sub={kOfN(r.revivals.k, r.revivals.n)} />
      </div>
    </div>
  );
}

/** The cohorts of a set's batch, read from meta.params.lotes (publish.ts); null when the file does not say. */
export function setCohorts(params: Record<string, unknown>, lote: string | undefined): string[] | null {
  const lotes = params.lotes;
  if (!lote || !Array.isArray(lotes)) return null;
  const l = lotes.find((x) => typeof x === "object" && x !== null && (x as { lote?: unknown }).lote === lote) as { cohorts?: unknown } | undefined;
  const c = l?.cohorts;
  return Array.isArray(c) && c.length && c.every((x) => typeof x === "string") ? (c as string[]) : null;
}
/** "Batch 2 · curve reserve · cohorts 2026-12-04, 2026-12-07" (cohorts from the file); without them, no "cohort" word at all. */
export function setHeading(set: NaiveFile["confusion_sets"][number], params: Record<string, unknown>): string {
  if (set.population === "megafilter_tail") return `${set.label} · megafilter tail, not the cohort`;
  const c = setCohorts(params, set.lote);
  return c ? `${set.label} · ${c.length === 1 ? "cohort" : "cohorts"} ${c.join(", ")}` : set.label;
}

/**
 * Destination dust (docs/FINDINGS.md § F2, first seen in meteora-dbc): on the curve + destination set, a launchpad gets a note when
 * its "alive by reserve" count at the lowest threshold (> $0) exceeds the next one (≥ $100) by more than half of n, i.e. most of its
 * tokens hold some reserve but less than the next threshold. One note per such launchpad, every figure from naive.json; the curve
 * alone (same batch, same threshold) is quoted when that row exists.
 */
export function dustNotes(set: NaiveFile["confusion_sets"][number], sets: NaiveFile["confusion_sets"]): string[] {
  if (set.reserve !== "curve+destination") return [];
  const curve = sets.find((s) => s.lote === set.lote && s.reserve === "curve");
  const lps = [...new Set(set.rows.map((r) => r.launchpad))];
  return lps.flatMap((lp) => {
    const rows = set.rows.filter((r) => r.launchpad === lp).sort((a, b) => a.reserve_threshold_usd - b.reserve_threshold_usd);
    const lo = rows[0], next = rows[1];
    if (!lo || !next) return [];
    const a = reserveAlive(lo.rule), b = reserveAlive(next.rule);
    if (!(a - b > lo.n / 2)) return [];
    const c = curve?.rows.find((r) => r.launchpad === lp && r.reserve_threshold_usd === lo.reserve_threshold_usd);
    return [`${lp}: with the destination counted, ${kOfN(a, lo.n)} look “alive” at ${thresholdLabel(lo.reserve_threshold_usd)}`
      + (c ? `, against ${kOfN(reserveAlive(c.rule), c.n)} with the curve alone` : "")
      + `. ${num(a - b)} of them hold some reserve but less than ${usd(next.reserve_threshold_usd)} (dust): read the ${thresholdLabel(next.reserve_threshold_usd)} row, ${kOfN(b, next.n)}.`];
  });
}

export function ConfusionTables({ naive }: { naive: NaiveFile | null }) {
  if (!naive || !naive.confusion_sets.length) return <NoData what="Reserve vs activity" />;
  const quietH = numParam(naive.meta.params, "quiet_h");
  return (
    <div className="stack">{naive.confusion_sets.map((set) => (
      <DataBlock key={set.label} source="coingecko" className="stack">
        <h3>{setHeading(set, naive.meta.params)}</h3>
        <Downloaded set={set} />
        {set.rows.length ? (
          <>
            <div className="grid cards">{lowestRows(set.rows).map((r) => <ContrastCard key={r.launchpad} r={r} quietH={quietH} />)}</div>
            <details><summary>Full matrix (every reserve threshold)</summary><MatrixTable rows={set.rows} quietH={quietH} /></details>
          </>
        ) : <NoData />}
        {dustNotes(set, naive.confusion_sets).map((t) => <p key={t} className="note" data-dust-note>{t}</p>)}
        {set.rows.length > 0 && <p className="provenance" data-rule-note>Alive by rule: still at risk at download − {hours(quietH)} (censored there; the rule needs {hours(quietH)} of silence to call a death). Dead by rule: died before that. Tokens with fewer than {hours(quietH)} observed are not followed {hours(quietH)} and stay outside the matrix.</p>}
        {set.not_followed_48h.length > 0 && <p className="provenance">Not followed {hours(quietH)} (outside the matrix): {set.not_followed_48h.map((x) => `${x.launchpad} ${num(x.n)}`).join(" · ")}</p>}
      </DataBlock>
    ))}
    <Provenance meta={naive.meta} />
    </div>
  );
}

// ---- On-chain census (F1) ----------------------------------------------------------------------------------------
/** Census dates from meta.params.census_files (".../census-YYYY-MM-DD.jsonl"). */
const censusDates = (params: Record<string, unknown>): string[] => {
  const f = params.census_files;
  return Array.isArray(f) ? f.flatMap((x) => (typeof x === "string" ? (/census-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(x)?.[1] ?? []) : [])) : [];
};

const CHAIN_COLS = ["Mints", "Token-2022", "Mint/freeze active", "Transfer fee > 0", "Transfer hook", "Perm. delegate", "Close auth.", "Default state"] as const;
export function ChainView({ chain, kmN }: { chain: ChainFile | null; kmN?: number | null }) {
  if (!chain) return <NoData what="On-chain census" />;
  const dates = censusDates(chain.meta.params);
  return (
    <div className="stack">
      <DataBlock source="rpc" className="stack census">
      <p className="population">Population: the on-chain census of {dates.length ? dates.join(", ") : num(null)} —{" "}
        {num(chain.meta.n)} mints, every mint in the captured cohorts (pilot tokens included). It is not the survival population
        (Kaplan-Meier: {kmN === undefined || kmN === null ? num(null) : `${num(kmN)} tokens`}).</p>
      <TableWrap><table className="numeric stackable">
        <thead><tr>{["Launchpad", ...CHAIN_COLS].map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{chain.per_launchpad.map((l) => {
          const counts = [l.token2022, l.mint_or_freeze_active, l.transfer_fee_gt0, l.transfer_hook, l.permanent_delegate, l.mint_close_authority, l.default_account_state];
          const cells = [num(l.n_mints), ...counts.map((k) => kPct(k, l.n_mints))]; // one format for every count: k (share of n_mints)
          return (
            <tr key={l.launchpad}><td><LaunchpadName name={l.launchpad} /></td>
              {cells.map((v, i) => <td key={CHAIN_COLS[i]} className="num" data-label={CHAIN_COLS[i]}>{v}</td>)}</tr>
          );
        })}</tbody>
      </table></TableWrap>
      <p className="provenance">Slots {num(chain.slot_range.from)}–{num(chain.slot_range.to)}.</p>
      </DataBlock>
      <DataBlock source="both" className="contrast" rpcLineAbove>
      <p>CoinGecko vs chain: {kOfN(chain.contrast_b.revoked_onchain, chain.contrast_b.n)} have mint and freeze revoked on-chain;
        CoinGecko reports null for {kOfN(chain.contrast_b.coingecko_null, chain.contrast_b.n)}.</p>
      </DataBlock>
      <Provenance meta={chain.meta} />
    </div>
  );
}

// ---- Overview ----------------------------------------------------------------------------------------------------
/** The lote the overview shows; the others are on /obvious-vs-correct. */
export const OVERVIEW_LOTE = "1";
const Explore = ({ href }: { href: string }) => <Link className="explore" href={href}>Explore →</Link>;

export function OverviewView({ km, naive, signals }: { km: KmFile | null; naive: NaiveFile | null; signals: SignalsFile | null }) {
  const v = mainVariant(km);
  const h1 = v ? ticksOf(v.launchpads)[0] ?? null : null;
  // Lote 1 (cohort 12-02, the longest follow-up), curve reserve: found by its fields, never by position in the array.
  const cohort = naive?.confusion_sets.find((s) => s.population === "cohort" && s.lote === OVERVIEW_LOTE && s.reserve === "curve") ?? null;
  const quietH = numParam(naive?.meta.params, "quiet_h");
  const kept = signals?.signals.filter((s) => s.status === "kept").length ?? null;
  return (
    <div className="sections-stack">
      <section className="lead">
        {/* The figure goes in the title only when it exists; "no data" belongs to the data block, never to a heading. */}
        <h2>{h1 !== null ? `Dead within the first ${horizon(h1)}` : "Dead in the first hours"}</h2>
        {v && h1 !== null ? (
          <DataBlock source="coingecko"><div className="stats hero-stats">{v.launchpads.map((lp) => {
            const p = lp.horizons.find((x) => x.horizon_h === h1);
            const dead = p && !p.no_data && p.S !== null ? 1 - p.S : null;
            return <Stat key={lp.launchpad} value={pct(dead)} label={<LaunchpadName name={lp.launchpad} />} sub={`n = ${num(lp.n_in_km)}${lp.sampled ? " (sample)" : ""}`} />;
          })}</div></DataBlock>
        ) : <NoData />}
        <Explore href="/launchpads" />
      </section>
      <section>
        <h2>Looks “alive” vs actually active</h2>
        {cohort && cohort.rows.length ? (
          <DataBlock source="coingecko"><p className="provenance">{cohort.label}</p><Downloaded set={cohort} />
            <div className="grid cards">{lowestRows(cohort.rows).map((r) => <ContrastCard key={r.launchpad} r={r} quietH={quietH} />)}</div></DataBlock>
        ) : <NoData />}
        <Link className="explore" href="/obvious-vs-correct" data-all-lotes>All batches →</Link>
      </section>
      <section>
        <h2>Signals that predict anything</h2>
        {signals ? (
          <DataBlock source="coingecko">
            <div className="stats"><Stat value={kOfN(kept, signals.multiple_testing.signals_tested)} label="signals kept" /></div>
            <p className="note">The rest are published as discarded, with their figures.</p>
          </DataBlock>
        ) : <NoData />}
        <Explore href="/signals" />
      </section>
      <section>
        <h2>Method and limits</h2>
        <p className="note">What counts as alive, how censoring works, and what this study cannot tell you.</p>
        <Explore href="/methodology" />
      </section>
    </div>
  );
}

// ---- Methodology (values from the files' params; never typed here) -----------------------------------------------
type ByLote = NonNullable<SignalsFile["by_lote"]>;
const loteName = (l: string) => (l === "union" ? "all batches" : `batch ${l}`);
const ARROW = { higher: "↑", lower: "↓", none: "=" } as const;
/** Pairs the limitations paragraph cites as examples; what it says about them is read from by_lote. */
export const UNSTABLE_EXAMPLES = ["token2022@raydium-launchlab", "transfer_fee@meteora-dbc"] as const;
/** "batch 1 kept (lower), batch 2 kept (higher), all batches discarded", from the file. */
export function byLoteSummary(b: ByLote | undefined, id: string): string {
  const r = b?.rows.find((x) => x.id === id);
  return r ? r.per.map((x) => `${loteName(x.lote)} ${x.status}${x.effect ? ` (${x.effect})` : ""}`).join(", ") : num(null);
}
function ByLoteTable({ b }: { b: ByLote }) {
  return (
    <TableWrap><table className="stackable by-lote">
      <thead><tr><th>Pair</th>{b.lotes.map((l) => <th key={l}>{loteName(l)}</th>)}</tr></thead>
      <tbody>{b.rows.map((r) => (
        <tr key={r.id}><td>{r.id}</td>{r.per.map((x) => (
          <td key={x.lote} data-label={loteName(x.lote)}>{x.status}, p {pValue(x.p)}{x.effect && ` ${ARROW[x.effect]}`}<span className="ci"> n = {num(x.n)}</span></td>
        ))}</tr>
      ))}</tbody>
    </table></TableWrap>
  );
}

export function MethodologyView({ km, naive, signals }: { km: KmFile | null; naive: NaiveFile | null; signals?: SignalsFile | null }) {
  const v = mainVariant(km);
  const p = (k: string) => numParam(km?.meta.params, k);
  const hs = v ? ticksOf(v.launchpads) : [];
  return (
    <div className="stack prose">
      <h2>What "alive" means</h2>
      <ul>
        <li>Active hour: volume ≥ {usd(p("active_hour_usd"))}.</li>
        <li>Sustained hour: an active hour whose trailing {hours(p("sustain_window_h"))} volume is ≥ {usd(v?.sustain_usd)}.</li>
        <li>Death: the first sustained hour not followed by another within the next {hours(p("quiet_h"))}. Revivals do not move the time
          of death: they are published separately, next to "active now".</li>
        <li data-censoring>Censoring: every token that has not died is censored at its own download − {hours(p("quiet_h"))} (stability margin:
          {" "}{hours(p("margin_h"))}), the last hour at which the rule has decided every token. It depends only on the token&apos;s age at
          download, never on its activity. Tokens not dead with fewer than {hours(p("quiet_h"))} observed are &quot;not followed {hours(p("quiet_h"))}&quot;: out of
          the curves and counted apart. The previous rule (censoring at the last sustained hour) is kept as a sensitivity variant.</li>
        <li>Published horizons: {hs.length ? hs.map(horizon).join(" · ") : num(null)}. With fewer than {num(p("min_at_risk"))} tokens at risk,
          a point is withheld: the table says how many are still at risk and how many died or left follow-up before the horizon, to tell
          "few survivors" from "not followed long enough".</li>
      </ul>
      <h2>Why there is no "30-day survival"</h2>
      <p>Megafilter stops listing most pools after a few days: what it still lists at large ages is not the cohort, it is what the API keeps.</p>
      <MegafilterByAge naive={naive} />
      <h2>Signals dropped before any test</h2>
      <p>They do not count in the number of tests (the Bonferroni denominator): each one is out for the reason given, with its datum.</p>
      {signals?.excluded_before_testing?.length ? (
        <DataBlock source="both"><TableWrap><table className="stackable excluded">
          <thead><tr><th>Candidate</th><th>Why it is out</th><th>Datum</th></tr></thead>
          <tbody>{signals.excluded_before_testing.map((x) => (
            <tr key={x.id}><td>{x.label}</td><td className="wrap" data-label="Why it is out">{x.reason}</td>
              <td className="wrap" data-label="Datum">{x.datum || num(null)}</td></tr>
          ))}</tbody>
        </table></TableWrap></DataBlock>
      ) : <NoData />}
      <h2>Signals by batch (descriptive)</h2>
      <p>The tests are run once, on all batches together (the signals page). Here each pair is repeated on each weekly batch alone, to
        show whether an effect holds from one cohort to the next. These are not tests and do not count in the number of tests.
        ↑ / ↓: survival higher / lower with the signal. First-hour volume above the median uses each batch&apos;s own median, so in those rows
        the threshold of a batch is not the one of all batches together.</p>
      {signals?.by_lote ? <DataBlock source="coingecko"><ByLoteTable b={signals.by_lote} /></DataBlock> : <NoData />}
      <h2>What this study cannot tell you</h2>
      <ul>
        <li>Why a token dies: we measure when trading stops, not the cause.</li>
        <li>Anything about tokens launched before the cohorts we follow: they cannot be reconstructed backwards.</li>
        <li>Holder concentration at launch: CoinGecko does not provide it backwards.</li>
        <li>Whether volume is organic: bot volume counts as activity.</li>
        <li>pump-fun is studied through a sample; the other launchpads in full. Their figures are never pooled as if all were samples.</li>
        <li>The pump-fun sample was drawn by pages (blocks of consecutive pools), so its confidence intervals come from a bootstrap
          that resamples whole pages, not from the usual formula, which would make them too narrow.</li>
        <li>Signals in the pump-fun sample: the log-rank test assumes independent tokens, which a page sample is not, so a signal is
          kept only if a bootstrap that resamples whole pages gives an interval for the survival difference (with minus without) that
          excludes zero, at the Bonferroni-adjusted level. That decision uses each group's survival estimate without the minimum at
          risk, so that a group where almost every token dies still counts; the survival values shown keep the minimum at risk.</li>
        <li>Where the usual confidence interval is undefined (no death yet, or every token dead), the interval is the exact binomial
          one on the tokens still at risk.</li>
        <li>A few pump-fun pages of the first capture were dropped for low density; the sampling fraction counts only the pages kept.
          This may bias that capture slightly.</li>
        <li data-censoring-limit>Censoring depends only on the age at download, so it is not informative. Its edge: a token that dies exactly
          one hour after its censoring point counts as a death, while tokens still active are censored one hour earlier (the same one-hour
          edge as the creation candle).</li>
        {/* The claim and its examples stand only on the by-batch table: without it, no claim and no example ids. */}
        <li data-unstable>{signals?.by_lote ? <>Signal effects are not stable across weekly cohorts.{" "}
          {UNSTABLE_EXAMPLES.map((id) => `${id}: ${byLoteSummary(signals.by_lote, id)}`).join(". ")}. The published decision is the one on
          all batches together; the table above shows every pair by batch.</> : <>Stability of signal effects across weekly cohorts: {num(null)}.</>}</li>
      </ul>
    </div>
  );
}
