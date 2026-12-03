// Spike d/e/f/h analysis (no network). Reads the latest index-<phase>-*.json of each question and the raw files.
// Usage: tsx scripts/spike/dfh-analyze.ts d|e|e-cases|e-tp|f|h
import fs from "node:fs";

const phase = process.argv[2] ?? "";
const latest = (q: string, p: string) => {
  const fs_ = fs.readdirSync(`data/raw/spike/${q}`).filter((f) => f.startsWith(`index-${p}-`)).sort();
  if (!fs_.length) throw new Error(`no index for ${p}`);
  return { file: `data/raw/spike/${q}/${fs_.at(-1)}`, ...JSON.parse(fs.readFileSync(`data/raw/spike/${q}/${fs_.at(-1)}`, "utf8")) };
};
const raw = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const S = JSON.parse(fs.readFileSync("data/raw/spike/samples-2026-12-03.json", "utf8"));
const tokens = new Map<string, any>();
for (const dex of Object.keys(S.per_dex)) for (const t of S.per_dex[dex].e) tokens.set(t.base_token_mint, t);
const byPool = new Map<string, any>([...tokens.values()].map((t) => [t.pool_address, t]));
const hours = (a: string, b: string) => +((Date.parse(a) - Date.parse(b)) / 3.6e6).toFixed(2);
const pct = (k: number, n: number) => (n ? +((100 * k) / n).toFixed(1) : null);
const counter = (xs: any[]) => xs.reduce((m, x) => ((m[String(x)] = (m[String(x)] ?? 0) + 1), m), {} as Record<string, number>);
const save = (q: string, name: string, obj: any) => {
  const out = `data/raw/spike/${q}/${name}.json`;
  fs.writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), ...obj }, null, 2));
  console.log(`saved ${out}`);
};

if (phase === "d") {
  const ix = latest("d", "d");
  const chart: any[] = [], top: any[] = [];
  for (const r of ix.requests) {
    const t = tokens.get(r.key);
    if (r.status !== 200) { (r.endpoint.includes("holders_chart") ? chart : top).push({ mint: r.key, dex: r.dex, status: r.status }); continue; }
    const j = raw(r.rawFile);
    if (r.endpoint.includes("holders_chart")) {
      const l: [string, number][] = j.data?.attributes?.token_holders_list ?? [];
      const age7 = Date.parse(t.pool_created_at) < Date.parse(ix.generated_at) - 7 * 864e5;
      chart.push({ mint: r.key, dex: r.dex, pool_created_at: t.pool_created_at, points: l.length,
        first_ts: l[0]?.[0] ?? null, first_minus_created_h: l[0] ? hours(l[0][0], t.pool_created_at) : null,
        first_count: l[0]?.[1] ?? null, last_ts: l.at(-1)?.[0] ?? null, last_count: l.at(-1)?.[1] ?? null,
        max_count: l.length ? Math.max(...l.map((x) => x[1])) : null, older_than_7d_window: age7, rawFile: r.rawFile });
    } else {
      const a = j.data?.attributes ?? {};
      const h: any[] = a.holders ?? [];
      const nonPool = h.filter((x) => !/pool|curve|authority|vault/i.test(x.label ?? ""));
      top.push({ mint: r.key, dex: r.dex, pool_created_at: t.pool_created_at, last_updated_at: a.last_updated_at ?? null,
        n_holders_returned: h.length, labels: counter(h.map((x) => x.label ?? null)),
        top1_pct: h[0]?.percentage ?? null, top10_pct_sum: +h.slice(0, 10).reduce((s, x) => s + Number(x.percentage ?? 0), 0).toFixed(2),
        top10_non_labeled_pool_pct_sum: +nonPool.slice(0, 10).reduce((s, x) => s + Number(x.percentage ?? 0), 0).toFixed(2),
        rawFile: r.rawFile });
    }
  }
  const per: Record<string, any> = {};
  for (const dex of Object.keys(S.per_dex).sort()) {
    const c = chart.filter((x) => x.dex === dex && x.points !== undefined);
    const inWin = c.filter((x) => !x.older_than_7d_window && x.points > 0);
    const d = inWin.map((x) => x.first_minus_created_h).sort((a, b) => a - b);
    per[dex] = { chart_n: c.length, chart_empty: c.filter((x) => x.points === 0).length,
      points_median: c.map((x) => x.points).sort((a, b) => a - b)[Math.floor(c.length / 2)],
      within_7d_window_n: inWin.length, first_minus_created_h_min: d[0] ?? null,
      first_minus_created_h_median: d.length ? d[Math.floor(d.length / 2)] : null, first_minus_created_h_max: d.at(-1) ?? null,
      first_count_values: counter(inWin.map((x) => x.first_count)),
      top_n: top.filter((x) => x.dex === dex).length, top_empty: top.filter((x) => x.dex === dex && !x.n_holders_returned).length };
  }
  save("d", "summary", { index: ix.file, per_dex: per, chart, top });
  console.log(JSON.stringify(per, null, 1));
  for (const x of top) console.log(x.dex, x.mint.slice(0, 8), x.last_updated_at, x.n_holders_returned, JSON.stringify(x.labels), x.top1_pct, x.top10_pct_sum, x.top10_non_labeled_pool_pct_sum);
} else throw new Error("usage: dfh-analyze.ts d|e|e-cases|e-tp|f|h");
