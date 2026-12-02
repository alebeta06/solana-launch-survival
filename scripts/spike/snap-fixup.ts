// Offline fix-ups of the cohort snapshot (no API calls):
//  1) recover the pools of stonkfun pages discarded as "not dense" from the raw files already saved;
//  2) add the analysis rule "only pools < 7 days old at captured_at" with n per launchpad;
//  3) pools per UTC day, pump-fun (sample) vs meteora-dbc (full enumeration).
// Usage: tsx scripts/spike/snap-fixup.ts
import fs from "node:fs";

const OUT = "data/raw/snapshots/cohorts-2026-12-02.jsonl";
const SUM = "data/raw/snapshots/cohorts-2026-12-02.summary.json";
type Row = { pool_id: string; dex: string; pool_created_at: string; captured_at: string };
type Pool = { id: string; attributes: { address: string; pool_created_at: string; reserve_in_usd: string | null; launchpad_details?: unknown };
  relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } } };

const summary = JSON.parse(fs.readFileSync(SUM, "utf8"));
const readRows = (): Row[] => fs.readFileSync(OUT, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

// 1) stonkfun recovery.
const st = summary.per_launchpad.stonkfun;
if (st.recovered_from_discarded_pages) throw new Error("stonkfun recovery already applied");
const seen = new Set(readRows().map((r) => r.pool_id));
let added = 0, dups = 0;
const lines: string[] = [];
for (const d of st.pages_discarded_not_dense as { page: number; rawFile: string }[]) {
  // Raw file names start with the save time (≈ fetch time): 2026-12-02T19-58-05-123Z_...
  const m = d.rawFile.match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_/);
  if (!m) throw new Error(`cannot parse time from ${d.rawFile}`);
  const capturedAt = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`;
  for (const p of JSON.parse(fs.readFileSync(d.rawFile, "utf8")).data as Pool[]) {
    if (seen.has(p.id)) { dups++; continue; }
    seen.add(p.id);
    const a = p.attributes;
    lines.push(JSON.stringify({
      pool_id: p.id, pool_address: a.address,
      base_token_mint: p.relationships.base_token.data.id.replace(/^solana_/, ""),
      dex: p.relationships.dex.data.id, pool_created_at: a.pool_created_at,
      reserve_in_usd_at_capture: a.reserve_in_usd, launchpad_details: a.launchpad_details ?? null,
      page: d.page, raw_file: d.rawFile, captured_at: capturedAt, recovered_from_discarded_page: true,
    }));
    added++;
    if (a.pool_created_at < st.created_min) st.created_min = a.pool_created_at;
    if (a.pool_created_at > st.created_max) st.created_max = a.pool_created_at;
  }
}
if (lines.length) fs.appendFileSync(OUT, lines.join("\n") + "\n");
st.recovered_from_discarded_pages = { pages: st.pages_discarded_not_dense.length, pools_added: added, duplicates_discarded: dups,
  note: "pages were complete but sparse (~12 pools/h); recovered offline from raw files, captured_at = raw file save time" };
st.n += added;
st.duplicates_discarded += dups;
const hours = (Date.parse(st.created_max) - Date.parse(st.created_min)) / 3_600_000;
st.pools_per_hour = Math.round((st.n / hours) * 10) / 10;
console.log(`stonkfun: +${added} pools (dups ${dups}) -> n=${st.n}`);

// 2) Analysis rule: age < 7 days at captured_at.
const rows = readRows();
const ids = new Set(rows.map((r) => r.pool_id));
if (ids.size !== rows.length) throw new Error("duplicate pool_id after recovery");
const AGE_MS = 7 * 86_400_000;
const rule: Record<string, { n_total: number; n_under_7d: number; n_excluded_7d_or_more: number }> = {};
for (const r of rows) {
  const e = (rule[r.dex] ??= { n_total: 0, n_under_7d: 0, n_excluded_7d_or_more: 0 });
  e.n_total++;
  if (Date.parse(r.captured_at) - Date.parse(r.pool_created_at) < AGE_MS) e.n_under_7d++; else e.n_excluded_7d_or_more++;
}
summary.analysis_rule = {
  rule: "only pools with age < 7 days at captured_at (captured_at - pool_created_at < 7 d)",
  why: "pools >= 7 days old are survivors that megafilter did not prune; including them biases survival upward",
  rows_are_not_deleted: true, per_launchpad: rule,
  total_under_7d: Object.values(rule).reduce((s, e) => s + e.n_under_7d, 0),
};
summary.total_unique_pools = rows.length;
fs.writeFileSync(SUM, JSON.stringify(summary, null, 2));
console.log("rule:", JSON.stringify(summary.analysis_rule.per_launchpad), "total_under_7d", summary.analysis_rule.total_under_7d, "rows", rows.length);

// 3) Pools per UTC day (under-7d rule applied), pump-fun vs meteora-dbc.
const perDay = (dex: string) => {
  const m: Record<string, number> = {};
  for (const r of rows) if (r.dex === dex && Date.parse(r.captured_at) - Date.parse(r.pool_created_at) < AGE_MS)
    m[r.pool_created_at.slice(0, 10)] = (m[r.pool_created_at.slice(0, 10)] ?? 0) + 1;
  return m;
};
const pf = perDay("pump-fun"), dbc = perDay("meteora-dbc");
for (const d of [...new Set([...Object.keys(pf), ...Object.keys(dbc)])].sort())
  console.log(`${d}  pump-fun ${String(pf[d] ?? 0).padStart(5)}  meteora-dbc ${String(dbc[d] ?? 0).padStart(5)}`);
