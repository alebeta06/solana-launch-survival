// H-TM sample selection (no network): which ~100 tokens the tokens/multi vs tokens/{mint}/pools comparison will use.
// It FORCES the cases that can break H-TM (docs/pipeline-plan.md § H-TM):
//   A. tokens whose saved tokens/{mint}/pools answer (spike c, e) lists a pool, with the token as BASE, that is neither
//      the launchpad curve nor the graduation destination (extra pools);
//   B. every other token with a saved tokens/{mint}/pools answer (known pool sets, incl. answers without the curve);
//   C. graduated tokens from the spike e pools/multi sample (12-02 snapshot): all of the small launchpads,
//      20 of meteora-dbc and 20 of bags-fm (the launchpads where graduation is near-instant);
//   D. 5 non-graduated tokens per launchpad from the same sample.
// Output: data/raw/pipeline/run/htm/htm-sample.json (one entry per token, with its group and the reason).
//   node --import tsx scripts/pipeline/htm-sample.ts [--seed S]
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/budget.js";
import { writeJsonAtomic } from "./lib/checkpoint.js";
import { rng } from "./lib/population.js";

const LAUNCHPADS = ["pump-fun", "meteora-dbc", "raydium-launchlab", "letsbonk-fun", "stonkfun", "bags-fm"];
const SPIKE = path.join(REPO_ROOT, "data/raw/spike");
const seedArg = process.argv.indexOf("--seed");
const SEED = seedArg > 0 ? Number(process.argv[seedArg + 1]) : 20261206;
const strip = (id: string) => id.replace(/^solana_/, "");

interface PoolJson { attributes: Record<string, unknown> & { address: string }; relationships: Record<string, { data: { id: string } }> }
const readData = (f: string): PoolJson[] => {
  const d = (JSON.parse(fs.readFileSync(f, "utf8")) as { data: PoolJson[] | PoolJson }).data;
  return Array.isArray(d) ? d : [d];
};
const files = (sub: string, re: RegExp) => fs.readdirSync(path.join(SPIKE, sub)).filter((f) => re.test(f)).sort().map((f) => path.join(SPIKE, sub, f));

// Pool metadata known from pools/multi answers on disk: curve → destination, launchpad, graduation.
const poolInfo = new Map<string, { dex: string; base: string; completed: boolean; destination: string | null }>();
for (const sub of ["c", "e"])
  for (const f of files(sub, /pools_multi_|_onchain_networks_solana_pools_[A-Za-z0-9]+\.json$/))
    for (const p of readData(f)) {
      const lp = p.attributes.launchpad_details as { completed?: boolean; migrated_destination_pool_address?: string | null } | null;
      poolInfo.set(p.attributes.address, {
        dex: strip(p.relationships.dex!.data.id),
        base: strip(p.relationships.base_token!.data.id),
        completed: lp?.completed === true,
        destination: lp?.migrated_destination_pool_address ?? null,
      });
    }
// Destinations by token (from the curves' launchpad_details), plus the spike c recording (destinations listed there).
const destOf = new Map<string, string>();
for (const info of poolInfo.values()) if (info.destination && LAUNCHPADS.includes(info.dex)) destOf.set(info.base, info.destination);

interface Entry { mint: string; launchpad: string | null; group: "A" | "B" | "C" | "D"; reason: string; graduated: boolean | null; curve: string | null; destination: string | null; source: string; extra_pools?: { address: string; dex: string }[] }
const sample = new Map<string, Entry>();
const add = (e: Entry) => { if (!sample.has(e.mint)) sample.set(e.mint, e); };

