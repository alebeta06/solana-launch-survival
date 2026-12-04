// SMOKE TEST ONLY (pilot, excluded from every result): Kaplan-Meier per launchpad on data/raw/pilot/death-recompute.json,
// to check the shape of the curves and that km.ts / logrank.ts run on real rows. No network.
// Current rule (deathOf): censored at T = h*; "no_info" rows (h* = −1, < 48 h observed) are out of KM and counted apart.
// Usage: tsx scripts/pilot/km-smoke.ts   -> data/raw/pilot/km-smoke.json
import fs from "node:fs";
import { kaplanMeier, survivalAt, type SurvObs } from "../../src/survival/km.js";
import { logRank } from "../../src/survival/logrank.js";

const D = JSON.parse(fs.readFileSync("data/raw/pilot/death-recompute.json", "utf8"));
const HORIZONS = [0, 1, 6, 24];
type Row = { dex: string; status: "dead" | "censored" | "no_info"; T: number | null; h_star: number };
const rows: Row[] = D.rows;
const toObs = (r: Row): SurvObs => ({ T: r.T!, event: r.status === "dead" ? 1 : 0 });
const dexes = [...new Set(rows.map((r) => r.dex))].sort();
const fmt = (x: any) => (x.noData ? `sin dato (${x.atRiskRows})` : `${(100 * x.S).toFixed(1)} %` +
  (x.lower !== null ? ` [${(100 * x.lower).toFixed(1)}–${(100 * x.upper).toFixed(1)}]` : "") + ` (${x.atRiskRows})`);
const per: any = {};
const lines: string[] = [];
for (const d of dexes) {
  const all = rows.filter((r) => r.dex === d), inKm = all.filter((r) => r.status !== "no_info");
  const o = inKm.map(toObs), km = kaplanMeier(o);
  per[d] = { n: all.length, no_info: all.length - inKm.length, n_km: o.length, dead: o.filter((x) => x.event === 1).length,
    censored: o.filter((x) => x.event === 0).length, at: HORIZONS.map((h) => survivalAt(km, o, h)) };
  const p = per[d];
  lines.push(`| ${d} | ${p.n} | ${p.no_info} | ${p.n_km} | ${p.dead} | ${p.censored} | ${p.at.map(fmt).join(" | ")} |`);
}
const lr = logRank(Object.fromEntries(dexes.map((d) => [d, rows.filter((r) => r.dex === d && r.status !== "no_info").map(toObs)])));
const out = { generated_at: new Date().toISOString(), source: "data/raw/pilot/death-recompute.json",
  note: "pilot, excluded; smoke test only", rule: "censored at T = h*; no_info out of KM", horizons: HORIZONS,
  per_launchpad: per, logrank: { chi2: lr.chi2, df: lr.df, p: lr.p }, table: lines };
console.log(`log-rank 6 launchpads: chi2 ${lr.chi2.toFixed(1)}, df ${lr.df}, p ${lr.p.toExponential(2)}`);
for (const l of lines) console.log(l);
fs.writeFileSync("data/raw/pilot/km-smoke.json", JSON.stringify(out, null, 2));
console.log("saved data/raw/pilot/km-smoke.json");
