// Pilot (no network): apply the exact death rule (src/survival/death.ts, with virtual creation hour and
// end-of-hour convention) to the 300 pilot tokens.
// Hourly series from the creation hour (h = 0 = candle containing pool_created_at):
// curve candles starting before completed_at + destination candles from the hour of completed_at.
// lastObservedHour = last complete hour before the token's earliest OHLCV fetch; stability margin = 0
// (not fixed yet: the stability test of spike h has no day 1).
// Usage: tsx scripts/pilot/death-recompute.ts
import fs from "node:fs";
import { deathOf } from "../../src/survival/death.js";

const MARGIN_H = 0;
const A = JSON.parse(fs.readFileSync("data/raw/pilot/analysis.json", "utf8"));
const raw = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const fetchedAt = (f: string) => {
  const m = f.split("/").at(-1)!.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/)!;
  return Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) / 1000;
};
const H = 3600;

const rows = A.tokens.map((t: any) => {
  const created = Date.parse(t.pool_created_at) / 1000, h0 = Math.floor(created / H) * H;
  const comp = t.graduated && t.completed_at ? Date.parse(t.completed_at) / 1000 : null;
  const cc: number[][] = raw(t.curve_rawFile).data.attributes.ohlcv_list;
  const dc: number[][] = t.dest_rawFile ? raw(t.dest_rawFile).data.attributes.ohlcv_list : [];
  const fetch = Math.min(fetchedAt(t.curve_rawFile), t.dest_rawFile ? fetchedAt(t.dest_rawFile) : Infinity);
  const lastObservedHour = (Math.floor(fetch / H) * H - H - h0) / H - MARGIN_H; // last complete hour
  const v = new Array<number>(lastObservedHour + 1).fill(0);
  const add = (ts: number, usd: number) => { const i = (ts - h0) / H; if (i >= 0 && i <= lastObservedHour) v[i]! += usd; };
  for (const c of cc) if (comp == null || c[0]! < comp) add(c[0]!, c[5]!);
  if (comp != null) for (const c of dc) if (c[0]! >= Math.floor(comp / H) * H) add(c[0]!, c[5]!);
  const r = deathOf(v, lastObservedHour);
  return { dex: t.dex, mint: t.mint, lastObservedHour, ...r,
    revival_observable: r.status === "dead" && lastObservedHour > r.h_star + 48 };
});

const pct = (k: number, n: number) => (n ? +((100 * k) / n).toFixed(1) : null);
const groups = [...[...new Set<string>(rows.map((r: any) => r.dex))].sort(), "ALL"];
const per: Record<string, any> = {};
for (const g of groups) {
  const xs = rows.filter((r: any) => g === "ALL" || r.dex === g), n = xs.length;
  const dead = xs.filter((r: any) => r.status === "dead");
  const deadBy = (T: number) => dead.filter((r: any) => r.T <= T).length;
  const revRisk = dead.filter((r: any) => r.revival_observable), revived = revRisk.filter((r: any) => r.revivals > 0);
  const obs = xs.map((r: any) => r.lastObservedHour).sort((a: number, b: number) => a - b);
  const censored = xs.filter((r: any) => r.status === "censored").length, noInfo = xs.filter((r: any) => r.status === "no_info").length;
  per[g] = { n, dead: dead.length, censored, censored_pct: pct(censored, n), no_info: noInfo, no_info_pct: pct(noInfo, n),
    dead_t0: deadBy(0), dead_t0_pct: pct(deadBy(0), n),
    dead_by_1h_pct: pct(deadBy(1), n), dead_by_6h_pct: pct(deadBy(6), n), dead_by_24h_pct: pct(deadBy(24), n),
    revival_at_risk: revRisk.length, revived: revived.length, revived_pct: pct(revived.length, revRisk.length),
    dead_t0_with_revival: dead.filter((r: any) => r.T === 0 && r.revivals > 0).length,
    observed_hours_min: obs[0]! + 1, observed_hours_median: obs[Math.floor(obs.length / 2)]! + 1,
    short_observation_lt24h: xs.filter((r: any) => r.lastObservedHour < 23).length };
}
fs.writeFileSync("data/raw/pilot/death-recompute.json", JSON.stringify({ generated_at: new Date().toISOString(),
  rule: "src/survival/death.ts", margin_h: MARGIN_H, per_group: per, rows }, null, 2));
console.log("saved data/raw/pilot/death-recompute.json");
for (const g of groups) console.log(g, JSON.stringify(per[g]));
for (const r of rows.filter((r: any) => r.revivals > 0)) console.log("revived", r.dex, r.mint, r.h_star, r.T, r.revivals);