// A + B: saved tokens/{mint}/pools answers
for (const f of files("c", /tokens_.*_pools\.json$/).concat(files("e", /tokens_.*_pools\.json$/))) {
  const mint = /tokens_([A-Za-z0-9]+)_pools/.exec(f)![1]!;
  const base = readData(f).filter((p) => strip(p.relationships.base_token!.data.id) === mint);
  const curve = base.find((p) => LAUNCHPADS.includes(strip(p.relationships.dex!.data.id)));
  const dest = destOf.get(mint);
  const extras = base.filter((p) => p !== curve && p.attributes.address !== dest).map((p) => ({ address: p.attributes.address, dex: strip(p.relationships.dex!.data.id) }));
  const launchpad = curve ? strip(curve.relationships.dex!.data.id) : [...poolInfo.values()].find((i) => i.base === mint && LAUNCHPADS.includes(i.dex))?.dex ?? null;
  const src = path.relative(REPO_ROOT, f);
  const curveAddr = curve?.attributes.address ?? [...poolInfo.entries()].find(([, i]) => i.base === mint && LAUNCHPADS.includes(i.dex))?.[0] ?? null;
  if (!dest) throw new Error(`no known destination for ${mint} (needed to tell extra pools apart)`);
  if (extras.length) add({ mint, launchpad, group: "A", reason: `extra base pool(s) besides curve and destination${curve ? "" : "; answer lacks the curve"}`, graduated: true, curve: curveAddr, destination: dest, source: src, extra_pools: extras });
  else add({ mint, launchpad, group: "B", reason: `saved answer: curve + destination only${curve ? "" : "; answer lacks the curve"}`, graduated: true, curve: curveAddr, destination: dest, source: src });
}

// C + D: the spike e pools/multi sample (200 per launchpad from the 12-02 snapshot)
const pilot = new Set((JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/raw/pilot/pilot-tokens.json"), "utf8")) as { tokens: { base_token_mint: string }[] }).tokens.map((t) => t.base_token_mint));
const eCurves = [...poolInfo.entries()].filter(([, i]) => LAUNCHPADS.includes(i.dex) && !pilot.has(i.base)).sort(([a], [b]) => (a < b ? -1 : 1));
const pick = <T,>(xs: T[], n: number, salt: number) => {
  const g = [...xs], rand = rng(SEED ^ salt);
  for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [g[i], g[j]] = [g[j]!, g[i]!]; }
  return g.slice(0, n);
};
LAUNCHPADS.forEach((lp, k) => {
  const grad = eCurves.filter(([, i]) => i.dex === lp && i.completed && !sample.has(i.base));
  const nGrad = lp === "meteora-dbc" || lp === "bags-fm" ? 20 : grad.length;
  for (const [addr, i] of pick(grad, nGrad, 1000 + k))
    add({ mint: i.base, launchpad: lp, group: "C", reason: "graduated (spike e pools/multi)", graduated: true, curve: addr, destination: i.destination, source: `spike e pools/multi, curve ${addr}` });
  const notGrad = eCurves.filter(([, i]) => i.dex === lp && !i.completed && !sample.has(i.base));
  for (const [addr, i] of pick(notGrad, 5, 2000 + k))
    add({ mint: i.base, launchpad: lp, group: "D", reason: "not graduated (spike e pools/multi)", graduated: false, curve: addr, destination: null, source: `spike e pools/multi, curve ${addr}` });
});

const entries = [...sample.values()];
const count = (pred: (e: Entry) => boolean) => entries.filter(pred).length;
const byGroup = Object.fromEntries(["A", "B", "C", "D"].map((g) => [g, count((e) => e.group === g)]));
const byLaunchpad = Object.fromEntries(LAUNCHPADS.map((lp) => [lp, count((e) => e.launchpad === lp)]));
const out = path.join(REPO_ROOT, "data/raw/pipeline/run/htm/htm-sample.json");
writeJsonAtomic(out, {
  generated_at: new Date().toISOString(),
  generator: "scripts/pipeline/htm-sample.ts",
  params: { seed: SEED, graduated_meteora_dbc: 20, graduated_bags_fm: 20, graduated_other: "all in spike e", not_graduated_per_launchpad: 5 },
  n: entries.length,
  by_group: byGroup,
  by_launchpad: byLaunchpad,
  assured_extra_pool_cases: byGroup.A,
  assured_with_volume_outside_curve_and_destination: 0,
  note: "volume outside curve+destination is unknown on disk (saved extra pools have volume_usd.h24 = 0 and no OHLCV); the test measures it",
  tokens: entries,
});
console.log(`H-TM sample: ${entries.length} tokens → ${path.relative(REPO_ROOT, out)}`);
console.log("by group:", byGroup);
console.log("by launchpad:", byLaunchpad);
for (const e of entries.filter((x) => x.group === "A")) console.log(`  A ${e.mint} ${e.launchpad ?? "?"}: ${e.extra_pools!.map((p) => p.dex).join(", ")}${/lacks/.test(e.reason) ? " (answer lacks the curve)" : ""}`);
