// Regression of stages 4–5 against the pilot (docs/pilot.md § Recálculo): the pilot's raw OHLCV through buildSeries + deathOf,
// compared token by token with data/raw/pilot/death-recompute.json (scripts/pilot/death-recompute.ts). No network.
// That file has the rule of its day (censored at T = h*): the comparison goes through lastSustainedCensoring; `counts_admin`
// are the same tokens under the rule of 13-dic (censored at lastObservedHour − 48).
// Pilot inputs: curve + destination only (the pilot has no extra pools); fetch time = earliest raw-file time, as the pilot did.
import fs from "node:fs";
import path from "node:path";
import { deathOf, lastSustainedCensoring } from "../../../src/survival/death.js";
import { buildSeries, type Candle } from "./series.js";

export const fetchedAtOfRaw = (f: string) => {
  const m = path.basename(f).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/);
  if (!m) throw new Error(`raw file without timestamp: ${f}`);
  return Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) / 1000;
};

export interface PilotDiff { mint: string; dex: string; field: string; published: unknown; now: unknown; why: string }

export function pilotRegression(root: string) {
  const A = JSON.parse(fs.readFileSync(path.join(root, "data/raw/pilot/analysis.json"), "utf8"));
  const P = JSON.parse(fs.readFileSync(path.join(root, "data/raw/pilot/death-recompute.json"), "utf8"));
  const published = new Map<string, any>(P.rows.map((r: any) => [r.mint, r]));
  const candles = (f: string): Candle[] => JSON.parse(fs.readFileSync(path.join(root, f), "utf8")).data.attributes.ohlcv_list;
  const diffs: PilotDiff[] = [];
  const counts = { dead: 0, censored: 0, no_info: 0 };
  const counts_admin = { dead: 0, censored: 0, not_followed_48h: 0 };
  for (const t of A.tokens) {
    const graduated = !!(t.graduated && t.completed_at);
    const s = buildSeries({
      createdAt: t.pool_created_at, completedAt: graduated ? t.completed_at : null,
      curve: candles(t.curve_rawFile), destination: graduated ? (t.dest_rawFile ? candles(t.dest_rawFile) : []) : null, extras: [],
      fetchedAt: Math.min(fetchedAtOfRaw(t.curve_rawFile), t.dest_rawFile ? fetchedAtOfRaw(t.dest_rawFile) : Infinity),
    });
    const a = deathOf(s.volumes, s.lastObservedHour);
    counts_admin[a.status]++;
    const d = { ...a, ...lastSustainedCensoring(a) };
    counts[d.status]++;
    const p = published.get(t.mint);
    if (!p) { diffs.push({ mint: t.mint, dex: t.dex, field: "row", published: null, now: d, why: "not in death-recompute.json" }); continue; }
    for (const k of ["status", "T", "h_star", "revivals"] as const)
      if (p[k] !== d[k]) diffs.push({ mint: t.mint, dex: t.dex, field: k, published: p[k], now: d[k], why: "" });
    if (p.lastObservedHour !== s.lastObservedHour) diffs.push({ mint: t.mint, dex: t.dex, field: "lastObservedHour", published: p.lastObservedHour, now: s.lastObservedHour, why: "" });
  }
  return { n: A.tokens.length, counts, counts_admin, diffs };
}
