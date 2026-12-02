// Spike (g): sampling frame. Counts pump-fun pools created in one fixed recent window
// via megafilter (default and with relaxed/explicit checks) and via new_pools filtered
// by dex, then diffs the sets. Usage: tsx scripts/spike/g-frame.ts [startAgoMin=13] [endAgoMin=3]
import fs from "node:fs";
import path from "node:path";
import { createClient, HttpError } from "../lib/cg.js";

type Pool = {
  id: string;
  attributes: { pool_created_at: string; reserve_in_usd: string | null; name: string };
  relationships: { dex: { data: { id: string } } };
};

const DEX = "pump-fun";
const MAX_PAGES = 40;
const startAgo = Number(process.argv[2] ?? 13), endAgo = Number(process.argv[3] ?? 3);
const now = Date.now();
const winStart = now - startAgo * 60_000, winEnd = now - endAgo * 60_000;

const client = createClient();
type Variant = { name: string; endpoint: string; query: Record<string, string>; dexFilter: boolean };
const variants: Variant[] = [
  { name: "megafilter_default", endpoint: "/onchain/pools/megafilter",
    query: { networks: "solana", dexes: DEX, sort: "pool_created_at_desc" }, dexFilter: false },
  { name: "new_pools", endpoint: "/onchain/networks/solana/new_pools", query: {}, dexFilter: true },
  { name: "megafilter_no_honeypot_incl_unknown", endpoint: "/onchain/pools/megafilter",
    query: { networks: "solana", dexes: DEX, sort: "pool_created_at_desc", checks: "no_honeypot",
             include_unknown_honeypot_tokens: "true" }, dexFilter: false },
  { name: "megafilter_no_honeypot", endpoint: "/onchain/pools/megafilter",
    query: { networks: "solana", dexes: DEX, sort: "pool_created_at_desc", checks: "no_honeypot" }, dexFilter: false },
];

const out: Record<string, unknown> = {
  generated_at: new Date(now).toISOString(), dex: DEX,
  window: { start: new Date(winStart).toISOString(), end: new Date(winEnd).toISOString() },
};
const sets: Record<string, Map<string, Pool>> = {};
try {
  for (const v of variants) {
    const inWin = new Map<string, Pool>();
    const pages: { page: number; pathQuery: string; rawFile: string | null; n: number; error?: string }[] = [];
    let reached = false, dexesSeen: Record<string, number> = {};
    for (let page = 1; page <= MAX_PAGES && !reached; page++) {
      try {
        const ev = await client.getWithEvidence<{ data: Pool[] }>(v.endpoint, { ...v.query, page: String(page) }, "g");
        const ps = ev.data.data;
        pages.push({ page, pathQuery: ev.pathQuery, rawFile: ev.rawFile, n: ps.length });
        if (ps.length === 0) break;
        for (const p of ps) {
          const dex = p.relationships?.dex?.data?.id ?? "?";
          dexesSeen[dex] = (dexesSeen[dex] ?? 0) + 1;
          const t = Date.parse(p.attributes.pool_created_at);
          if (t >= winStart && t < winEnd && (!v.dexFilter || dex === DEX)) inWin.set(p.id, p);
        }
        reached = Math.min(...ps.map((p) => Date.parse(p.attributes.pool_created_at))) < winStart;
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        pages.push({ page, pathQuery: "", rawFile: null, n: 0, error: `${e.status} ${e.body}` });
        break;
      }
    }
    sets[v.name] = inWin;
    out[v.name] = { pages, reached_window_start: reached, in_window: inWin.size, dexes_seen: dexesSeen };
    console.log(`${v.name}: pages=${pages.length} reached_start=${reached} in_window=${inWin.size}` +
      (pages.at(-1)?.error ? ` error=${pages.at(-1)!.error}` : ""));
  }
} finally {
  client.close();
}

// Diffs vs megafilter_default, with examples.
const base = sets.megafilter_default!;
const diffs: Record<string, unknown> = {};
for (const [name, s] of Object.entries(sets)) {
  if (name === "megafilter_default") continue;
  const onlyOther = [...s.values()].filter((p) => !base.has(p.id));
  const onlyBase = [...base.values()].filter((p) => !s.has(p.id));
  const ex = (ps: Pool[]) => ps.slice(0, 5).map((p) => ({ id: p.id, name: p.attributes.name,
    created: p.attributes.pool_created_at, reserve_in_usd: p.attributes.reserve_in_usd }));
  diffs[name] = { only_in_this: onlyOther.length, only_in_default: onlyBase.length, examples_only_in_this: ex(onlyOther), examples_only_in_default: ex(onlyBase) };
  console.log(`diff ${name}: only here ${onlyOther.length}, only in megafilter_default ${onlyBase.length}`);
}
out.diffs = diffs;
const file = path.join("data/raw/spike/g", `frame-${new Date(now).toISOString().replace(/[:.]/g, "-")}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 2));
console.log("window", out.window, "\nresults:", file, "\nledger usage:", JSON.stringify(client.usage()));
