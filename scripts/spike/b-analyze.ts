// Spike (b): offline analysis of the raw megafilter pages already saved. No API calls.
import fs from "node:fs";

type Row = { ts: string; dex: string; page: number; pathQuery: string; rawFile: string | null; status: string; n: number };
type Pool = { id: string; attributes: { pool_created_at: string; reserve_in_usd: string | null } };

const rows: Row[] = fs.readFileSync("data/raw/spike/b/results.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
const pools = (r: Row): Pool[] => (r.rawFile ? (JSON.parse(fs.readFileSync(r.rawFile, "utf8")).data as Pool[]) : []);
const t = (p: Pool) => Date.parse(p.attributes.pool_created_at);

// 1) Rate from page 1: (n-1) pools over the span between oldest and newest creation.
console.log("== rate from page 1 (each read)");
for (const r of rows.filter((x) => x.page === 1 && x.status === "ok")) {
  const ps = pools(r).map(t).sort((a, b) => a - b);
  const spanH = (ps.at(-1)! - ps[0]!) / 3_600_000;
  console.log(`${r.dex.padEnd(18)} read ${r.ts}  n=${ps.length} span=${(spanH * 60).toFixed(1)} min  rate≈${((ps.length - 1) / spanH).toFixed(0)}/h  ${r.rawFile}`);
}

// 2) Rate from two reads of page 1: pools in read 2 created after read 1's newest, over elapsed time.
console.log("== rate from two reads of page 1");
const byDex = new Map<string, Row[]>();
for (const r of rows.filter((x) => x.page === 1 && x.status === "ok")) byDex.set(r.dex, [...(byDex.get(r.dex) ?? []), r]);
for (const [dex, rs] of byDex) {
  if (rs.length < 2) continue;
  const [a, b] = [rs[0]!, rs.at(-1)!];
  const newestA = Math.max(...pools(a).map(t));
  const newer = pools(b).filter((p) => t(p) > newestA).length;
  const elapsedMin = (Date.parse(b.ts) - Date.parse(a.ts)) / 60_000;
  console.log(`${dex.padEnd(18)} ${newer}${newer === pools(b).length ? "+ (page full: lower bound)" : ""} new pools in ${elapsedMin.toFixed(1)} min`);
}

// 3) Stability: last 20 consecutive pump-fun pages (one sequential run).
console.log("== stability pump-fun pages 1..20");
const pf = rows.filter((x) => x.dex === "pump-fun");
const lastP1 = pf.map((x, i) => [x, i] as const).filter(([x]) => x.page === 1).at(-1)![1];
const run = pf.slice(lastP1, lastP1 + 20);
if (run.map((x) => x.page).join(",") !== Array.from({ length: 20 }, (_, i) => i + 1).join(",")) throw new Error("run not found");
const seen = new Map<string, number>();
let dups = 0;
const order: Pool[] = [];
let outOfOrder = 0;
for (const r of run) {
  const ps = pools(r);
  for (let i = 1; i < ps.length; i++) if (t(ps[i]!) > t(ps[i - 1]!)) outOfOrder++;
  for (const p of ps) {
    if (seen.has(p.id)) { dups++; console.log(`  dup ${p.id} pages ${seen.get(p.id)} & ${r.page}`); }
    else seen.set(p.id, r.page);
    order.push(p);
  }
}
let boundaryInversions = 0;
for (let k = 1; k < run.length; k++) {
  const prev = pools(run[k - 1]!), cur = pools(run[k]!);
  if (Math.max(...cur.map(t)) > Math.min(...prev.map(t))) boundaryInversions++;
}
console.log(`pages=${run.length} pools=${order.length} unique=${seen.size} duplicates=${dups} in-page order violations=${outOfOrder} page-boundary overlaps=${boundaryInversions}`);
console.log(`run: ${run[0]!.ts} .. ${run.at(-1)!.ts}  first ${run[0]!.rawFile}`);

// Gap check: every pool of an EARLIER page-1 read whose creation time lies inside the
// run's covered interval must appear somewhere in the run.
const lo = Math.min(...order.map(t)), hi = Math.max(...order.map(t));
for (const r of pf.filter((x) => x.page === 1).slice(0, -1)) {
  if (Date.parse(r.ts) >= Date.parse(run[0]!.ts)) continue;
  const inside = pools(r).filter((p) => t(p) >= lo && t(p) <= hi);
  const missing = inside.filter((p) => !seen.has(p.id));
  console.log(`earlier read ${r.ts}: ${inside.length} pools inside run interval, missing from run: ${missing.length} ${missing.map((p) => p.id + "@" + p.attributes.pool_created_at).join(" ")}  ${r.rawFile}`);
}
