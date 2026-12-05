// Spike h, OHLCV stability (no network): compare two reads of OH(addr, hour, limit=1000) for the 40 pools of
// data/raw/spike/h/ohlcv-stability-pools.json, per pool and per candle.
// A read = one index-h-<ts>.json written by `dfh-fetch.ts h` (day 0 and read 1 in data/raw/spike/h; reads 2 and 3,
// scope pipeline, in data/raw/pipeline/stability). Pass each read as the index path or as a prefix of
// its timestamp (e.g. 2026-12-03 = day 0, 2026-12-04 = read 1). The first argument is the older read (A).
//
// Candle classes (t = candle open time, fetchA = time of the pool's raw file in read A, hA = floor(fetchA / 1 h)):
//   - retroactive: t in B, not in A, and t + 1 h ≤ fetchA (the hour was already complete when A was read);
//   - open hour at A: t in B, not in A, t = hA (the hour was in progress at A: new trades are normal);
//   - after A: t in B, not in A, t > hA (normal activity, only counted);
//   - changed: t in both, some of O/H/L/C/V differ (exact comparison; deltas reported);
//   - disappeared: t in A, not in B.
// Age of a candle = hours between its END (t + 1 h) and fetchA (negative/0 = open hour at A).
// deathOf on each read (margin 0, this pool's own candles only: no graduation, no other pools):
//   (1) each read with its own window (lastObservedHour = last complete hour before that read);
//   (2) read B cut to read A's window, so only data changes can move status/T.
// Usage: tsx scripts/spike/h-stability-compare.ts <readA> <readB> [pools.json]
//   e.g. tsx scripts/spike/h-stability-compare.ts 2026-12-03 2026-12-04
//   pools.json: list of pools ({ pools: [{ pool_address, dex, pool_created_at }] }); default = the 40 of
//   data/raw/spike/h/ohlcv-stability-pools.json. For the recent-indexing probe pass
//   data/raw/pipeline/stability/recent-pools.json and the index-recent-*.json paths as the reads.
// Writes <dir of pools.json>/stability-<A>-vs-<B>.json (A/B = the index timestamps).
import fs from "node:fs";
import path from "node:path";
import { deathOf } from "../../src/survival/death.js";

const DIR = "data/raw/spike/h";
const READ_DIRS = [DIR, "data/raw/pipeline/stability"];
const H = 3600;
const [argA, argB, poolsArg] = process.argv.slice(2);
if (!argA || !argB) throw new Error("usage: h-stability-compare.ts <readA> <readB> [pools.json]");
const POOLS_FILE = poolsArg ?? `${DIR}/ohlcv-stability-pools.json`;

function resolveIndex(arg: string): string {
  if (fs.existsSync(arg)) return arg;
  const m = READ_DIRS.filter((d) => fs.existsSync(d))
    .flatMap((d) => fs.readdirSync(d).filter((f) => f.startsWith(`index-h-${arg}`)).map((f) => path.join(d, f)));
  if (m.length !== 1) throw new Error(`read "${arg}": expected exactly 1 index-h-${arg}*, found ${m.length}`);
  return m[0]!;
}
const fetchedAt = (f: string) => {
  const m = path.basename(f).match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/)!;
  return Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) / 1000;
};
type Candle = [number, number, number, number, number, number];
function loadRead(arg: string) {
  const file = resolveIndex(arg);
  const ix = JSON.parse(fs.readFileSync(file, "utf8"));
  const byPool = new Map<string, { rawFile: string; fetch: number; candles: Map<number, Candle> }>();
  for (const r of ix.requests) {
    if (r.status !== 200) throw new Error(`${file}: ${r.key} has status ${r.status}`);
    const list: Candle[] = JSON.parse(fs.readFileSync(r.rawFile, "utf8")).data.attributes.ohlcv_list;
    const candles = new Map<number, Candle>();
    for (const c of list) {
      if (candles.has(c[0])) throw new Error(`${r.rawFile}: duplicate candle ${c[0]}`);
      candles.set(c[0], c);
    }
    byPool.set(r.key, { rawFile: r.rawFile, fetch: fetchedAt(r.rawFile), candles });
  }
  return { file, label: path.basename(file).replace(/^index-(h|recent)-|\.json$/g, ""), byPool };
}

const A = loadRead(argA), B = loadRead(argB);
const pools = JSON.parse(fs.readFileSync(POOLS_FILE, "utf8")).pools;
const iso = (t: number) => new Date(t * 1000).toISOString();
const FIELDS = ["open", "high", "low", "close", "volume"] as const;

function series(candles: Map<number, Candle>, h0: number, lastObservedHour: number) {
  const v = new Array<number>(lastObservedHour + 1).fill(0);
  for (const [t, c] of candles) { const i = (t - h0) / H; if (i >= 0 && i <= lastObservedHour) v[i]! += c[5]; }
  return v;
}

