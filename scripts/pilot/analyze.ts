// Pilot analysis (no network): activity distributions to choose the "alive" thresholds.
// Per token: hourly USD volume = curve candles before completed_at + destination candles from the hour of completed_at.
// Windows of 24 h from the curve's pool_created_at (window 0 = first 24 h); a candle goes to the window of its
// start time (the creation-hour candle, which starts before creation, goes to window 0). Only windows that are
// complete at download time (window end ≤ hour floor of the earliest OHLCV fetch of that token) are used.
// Usage: tsx scripts/pilot/analyze.ts
import fs from "node:fs";

const P = JSON.parse(fs.readFileSync("data/raw/pilot/pilot-tokens.json", "utf8"));
const ixFile = "data/raw/pilot/" + fs.readdirSync("data/raw/pilot").filter((f) => f.startsWith("index-")).sort().at(-1);
const IX = JSON.parse(fs.readFileSync(ixFile, "utf8")).requests as any[];
const raw = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const fetchedAt = (f: string) => { // raw file name starts with the request timestamp, e.g. 2026-12-03T19-34-16-080Z
  const m = f.split("/").at(-1)!.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/)!;
  return Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) / 1000;
};
const HOUR = 3600, DAY = 86400, ACTIVE_HOUR_USD = 1;

const lp = new Map<string, any>();
for (const r of IX.filter((x) => x.kind === "multi" && x.status === 200))
  for (const p of raw(r.rawFile).data) lp.set(p.attributes.address, p.attributes.launchpad_details ?? null);
const ohlcv = (kind: string, key: string) => IX.find((x) => x.kind === kind && x.key === key && x.status === 200);

type Candle = { ts: number; o: number; h: number; l: number; c: number; v: number };
const candles = (r: any): Candle[] => (raw(r.rawFile).data.attributes.ohlcv_list as number[][])
  .map(([ts, o, h, l, c, v]) => ({ ts: ts!, o: o!, h: h!, l: l!, c: c!, v: v! }));

const tokens: any[] = [];
const issues: any[] = [];
for (const t of P.tokens) {
  const d = lp.get(t.pool_address);
  const created = Date.parse(t.pool_created_at) / 1000;
  const cr = ohlcv("ohlcv_curve", t.pool_address);
  if (!cr) { issues.push({ mint: t.base_token_mint, issue: "no curve OHLCV" }); continue; }
  const graduated = !!(d?.completed && d?.migrated_destination_pool_address);
  const completedAt = graduated && d.completed_at ? Date.parse(d.completed_at) / 1000 : null;
  const dr = graduated ? ohlcv("ohlcv_dest", d.migrated_destination_pool_address) : null;
  if (graduated && !dr) issues.push({ mint: t.base_token_mint, issue: "graduated but no destination OHLCV" });
  const cc = candles(cr), dc = dr ? candles(dr) : [];
  if (cc.length >= 1000 || dc.length >= 1000) issues.push({ mint: t.base_token_mint, issue: "1000 candles: possibly truncated" });
  const keptCurve = completedAt == null ? cc : cc.filter((x) => x.ts < completedAt);
  const droppedCurveVol = cc.filter((x) => !keptCurve.includes(x)).reduce((s, x) => s + x.v, 0);
  const keptDest = completedAt == null ? [] : dc.filter((x) => x.ts >= Math.floor(completedAt / HOUR) * HOUR);
  const all = [...keptCurve, ...keptDest];
  const cutoff = Math.floor(Math.min(fetchedAt(cr.rawFile), dr ? fetchedAt(dr.rawFile) : Infinity) / HOUR) * HOUR;
  const nComplete = Math.max(0, Math.floor((cutoff - created) / DAY));
  const hourVol = new Map<number, number>();
  for (const x of all) hourVol.set(x.ts, (hourVol.get(x.ts) ?? 0) + x.v);
  const win = (ts: number) => Math.max(0, Math.floor((ts - created) / DAY));
  const windows = Array.from({ length: nComplete }, (_, w) => ({ w, vol: 0, activeHours: 0, candles: 0, flat: true }));
  for (const [ts, v] of hourVol) { const w = win(ts); if (w < nComplete) { windows[w]!.vol += v; if (v >= ACTIVE_HOUR_USD) windows[w]!.activeHours++; } }
  for (const x of all) { const w = win(x.ts); if (w < nComplete) { windows[w]!.candles++; if (x.h !== x.l) windows[w]!.flat = false; } }
  for (const w of windows) { w.vol = +w.vol.toFixed(6); if (!(w.vol > 0)) w.flat = false; }
  tokens.push({ dex: t.dex, mint: t.base_token_mint, curve: t.pool_address, pool_created_at: t.pool_created_at,
    graduated, completed_at: d?.completed_at ?? null, destination: graduated ? d.migrated_destination_pool_address : null,
    curve_candles: cc.length, dest_candles: dc.length, dropped_curve_after_graduation_usd: +droppedCurveVol.toFixed(2),
    cutoff: new Date(cutoff * 1000).toISOString(), complete_windows: nComplete, windows,
    curve_rawFile: cr.rawFile, dest_rawFile: dr?.rawFile ?? null });
}

