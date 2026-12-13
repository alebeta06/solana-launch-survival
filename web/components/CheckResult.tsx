// Rendering of an /api/check answer (docs/check-plan.md § 5). Every figure comes from the answer; a missing one says "no data".
import type { CheckBody, Position } from "@/lib/server/check";
import { hours, num, pct, usd } from "@/lib/format";
import { DataBlock } from "./common";

const yesNo = (b: boolean | null | undefined) => (b === null || b === undefined ? "no data" : b ? "yes" : "no");

function statusLine(s: NonNullable<CheckBody["status"]>): string {
  switch (s.value) {
    case "dead": return `Dead at hour ${num(s.T)}: its last sustained hour was ${num(s.h_star)}, and none followed in the next 48 h.`;
    case "censored": return `Alive (censored): followed through ${hours(s.T)} (its download − 48 h), alive by the study's rule.`;
    case "not_followed_48h": return "Not followed 48 h yet: fewer than 48 h observed, so the study's rule cannot decide.";
    default: return `Not computed: ${s.withheld_reasons.join("; ")}.`;
  }
}

function PositionLine({ p, status }: { p: Position | undefined; status: string | null | undefined }) {
  if (!p || !p.available) return <p className="nodata">Position on the curve: no data{p && !p.available ? ` (${p.reason})` : ""}.</p>;
  if (p.beyond_published) return <p>Hour {num(p.at_h)} is beyond the published horizons of {p.launchpad}.</p>;
  if (p.no_data || p.S === null) return <p className="nodata">Position on the {p.launchpad} curve at hour {num(p.at_h)}: no data{p.min_at_risk === null ? "" : ` (fewer than ${num(p.min_at_risk)} tokens at risk)`}.</p>;
  const ci = `95% CI ${pct(p.ci_low)}–${pct(p.ci_high)}, ${num(p.n_at_risk)} at risk`;
  return (
    <p>
      {status === "dead" ? `Of the tokens launched on ${p.launchpad}, ${pct(p.S)} lived longer than this one (${hours(p.at_h)})`
        : `Of the tokens launched on ${p.launchpad}, ${pct(p.S)} were still alive at ${hours(p.at_h)}, where this one is`} ({ci}).
      {p.test_sample ? " Curve from the test sample, not the study." : ""}
    </p>
  );
}

export function CheckResult({ http, body }: { http: number; body: unknown }) {
  const b = body as Partial<CheckBody> & { error?: string; message?: string; cached?: boolean };
  if (http !== 200) return <p role="status" className="nodata">{b.message ?? `Error ${http}`}</p>;
  const source = <p className="provenance">Fetched at {b.fetched_at}{b.cached ? " (cached)" : ""}; {num(b.calls)} API calls.</p>;
  if (b.kind === "no_pools")
    return <div role="status"><DataBlock source="coingecko" className="stack"><p>CoinGecko has no pools for this mint on Solana.</p>{source}</DataBlock></div>;
  if (b.kind === "not_launchpad")
    return <div role="status"><DataBlock source="coingecko" className="stack"><p>Not launched on one of the 6 launchpads studied. Its pools are on: {b.dexes?.join(", ")}.</p>{source}</DataBlock></div>;
  const s = b.status!;
  const r = b.reserve;
  return (
    <div role="status"><DataBlock source="coingecko" className="stack check-result">
      <p><strong>{b.launchpad}</strong> · created {b.pool_created_at} · age {hours(b.age_h)} ·{" "}
        {b.graduated ? `graduated at ${b.completed_at ?? "no data"}` : "not graduated"}</p>
      <h3>Status by the study&apos;s rule</h3>
      <p className="check-status">{statusLine(s)}</p>
      {s.revivals ? <p>Revivals after its death: {num(s.revivals)} sustained hours.</p> : null}
      <p>Active now (a sustained hour in the last 48 observed hours): <strong>{yesNo(b.active_now)}</strong></p>
      {b.sustained ? <p>Sustained hours: {num(b.sustained.count)} (first {num(b.sustained.first)}, last {num(b.sustained.last)}).</p> : null}
      {b.pools_without_candles?.length ? <p className="nodata">No candles for: {b.pools_without_candles.join(", ")}.</p> : null}
      <h3>Reserve vs activity (the obvious way vs the correct way)</h3>
      {r ? (
        <table className="numeric">
          <thead><tr><th>Reserve threshold</th><th>“Alive” by reserve (now: {usd(r.total_usd)})</th><th>Alive by sustained activity</th></tr></thead>
          <tbody>{r.alive_by_reserve.map((x) => (
            <tr key={x.threshold_usd}><td>{x.threshold_usd === 0 ? "> $0" : `≥ ${usd(x.threshold_usd)}`}</td><td>{yesNo(x.alive)}</td><td>{yesNo(r.alive_by_activity)}</td></tr>
          ))}</tbody>
        </table>
      ) : <p className="nodata">Reserve: no data.</p>}
      {b.graduated ? <p className="provenance">Liquidity left in a bonding curve after graduation is not tradable liquidity.</p> : null}
      <h3>Position on its launchpad&apos;s survival curve</h3>
      <PositionLine p={b.position} status={s.value} />
      <p className="provenance">The rule measures when trading stops, not why. Bot volume counts as activity.</p>
      {source}
    </DataBlock></div>
  );
}