const rows = pools.map((p: any) => {
  const a = A.byPool.get(p.pool_address), b = B.byPool.get(p.pool_address);
  if (!a || !b) throw new Error(`pool ${p.pool_address} missing in a read`);
  const hA = Math.floor(a.fetch / H) * H;
  const age = (t: number) => +((a.fetch - (t + H)) / H).toFixed(2);
  const retro: any[] = [], openAtA: any[] = [], after: any[] = [], changed: any[] = [], gone: any[] = [];
  for (const [t, cb] of b.candles) {
    const ca = a.candles.get(t);
    if (!ca) {
      const x = { t: iso(t), volume: cb[5], age_h_at_A: age(t) };
      if (t + H <= a.fetch) retro.push(x); else if (t === hA) openAtA.push(x); else after.push(x);
      continue;
    }
    const diff = FIELDS.filter((_, k) => ca[k + 1] !== cb[k + 1]);
    if (diff.length) changed.push({ t: iso(t), fields: diff, open_hour_at_A: t === hA, age_h_at_A: age(t),
      volume_A: ca[5], volume_B: cb[5], volume_delta: cb[5] - ca[5],
      volume_delta_pct: ca[5] ? +((100 * (cb[5] - ca[5])) / ca[5]).toFixed(4) : null,
      close_delta_pct: ca[4] ? +((100 * (cb[4] - ca[4])) / ca[4]).toFixed(6) : null });
  }
  for (const [t, ca] of a.candles) if (!b.candles.has(t)) gone.push({ t: iso(t), volume: ca[5], age_h_at_A: age(t) });

  const h0 = Math.floor(Date.parse(p.pool_created_at) / 1000 / H) * H;
  const lohA = (Math.floor(a.fetch / H) * H - H - h0) / H, lohB = (Math.floor(b.fetch / H) * H - H - h0) / H;
  // No complete hour observed yet (pool created in the hour of the read): deathOf is undefined there.
  const NONE = { status: "no_complete_hour", T: null } as const;
  const death = (c: Map<number, Candle>, loh: number) => (loh < 0 ? NONE : deathOf(series(c, h0, loh), loh));
  const dA = death(a.candles, lohA), dB = death(b.candles, lohB), dBcut = death(b.candles, lohA);
  return { pool_address: p.pool_address, dex: p.dex, pool_created_at: p.pool_created_at,
    candles_A: a.candles.size, candles_B: b.candles.size, fetch_A: iso(a.fetch), fetch_B: iso(b.fetch),
    retroactive: retro, open_hour_at_A_new: openAtA, after_A: after, changed, disappeared: gone,
    death: { A: { lastObservedHour: lohA, ...dA }, B: { lastObservedHour: lohB, ...dB }, B_cut_to_A: dBcut,
      changed_own_windows: dA.status !== dB.status || dA.T !== dB.T,
      changed_same_window: dA.status !== dBcut.status || dA.T !== dBcut.T },
    rawFile_A: a.rawFile, rawFile_B: b.rawFile };
});

const sumBy = (xs: any[]) => {
  const flat = (k: string) => xs.flatMap((r) => r[k]);
  const ages = (ys: any[]) => ys.map((y) => y.age_h_at_A).sort((p: number, q: number) => p - q);
  const retro = flat("retroactive"), ch = flat("changed"), chClosed = ch.filter((c: any) => !c.open_hour_at_A);
  return { pools: xs.length,
    retroactive: { candles: retro.length, pools: xs.filter((r) => r.retroactive.length).map((r) => r.pool_address),
      volume_sum: retro.reduce((s: number, c: any) => s + c.volume, 0), age_h_at_A: ages(retro) },
    changed: { candles: ch.length, in_open_hour_at_A: ch.length - chClosed.length, in_closed_hours: chClosed.length,
      pools: xs.filter((r) => r.changed.length).map((r) => r.pool_address),
      closed_hours_age_h_at_A: ages(chClosed),
      closed_hours_abs_volume_delta_sum: chClosed.reduce((s: number, c: any) => s + Math.abs(c.volume_delta), 0),
      closed_hours_max_abs_volume_delta_pct: chClosed.reduce((m: number, c: any) => Math.max(m, Math.abs(c.volume_delta_pct ?? 0)), 0) },
    disappeared: { candles: flat("disappeared").length, pools: xs.filter((r) => r.disappeared.length).map((r) => r.pool_address) },
    new_in_open_hour_at_A: flat("open_hour_at_A_new").length,
    new_after_A: { candles: flat("after_A").length, pools: xs.filter((r) => r.after_A.length).length },
    death_changed_own_windows: xs.filter((r) => r.death.changed_own_windows).length,
    death_changed_same_window: xs.filter((r) => r.death.changed_same_window).length,
    death_status_A: count(xs.map((r) => r.death.A.status)), death_status_B: count(xs.map((r) => r.death.B.status)) };
};
const count = (xs: string[]) => xs.reduce((m: any, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

const out = { generated_at: new Date().toISOString(), read_A: A.file, read_B: B.file, pools_file: POOLS_FILE, margin_h: 0,
  groups: { "pump-fun": sumBy(rows.filter((r: any) => r.dex === "pump-fun")),
    rest: sumBy(rows.filter((r: any) => r.dex !== "pump-fun")), ALL: sumBy(rows) }, rows };
const outFile = `${path.dirname(POOLS_FILE)}/stability-${A.label}-vs-${B.label}.json`;
fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
console.log(`saved ${outFile}`);
for (const [g, s] of Object.entries(out.groups)) console.log(g, JSON.stringify(s));
for (const r of rows) if (r.retroactive.length || r.changed.length || r.disappeared.length || r.death.changed_own_windows)
  console.log(r.dex, r.pool_address, JSON.stringify({ retro: r.retroactive, changed: r.changed, gone: r.disappeared,
    death: { A: r.death.A, B: r.death.B, Bcut: r.death.B_cut_to_A } }));
