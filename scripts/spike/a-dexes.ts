// Spike (a): full list of Solana DEX ids, paginated until an empty or repeated page.
import fs from "node:fs";
import path from "node:path";
import { createClient, BudgetExceededError, HttpError } from "../lib/cg.js";

type Dex = { id: string; attributes: { name: string } };

const client = createClient();
const pages: { page: number; pathQuery: string; rawFile: string; ids: string[] }[] = [];
let stop = "";
try {
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    const ev = await client.getWithEvidence<{ data: Dex[] }>(
      "/onchain/networks/solana/dexes", { page }, "a");
    const ids = ev.data.data.map((d) => d.id);
    pages.push({ page, pathQuery: ev.pathQuery, rawFile: ev.rawFile, ids });
    if (ids.length === 0) { stop = `page ${page} empty`; break; }
    if (ids.every((id) => seen.has(id))) { stop = `page ${page} repeats earlier ids`; break; }
    ids.forEach((id) => seen.add(id));
  }
} catch (e) {
  // The API answers 400 "expected :page in 1..N" past the last page.
  if (e instanceof HttpError && e.status === 400 && /expected :page in/.test(e.body)) {
    stop = `HTTP 400 past last page: ${e.body}`;
  } else if (e instanceof BudgetExceededError) {
    stop = `budget: ${e.message}`;
  } else throw e;
} finally {
  client.close();
}

const all = new Map<string, string>();
for (const p of pages) {
  const raw = JSON.parse(fs.readFileSync(p.rawFile, "utf8")) as { data: Dex[] };
  for (const d of raw.data) all.set(d.id, d.attributes.name);
}
const out = {
  generated_at: new Date().toISOString(),
  stop,
  pages: pages.map(({ page, pathQuery, rawFile, ids }) => ({ page, pathQuery, rawFile, n: ids.length })),
  total_dexes: all.size,
  dexes: [...all].map(([id, name]) => ({ id, name })),
};
const file = path.join("data/raw/spike/a", "results.json");
fs.writeFileSync(file, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ stop, pages: out.pages, total_dexes: out.total_dexes }, null, 2));
console.log("all ids:", out.dexes.map((d) => `${d.id} (${d.name})`).join(" | "));
console.log("results:", file, "| usage:", JSON.stringify(client.usage()));