const q = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b);
  const i = p * (s.length - 1), lo = Math.floor(i), hi = Math.ceil(i); return +(s[lo]! + (s[hi]! - s[lo]!) * (i - lo)).toFixed(2); };
const pct = (k: number, n: number) => (n ? +((100 * k) / n).toFixed(1) : null);
const groups = [...[...new Set(tokens.map((t) => t.dex))].sort(), "ALL"];
const sel = (g: string) => tokens.filter((t) => g === "ALL" || t.dex === g);
const bucket = (h: number) => (h === 0 ? "0" : h <= 3 ? String(h) : h <= 6 ? "4-6" : h <= 12 ? "7-12" : "13-24");
const BUCKETS = ["0", "1", "2", "3", "4-6", "7-12", "13-24"];

const out: any = { generated_at: new Date().toISOString(), index: ixFile, active_hour_usd: ACTIVE_HOUR_USD, issues, per_group: {} };
for (const g of groups) {
  const ts = sel(g), W = ts.flatMap((t) => t.windows);
  const r: any = { tokens: ts.length, graduated: ts.filter((t) => t.graduated).length, windows: W.length,
    tokens_by_complete_windows: ts.reduce((m: any, t) => ((m[t.complete_windows] = (m[t.complete_windows] ?? 0) + 1), m), {}) };
  r.a_volume_quantiles = Object.fromEntries([0, 1, 3, 6, 7].map((w) => { const v = ts.filter((t) => t.complete_windows > w).map((t) => t.windows[w].vol);
    return [`w${w}`, { n: v.length, p10: q(v, 0.1), p25: q(v, 0.25), p50: q(v, 0.5), p75: q(v, 0.75), p90: q(v, 0.9) }]; }));
  const hist = (ws: any[]) => ({ n: ws.length, ...Object.fromEntries(BUCKETS.map((b) => [b, pct(ws.filter((w) => bucket(w.activeHours) === b).length, ws.length)])) });
  r.b_active_hours_pct = { all_windows: hist(W), ...Object.fromEntries([0, 1, 3, 6, 7].map((w) => [`w${w}`, hist(ts.filter((t) => t.complete_windows > w).map((t) => t.windows[w]))])) };
  const dz = (ws: any[]) => ({ n: ws.length, zero_pct: pct(ws.filter((w) => w.vol === 0).length, ws.length),
    dust_pct: pct(ws.filter((w) => w.vol > 0 && w.vol < 1).length, ws.length) });
  r.c_dust_zero = { all_windows: dz(W), ...Object.fromEntries([0, 1, 3, 6, 7].map((w) => [`w${w}`, dz(ts.filter((t) => t.complete_windows > w).map((t) => t.windows[w]))])) };
  r.d_die_revive = [];
  for (const X of [10, 100, 1000]) for (const H of [1, 2, 3, 6]) for (const D of [1, 2, 3]) {
    let atRisk = 0, died = 0, diedWithFollowup = 0, revived = 0, deadFromStart = 0;
    for (const t of ts) {
      if (t.complete_windows < D) continue;
      atRisk++;
      const act = t.windows.map((w: any) => w.vol >= X && w.activeHours >= H);
      let run = 0, end = -1;
      for (let i = 0; i < act.length; i++) { run = act[i] ? 0 : run + 1; if (run === D) { end = i; break; } }
      if (end < 0) continue;
      died++; if (end === D - 1) deadFromStart++;
      if (end < act.length - 1) { diedWithFollowup++; if (act.slice(end + 1).some(Boolean)) revived++; }
    }
    r.d_die_revive.push({ X, H, D, at_risk: atRisk, died, died_pct: pct(died, atRisk), dead_from_start: deadFromStart,
      died_with_followup: diedWithFollowup, revived, revived_pct_of_followup: pct(revived, diedWithFollowup) });
  }
  const pos = W.filter((w) => w.vol > 0);
  r.e_flat_price = { windows_with_volume: pos.length, flat: pos.filter((w) => w.flat).length, flat_pct: pct(pos.filter((w) => w.flat).length, pos.length),
    flat_with_vol_ge_10: pos.filter((w) => w.flat && w.vol >= 10).length };
  out.per_group[g] = r;
}
fs.writeFileSync("data/raw/pilot/analysis.json", JSON.stringify({ ...out, tokens }, null, 2));
console.log(`saved data/raw/pilot/analysis.json; issues=${issues.length}`);
for (const g of groups) { const r = out.per_group[g];
  console.log(`\n== ${g} tokens=${r.tokens} grad=${r.graduated} windows=${r.windows} byComplete=${JSON.stringify(r.tokens_by_complete_windows)}`);
  console.log("a", JSON.stringify(r.a_volume_quantiles)); console.log("b", JSON.stringify(r.b_active_hours_pct));
  console.log("c", JSON.stringify(r.c_dust_zero)); console.log("e", JSON.stringify(r.e_flat_price)); }
