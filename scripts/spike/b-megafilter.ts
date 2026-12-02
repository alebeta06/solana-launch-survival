// Spike (b): megafilter depth, page size, rate and stability per launchpad dex.
// Usage (one process at a time):
//   tsx scripts/spike/b-megafilter.ts page1 <dex> [<dex>...]   page 1 of each dex
//   tsx scripts/spike/b-megafilter.ts probe <dex> <page> [<page>...]
//   tsx scripts/spike/b-megafilter.ts bisect <dex> <lastValidPage> <firstInvalidPage> ["k=v&k=v"]
//   tsx scripts/spike/b-megafilter.ts densebisect <dex> <densePage> <sparsePage> <maxSpanMin>
//   tsx scripts/spike/b-megafilter.ts stability <dex> <pages>  pages 1..N in sequence
//   tsx scripts/spike/b-megafilter.ts filterprobe <dex> "k=v&k=v" <page> [<page>...]
//   tsx scripts/spike/b-megafilter.ts filter <dex> key=value [key=value...]
// Every call is logged to data/raw/spike/b/results.jsonl with its path+query and raw file.
import fs from "node:fs";
import path from "node:path";
import { createClient, HttpError, type Question } from "../lib/cg.js";

export type Pool = {
  id: string;
  attributes: { pool_created_at: string; reserve_in_usd: string | null; name: string };
  relationships?: { dex?: { data?: { id: string } } };
};

const question = (process.env.SPIKE_QUESTION ?? "b") as Question;
const RESULTS = path.join("data/raw/spike", question, "results.jsonl");
const client = createClient();

export interface PageResult {
  dex: string;
  page: number;
  pathQuery: string;
  rawFile: string | null;
  status: "ok" | "empty" | "http_error";
  n: number;
  newest: string | null;
  oldest: string | null;
  error?: string;
}

async function fetchPage(dex: string, page: number, extra: Record<string, string> = {}): Promise<PageResult> {
  const query = { networks: "solana", dexes: dex, sort: "pool_created_at_desc", ...extra, page };
  let r: PageResult;
  try {
    const ev = await client.getWithEvidence<{ data: Pool[] }>("/onchain/pools/megafilter", query, question);
    const ts = ev.data.data.map((p) => p.attributes.pool_created_at).sort();
    r = {
      dex, page, pathQuery: ev.pathQuery, rawFile: ev.rawFile,
      status: ts.length ? "ok" : "empty", n: ts.length,
      newest: ts.at(-1) ?? null, oldest: ts[0] ?? null,
    };
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    const last = JSON.parse(fs.readFileSync(client.ledgerPath, "utf8").trim().split("\n").at(-1)!);
    r = { dex, page, pathQuery: last.path, rawFile: null, status: "http_error", n: 0,
          newest: null, oldest: null, error: `${e.status} ${e.body}` };
  }
  fs.mkdirSync(path.dirname(RESULTS), { recursive: true });
  fs.appendFileSync(RESULTS, JSON.stringify({ ts: new Date().toISOString(), ...r }) + "\n");
  console.log(`${r.status.padEnd(10)} n=${String(r.n).padStart(2)} ${r.oldest ?? "-"} .. ${r.newest ?? "-"}  ${r.pathQuery}  ${r.rawFile ?? r.error}`);
  return r;
}

const [cmd, dex, ...rest] = process.argv.slice(2);
try {
  if (!cmd || !dex) throw new Error("usage: see header");
  if (cmd === "page1") {
    for (const d of [dex, ...rest]) await fetchPage(d, 1);
  } else if (cmd === "probe") {
    for (const p of rest) if ((await fetchPage(dex, Number(p))).status !== "ok") break; // stop at first invalid
  } else if (cmd === "bisect") {
    let lo = Number(rest[0]); // known valid (non-empty)
    let hi = Number(rest[1]); // known invalid (empty or error)
    const extra = Object.fromEntries(new URLSearchParams(rest[2] ?? "")); // optional "k=v&k=v"
    let lastN = 0;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      const r = await fetchPage(dex, mid, extra);
      if (r.status === "ok") lastN = r.n;
      if (r.status === "ok") lo = mid; else hi = mid;
    }
    console.log(`LAST VALID PAGE for ${dex} ${rest[2] ?? ""}: ${lo} (first invalid ${hi}; n on last page if fetched: ${lastN})`);
  } else if (cmd === "densebisect") {
    // Last page that is still "dense": span(newest-oldest) <= maxSpanMin minutes.
    let lo = Number(rest[0]); // known dense
    let hi = Number(rest[1]); // known sparse
    const maxSpanMs = Number(rest[2]) * 60_000;
    const dense = (r: PageResult) =>
      r.status === "ok" && Date.parse(r.newest!) - Date.parse(r.oldest!) <= maxSpanMs;
    let last: PageResult | undefined;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      const r = await fetchPage(dex, mid);
      if (dense(r)) { lo = mid; last = r; } else hi = mid;
    }
    console.log(`LAST DENSE PAGE for ${dex}: ${lo} (oldest ${last?.oldest ?? "see earlier"}), first sparse ${hi}`);
  } else if (cmd === "stability") {
    for (let p = 1; p <= Number(rest[0]); p++) await fetchPage(dex, p);
  } else if (cmd === "filterprobe") {
    // filterprobe <dex> "k=v&k=v" <page> [<page>...]  stops at first non-ok page
    const extra = Object.fromEntries(new URLSearchParams(rest[0]));
    for (const p of rest.slice(1)) if ((await fetchPage(dex, Number(p), extra)).status !== "ok") break;
  } else if (cmd === "filter") {
    const extra = Object.fromEntries(rest.map((kv) => kv.split("=") as [string, string]));
    await fetchPage(dex, 1, extra);
  } else throw new Error(`unknown command ${cmd}`);
} finally {
  client.close();
  console.log("ledger usage:", JSON.stringify(client.usage()));
}
