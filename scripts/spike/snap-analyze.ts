// Offline checks of the cohort snapshot (no API calls).
// Usage: tsx scripts/spike/snap-analyze.ts data/raw/snapshots/cohorts-2026-12-02.jsonl
import fs from "node:fs";

type Row = { pool_id: string; pool_address: string; base_token_mint: string; dex: string; pool_created_at: string;
  reserve_in_usd_at_capture: string | null; launchpad_details: unknown; page: number; raw_file: string; captured_at: string };
const rows: Row[] = fs.readFileSync(process.argv[2]!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

// 1) Integrity.
const ids = new Set(rows.map((r) => r.pool_id));
const missing = rows.filter((r) => !r.pool_address || !r.base_token_mint || !r.dex || !r.pool_created_at || !r.raw_file).length;
const rawMissing = [...new Set(rows.map((r) => r.raw_file))].filter((f) => !fs.existsSync(f)).length;
console.log(`rows=${rows.length} unique_pool_id=${ids.size} rows_missing_fields=${missing} raw_files_missing=${rawMissing} ` +
  `launchpad_details_non_null=${rows.filter((r) => r.launchpad_details !== null).length} ` +
  `reserve_null=${rows.filter((r) => r.reserve_in_usd_at_capture === null).length}`);
const byDex = new Map<string, Row[]>();
for (const r of rows) byDex.set(r.dex, [...(byDex.get(r.dex) ?? []), r]);
for (const [d, rs] of byDex) console.log(`  ${d}: ${rs.length}`);

// 2) pump-fun sample: pools per UTC day, and page density (span of each sampled page) vs page creation time.
const pf = byDex.get("pump-fun") ?? [];
const perDay = new Map<string, number>();
for (const r of pf) perDay.set(r.pool_created_at.slice(0, 10), (perDay.get(r.pool_created_at.slice(0, 10)) ?? 0) + 1);
console.log("pump-fun sample pools per UTC day:", JSON.stringify(Object.fromEntries([...perDay].sort())));
const pages = new Map<number, string>();
for (const r of pf) pages.set(r.page, r.raw_file);
const prof = [...pages].map(([page, f]) => {
  const ts = (JSON.parse(fs.readFileSync(f, "utf8")).data as { attributes: { pool_created_at: string } }[]).map((p) => Date.parse(p.attributes.pool_created_at));
  return { page, oldest: Math.min(...ts), spanMin: (Math.max(...ts) - Math.min(...ts)) / 60_000 };
}).sort((a, b) => a.page - b.page);
// Median page span by 6-hour bucket of page age (creation time of oldest pool on the page).
const buckets = new Map<string, number[]>();
for (const p of prof) {
  const d = new Date(p.oldest); d.setUTCHours(Math.floor(d.getUTCHours() / 6) * 6, 0, 0, 0);
  const k = d.toISOString().slice(0, 13);
  buckets.set(k, [...(buckets.get(k) ?? []), p.spanMin]);
}
console.log("pump-fun median span (min) of sampled pages by 6h bucket of creation time [bucket: pages, median]:");
for (const [k, v] of [...buckets].sort()) {
  const s = [...v].sort((a, b) => a - b);
  console.log(`  ${k}h: ${String(v.length).padStart(3)}  ${s[Math.floor(s.length / 2)]!.toFixed(2)}`);
}
console.log("deepest 12 sampled pages:", prof.slice(-12).map((p) => `${p.page}@${new Date(p.oldest).toISOString().slice(5, 16)} ${p.spanMin.toFixed(1)}m`).join(" | "));
