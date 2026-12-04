// SMOKE TEST ONLY (pilot, excluded from every result): Kaplan-Meier per launchpad on data/raw/pilot/death-recompute.json,
// to check the shape of the curves and that km.ts / logrank.ts run on real rows. No network.
// Two censoring variants, side by side:
//   rule:       the current rule (deathOf): censored at T = lastObservedHour + 1;
//   diagnostic: censored at h* (only T > h* is known while h*'s 48 h quiet window is incomplete; h* = −1 → no information).
// Usage: tsx scripts/pilot/km-smoke.ts   -> data/raw/pilot/km-smoke.json
import fs from "node:fs";
import { kaplanMeier, survivalAt, type SurvObs } from "../../src/survival/km.js";
import { logRank } from "../../src/survival/logrank.js";

const D = JSON.parse(fs.readFileSync("data/raw/pilot/death-recompute.json", "utf8"));
const HORIZONS = [0, 1, 6, 24];
type Row = { dex: string; status: "dead" | "censored"; T: number; h_star: number };
const rows: Row[] = D.rows;
const variants: Record<string, (r: Row) => SurvObs> = {
  rule: (r) => ({ T: r.T, event: r.status === "dead" ? 1 : 0 }),
  diagnostic: (r) => (r.status === "dead" ? { T: r.T, event: 1 } : { T: r.h_star, event: 0 }),
};
const dexes = [...new Set(rows.map((r) => r.dex))].sort();
const fmt = (x: any) => (x.noData ? `sin dato (${x.atRiskRows})` : `${(100 * x.S).toFixed(1)} %` +
  (x.lower !== null ? ` [${(100 * x.lower).toFixed(1)}–${(100 * x.upper).toFixed(1)}]` : "") + ` (${x.atRiskRows})`);
const out: any = { generated_at: new Date().toISOString(), source: "data/raw/pilot/death-recompute.json", note: "pilot, excluded; smoke test only", variants: {} };
for (const [v, f] of Object.entries(variants)) {
  const per: any = {};
  const lines: string[] = [];
  for (const d of dexes) {
    const o = rows.filter((r) => r.dex === d).map(f);
    const km = kaplanMeier(o);
    per[d] = { n: o.length, dead: o.filter((x) => x.event === 1).length, at: HORIZONS.map((h) => survivalAt(km, o, h)) };
    lines.push(`| ${d} | ${o.length} | ${per[d].dead} | ${per[d].at.map(fmt).join(" | ")} |`);
  }
  const lr = logRank(Object.fromEntries(dexes.map((d) => [d, rows.filter((r) => r.dex === d).map(f)])));
  out.variants[v] = { per_launchpad: per, logrank: { chi2: lr.chi2, df: lr.df, p: lr.p }, table: lines };
  console.log(`\n${v}  (log-rank 6 launchpads: chi2 ${lr.chi2.toFixed(1)}, df ${lr.df}, p ${lr.p.toExponential(2)})`);
  console.log(`| launchpad | n | muertos | ${HORIZONS.map((h) => `S(${h} h)`).join(" | ")} |`);
  for (const l of lines) console.log(l);
}
fs.writeFileSync("data/raw/pilot/km-smoke.json", JSON.stringify(out, null, 2));
console.log("\nsaved data/raw/pilot/km-smoke.json");
