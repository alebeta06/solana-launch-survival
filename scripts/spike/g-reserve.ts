// Spike (g): reserve_in_usd distribution in megafilter output already saved. No API calls.
// Usage: tsx scripts/spike/g-reserve.ts <frame.json>
import fs from "node:fs";

type Pool = { id: string; attributes: { pool_created_at: string; reserve_in_usd: string | null } };
const frame = JSON.parse(fs.readFileSync(process.argv[2]!, "utf8"));
const from = (rawFiles: string[]) => {
  const m = new Map<string, Pool>();
  for (const f of rawFiles) for (const p of JSON.parse(fs.readFileSync(f, "utf8")).data as Pool[]) m.set(p.id, p);
  return [...m.values()];
};
function describe(label: string, ps: Pool[]) {
  const nul = ps.filter((p) => p.attributes.reserve_in_usd === null).length;
  const v = ps.map((p) => Number(p.attributes.reserve_in_usd ?? NaN)).filter(Number.isFinite).sort((a, b) => a - b);
  const q = (x: number) => v[Math.min(v.length - 1, Math.floor(x * (v.length - 1)))]!.toFixed(2);
  const lt = (x: number) => v.filter((r) => r < x).length;
  console.log(`${label}: n=${ps.length} null=${nul} ==0:${v.filter((r) => r === 0).length} <1:${lt(1)} <10:${lt(10)} <100:${lt(100)} ` +
    `min=${q(0)} p10=${q(0.1)} p25=${q(0.25)} p50=${q(0.5)} p75=${q(0.75)} p90=${q(0.9)} max=${q(1)}`);
  const zeros = ps.filter((p) => Number(p.attributes.reserve_in_usd) < 1).slice(0, 3)
    .map((p) => `${p.id} res=${p.attributes.reserve_in_usd} created=${p.attributes.pool_created_at}`);
  if (zeros.length) console.log("   examples <$1:", zeros.join(" | "));
}

// (1) pump-fun pools created in the g window, megafilter default.
const def = frame.megafilter_default.pages.map((p: { rawFile: string }) => p.rawFile).filter(Boolean);
const t0 = Date.parse(frame.window.start), t1 = Date.parse(frame.window.end);
const all = from(def);
describe(`pump-fun megafilter default, created in window ${frame.window.start}..${frame.window.end}`,
  all.filter((p) => { const t = Date.parse(p.attributes.pool_created_at); return t >= t0 && t < t1; }));
// (2) the sparse tail: pump-fun pools older than ~7 days (pages saved by question b).
const rows = fs.readFileSync("data/raw/spike/b/results.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
const tailFiles = rows.filter((r) => r.dex === "pump-fun" && r.status === "ok" && r.page > 13186 && !r.pathQuery.includes("hour")).map((r) => r.rawFile);
describe("pump-fun megafilter sparse tail (pages > 13186)", from(tailFiles));
// (3) pump-fun created 8-9 days ago (pool_created_hour 192..216 pages).
const d8 = rows.filter((r) => r.status === "ok" && r.pathQuery.includes("pool_created_hour_min=192")).map((r) => r.rawFile);
describe("pump-fun megafilter created 192-216 h ago", from(d8));
