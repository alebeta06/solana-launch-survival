// Stages 1 → 1b → 2 → 3 (+ 3b) of docs/pipeline-plan.md § a, by blocks of 50 tokens, resumable.
//   1  pools/multi of the curves            → pm.jsonl     key pmc:<block>#<gen>      question graduation
//   1b pools/multi of the destinations      → pm.jsonl     key pmd:<block>#<gen>      question graduation
//   2  tokens/multi (tm) and/or tokens/{mint}/pools (tp) → pools.jsonl  keys tm:<block>, tp:<mint>   question tokenpools
//   3  OHLCV hour of curve, destination and extra pools  → ohlcv.jsonl  key oh:<pool>                question ohlcv
//   3b token info of the stratified sample  → tokeninfo.jsonl key ti:<mint>           question tokeninfo
// A block's pools/multi is asked right before its OHLCV; on resume, if it is older than 1 h and the block still has
// OHLCV to fetch, it is asked again (new generation) and the OHLCV lines record which pools/multi time they go with.
import crypto from "node:crypto";
import path from "node:path";
import type { PipelineQuestion } from "../../lib/cg.js";
import { Checkpoint, writeJsonAtomic, type CheckpointLine } from "./checkpoint.js";
import { extraPools, LAUNCHPADS, parseOhlcv, parsePoolList, parseTokensMulti, type PoolRec, type TokenMultiRec } from "./cg-parse.js";
import { limitPerLaunchpad, type PopulationRow } from "./population.js";
import { runStage, type RunResult, type Task } from "./runner.js";

export interface ApiClient {
  getWithEvidence<T = unknown>(endpoint: string, query: Record<string, string | number | boolean | undefined>, question: PipelineQuestion): Promise<{ data: T; pathQuery: string; rawFile: string }>;
  usage(): { total: number; byQuestion: Record<string, number> };
}

export type Stage2 = "tm" | "tp" | "both";
export const BLOCK_SIZE = 50;
export const PM_MAX_AGE_MS = 3600 * 1000;
export const OHLCV_LIMIT = 1000;
export const MAX_OHLCV_PAGES = 5;
export const TP_PAGE_SIZE = 20; // a full page → ask the next one
export const MAX_TP_PAGES = 10;
/** [medido] spike.md § e (n = 200 per launchpad): share graduated. Used only to ESTIMATE in --dry-run. */
export const GRAD_RATE: Readonly<Record<string, number>> = { "meteora-dbc": 0.885, "bags-fm": 0.55, "raydium-launchlab": 0.025, stonkfun: 0.02, "letsbonk-fun": 0.015, "pump-fun": 0.01 };
const S = "/onchain/networks/solana";
/** Docs: without it, inactive pools may be left out of token pool lists; dead tokens' pools are exactly what we need. */
export const INACTIVE = { include_inactive_source: true } as const;

export interface Block { id: string; rows: PopulationRow[] }
export function blocksOf(rows: readonly PopulationRow[], size = BLOCK_SIZE): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    out.push({ id: crypto.createHash("sha1").update(part.map((r) => r.mint).join(",")).digest("hex").slice(0, 12), rows: part });
  }
  return out;
}

export interface LoteFiles { pm: Checkpoint; pools: Checkpoint; ohlcv: Checkpoint; tokeninfo: Checkpoint }
export function loteFiles(dir: string, warn?: (m: string) => void): LoteFiles {
  return {
    pm: new Checkpoint(path.join(dir, "pm.jsonl"), warn),
    pools: new Checkpoint(path.join(dir, "pools.jsonl"), warn),
    ohlcv: new Checkpoint(path.join(dir, "ohlcv.jsonl"), warn),
    tokeninfo: new Checkpoint(path.join(dir, "tokeninfo.jsonl"), warn),
  };
}

/** Token-info sample: N per launchpad from the lote's population (stratified, fixed seed). */
export function tokeninfoSample(rows: readonly PopulationRow[], perLaunchpad: number, seed: number): Set<string> {
  return perLaunchpad > 0 ? new Set(limitPerLaunchpad(rows, perLaunchpad, seed).map((r) => r.mint)) : new Set();
}

// ---- reading the checkpoints -------------------------------------------------------------------------------------
export interface PmLine extends CheckpointLine { t_request: string; pools: PoolRec[]; requested: string[]; gen: number }
const gens = (cp: Checkpoint, prefix: string) => cp.withPrefix(`${prefix}#`).filter((l) => l.status === "ok") as PmLine[];
const latest = (ls: PmLine[]) => ls.reduce<PmLine | null>((a, l) => (!a || l.gen > a.gen ? l : a), null);

export interface BlockState {
  pmc: PmLine | null;
  pmd: PmLine | null; // destinations of the same generation as pmc
  destinations: string[]; // known once pmc is known
  curveOf: Map<string, PoolRec | undefined>;
  destOf: Map<string, string | null>; // mint → destination (null = not graduated); undefined until pmc
  tm: Map<string, TokenMultiRec> | null;
  tp: Map<string, PoolRec[]>;
}

export function blockState(f: LoteFiles, b: Block): BlockState {
  const pmc = latest(gens(f.pm, `pmc:${b.id}`));
  const pmd = pmc ? (f.pm.get(`pmd:${b.id}#${pmc.gen}`) as PmLine | undefined) ?? null : null;
  const curveOf = new Map<string, PoolRec | undefined>();
  const destOf = new Map<string, string | null>();
  if (pmc) for (const r of b.rows) {
    const p = pmc.pools.find((x) => x.address === r.pool_address);
    curveOf.set(r.mint, p);
    destOf.set(r.mint, p?.launchpad_details?.completed ? p.launchpad_details.destination : null);
  }
  const tmLine = f.pools.get(`tm:${b.id}`);
  const tm = tmLine?.status === "ok" ? new Map(Object.entries(tmLine.tokens as Record<string, TokenMultiRec>)) : null;
  const tp = new Map<string, PoolRec[]>();
  for (const r of b.rows) { const l = f.pools.get(`tp:${r.mint}`); if (l?.status === "ok") tp.set(r.mint, l.pools as PoolRec[]); }
  const destinations = [...new Set([...destOf.values()].filter((d): d is string => !!d))];
  return { pmc, pmd, destinations, curveOf, destOf, tm, tp };
}

interface OhTarget { pool: string; mint: string; role: "curve" | "destination" | "extra"; base_known: boolean }
/** OHLCV targets of a block; null for a token whose stage 2 is not done yet (extras unknown). */
function ohlcvTargets(b: Block, st: BlockState, stage2: Stage2): { targets: OhTarget[]; unknownExtras: number } {
  const targets: OhTarget[] = [];
  let unknownExtras = 0;
  for (const r of b.rows) {
    targets.push({ pool: r.pool_address, mint: r.mint, role: "curve", base_known: true });
    const dest = st.destOf.get(r.mint) ?? null;
    if (dest) targets.push({ pool: dest, mint: r.mint, role: "destination", base_known: true });
    const lists: PoolRec[][] = [];
    const baseOf = new Map<string, string | null>();
    if (stage2 !== "tp") { const t = st.tm?.get(r.mint); if (st.tm === null) { unknownExtras++; continue; } if (t) lists.push(t.pools.concat(t.top_pool_ids.filter((id) => !t.pools.some((p) => p.address === id)).map((id) => ({ address: id, dex: null, base: null, quote: null, reserve_usd: null, pool_created_at: null, launchpad_details: null })))); }
    if (stage2 !== "tm") { const t = st.tp.get(r.mint); if (!t) { unknownExtras++; continue; } lists.push(t); for (const p of t) baseOf.set(p.address, p.base); }
    for (const e of extraPools(r.mint, lists.flat(), r.pool_address, dest, (a) => baseOf.get(a) ?? null))
      if (!targets.some((t) => t.pool === e.address)) targets.push({ pool: e.address, mint: r.mint, role: "extra", base_known: e.base_known });
  }
  return { targets, unknownExtras };
}

// ---- the calls (shared with htm-compare.ts, so both ask exactly the same) -----------------------------------------
export async function fetchTokensMulti(client: ApiClient, mints: string[]) {
  const r = await client.getWithEvidence(`${S}/tokens/multi/${mints.join(",")}`, { include: "top_pools", ...INACTIVE }, "tokenpools");
  const tokens = Object.fromEntries(parseTokensMulti(r.data));
  return { raw_file: r.rawFile, requested: mints, missing: mints.filter((m) => !(m in tokens)), tokens };
}

export async function fetchTokenPools(client: ApiClient, mint: string) {
  const pools: PoolRec[] = [], raw_files: string[] = [];
  let page = 1;
  for (; page <= MAX_TP_PAGES; page++) {
    const r = await client.getWithEvidence(`${S}/tokens/${mint}/pools`, { page, ...INACTIVE }, "tokenpools");
    const got = parsePoolList(r.data);
    pools.push(...got); raw_files.push(r.rawFile);
    if (got.length < TP_PAGE_SIZE) break;
  }
  return { raw_files, pages: Math.min(page, MAX_TP_PAGES), pools };
}

/** OHLCV of one pool, paging back with before_timestamp while pages come full. Volume = sum of the candles' volume. */
export async function fetchOhlcv(client: ApiClient, pool: string, timeframe: "hour" | "day") {
  const raw_files: string[] = [];
  const candles: number[][] = [];
  let before: number | undefined;
  for (let page = 0; page < MAX_OHLCV_PAGES; page++) {
    const r = await client.getWithEvidence(`${S}/pools/${pool}/ohlcv/${timeframe}`, { limit: OHLCV_LIMIT, before_timestamp: before }, "ohlcv");
    const list = parseOhlcv(r.data);
    raw_files.push(r.rawFile);
    candles.push(...list);
    if (list.length < OHLCV_LIMIT) break;
    before = Math.min(...list.map((c) => c[0]!));
  }
  const ts = candles.map((c) => c[0]!);
  return { n_candles: candles.length, first_ts: ts.length ? Math.min(...ts) : null, last_ts: ts.length ? Math.max(...ts) : null,
    volume_usd: candles.reduce((s, c) => s + (Number(c[5]) || 0), 0), raw_files };
}

// ---- running ------------------------------------------------------------------------------------------------------
export interface LoteOptions {
  dir: string;
  rows: PopulationRow[];
  stage2: Stage2;
  tokeninfo: Set<string>;
  concurrency?: number;
  now?: () => number;
  log?: (line: string) => void;
  cancelled?: () => boolean;
}

export interface LoteResult { exitCode: number; reason: RunResult["reason"]; blocksDone: number; blocksTotal: number; stopMessage?: string }

export async function runLote(client: ApiClient, o: LoteOptions): Promise<LoteResult> {
  const now = o.now ?? Date.now;
  const log = o.log ?? ((l) => process.stderr.write(l + "\n"));
  const f = loteFiles(o.dir, log);
  for (const cp of Object.values(f)) cp.load();
  const blocks = blocksOf(o.rows);
  const iso = () => new Date(now()).toISOString();
  let blocksDone = 0;

  const stage = async (name: string, cp: Checkpoint, tasks: Task[]): Promise<RunResult | null> => {
    if (!tasks.length) return null;
    const r = await runStage({ stage: name, tasks, checkpoint: cp, progressFile: path.join(o.dir, "stage-progress.json"), concurrency: o.concurrency ?? 3, usage: () => client.usage(), now, log, cancelled: o.cancelled });
    return r.exitCode === 0 ? null : r;
  };
  const stopped = (r: RunResult): LoteResult => ({ exitCode: r.exitCode, reason: r.reason, blocksDone, blocksTotal: blocks.length, stopMessage: r.stopMessage });
  const pmTask = (key: string, gen: number, addrs: string[]): Task => ({
    key,
    run: async () => {
      const t_request = iso();
      const r = await client.getWithEvidence(`${S}/pools/multi/${addrs.join(",")}`, {}, "graduation");
      const pools = parsePoolList(r.data);
      return { gen, t_request, raw_file: r.rawFile, requested: addrs, missing: addrs.filter((a) => !pools.some((p) => p.address === a)), pools };
    },
  });

  for (const b of blocks) {
    let st = blockState(f, b);
    // 1. curves (first time, or refresh when stale and OHLCV is still pending)
    const ohPending = () => { const { targets, unknownExtras } = ohlcvTargets(b, st, o.stage2); return unknownExtras > 0 || targets.some((t) => !f.ohlcv.has(`oh:${t.pool}`)); };
    if (!st.pmc || (ohPending() && now() - Date.parse(st.pmc.t_request) > PM_MAX_AGE_MS)) {
      const gen = st.pmc ? st.pmc.gen + 1 : 0;
      if (st.pmc) log(`[block ${b.id}] pools/multi is ${((now() - Date.parse(st.pmc.t_request)) / 3.6e6).toFixed(2)} h old with OHLCV pending: asking again (gen ${gen})`);
      const r = await stage("pm-curves", f.pm, [pmTask(`pmc:${b.id}#${gen}`, gen, b.rows.map((x) => x.pool_address))]);
      if (r) return stopped(r);
      st = blockState(f, b);
    }
    // 1b. destinations of the same generation
    if (st.destinations.length && !st.pmd) {
      const r = await stage("pm-destinations", f.pm, [pmTask(`pmd:${b.id}#${st.pmc!.gen}`, st.pmc!.gen, st.destinations)]);
      if (r) return stopped(r);
      st = blockState(f, b);
    }
    // 2. pools of each token
    const t2: Task[] = [];
    if (o.stage2 !== "tp" && !f.pools.has(`tm:${b.id}`)) {
      const mints = b.rows.map((x) => x.mint);
      t2.push({ key: `tm:${b.id}`, run: async () => ({ t_request: iso(), ...(await fetchTokensMulti(client, mints)) }) });
    }
    if (o.stage2 !== "tm") for (const row of b.rows) if (!f.pools.has(`tp:${row.mint}`)) t2.push({ key: `tp:${row.mint}`, run: async () => ({ t_request: iso(), ...(await fetchTokenPools(client, row.mint)) }) });
    { const r = await stage("token-pools", f.pools, t2); if (r) return stopped(r); }
    st = blockState(f, b);
    // 3. OHLCV hour
    const pm_t = (role: OhTarget["role"]) => (role === "destination" ? st.pmd?.t_request : st.pmc?.t_request) ?? null;
    const t3: Task[] = ohlcvTargets(b, st, o.stage2).targets.filter((t) => !f.ohlcv.has(`oh:${t.pool}`)).map((t) => ({ key: `oh:${t.pool}`, run: async () => {
      const t_request = iso();
      return { mint: t.mint, role: t.role, base_known: t.base_known, t_request, pm_t_request: pm_t(t.role), ...(await fetchOhlcv(client, t.pool, "hour")) };
    } }));
    { const r = await stage("ohlcv-hour", f.ohlcv, t3); if (r) return stopped(r); }
    // 3b. token info (sample only)
    const t3b: Task[] = b.rows.filter((r) => o.tokeninfo.has(r.mint) && !f.tokeninfo.has(`ti:${r.mint}`)).map((r) => ({ key: `ti:${r.mint}`, run: async () => {
      const x = await client.getWithEvidence(`${S}/tokens/${r.mint}/info`, {}, "tokeninfo");
      return { t_request: iso(), raw_file: x.rawFile };
    } }));
    { const r = await stage("token-info", f.tokeninfo, t3b); if (r) return stopped(r); }

    blocksDone++;
    writeJsonAtomic(path.join(o.dir, "progress.json"), { status: "running", blocks_done: blocksDone, blocks_total: blocks.length, tokens_total: o.rows.length, stage2: o.stage2, ledger: client.usage(), updated_at: iso() });
  }
  writeJsonAtomic(path.join(o.dir, "progress.json"), { status: "done", blocks_done: blocksDone, blocks_total: blocks.length, tokens_total: o.rows.length, stage2: o.stage2, ledger: client.usage(), updated_at: iso() });
  return { exitCode: 0, reason: "done", blocksDone, blocksTotal: blocks.length };
}

// ---- dry run (no client) ------------------------------------------------------------------------------------------
export interface Plan {
  blocks: number;
  tokens: number;
  calls: Record<"graduation" | "tokenpools" | "ohlcv" | "tokeninfo", { known: number; estimated: number }>;
  total: number; // known + estimated, rounded up
  assumptions: { o: number | Readonly<Record<string, number>>; grad_rate: Record<string, number>; tp_pages: number };
}

/**
 * Calls still pending for the lote, from the checkpoints only. "estimated" parts use GRAD_RATE and `o` (extra pools per
 * token: one number, or one per launchpad). Never writes.
 */
export function planLote(dir: string, rows: readonly PopulationRow[], stage2: Stage2, tokeninfo: ReadonlySet<string>, o: number | Readonly<Record<string, number>>): Plan {
  const oOf = (lp: string) => { if (typeof o === "number") return o; const v = o[lp]; if (v === undefined) throw new Error(`no o for launchpad ${lp}`); return v; };
  const f = loteFiles(dir, () => {});
  for (const cp of Object.values(f)) cp.load({ readOnly: true });
  const c = { graduation: { known: 0, estimated: 0 }, tokenpools: { known: 0, estimated: 0 }, ohlcv: { known: 0, estimated: 0 }, tokeninfo: { known: 0, estimated: 0 } };
  const blocks = blocksOf(rows);
  for (const b of blocks) {
    const st = blockState(f, b);
    if (!st.pmc) {
      c.graduation.known++;
      c.graduation.estimated += 1 - b.rows.reduce((p, r) => p * (1 - (GRAD_RATE[r.launchpad] ?? 0)), 1); // P(≥1 graduated) → 1 destinations call
    } else if (st.destinations.length && !st.pmd) c.graduation.known++;
    if (stage2 !== "tp" && !f.pools.has(`tm:${b.id}`)) c.tokenpools.known++;
    if (stage2 !== "tm") for (const r of b.rows) if (!f.pools.has(`tp:${r.mint}`)) c.tokenpools.known++;
    const { targets } = ohlcvTargets(b, st, stage2);
    for (const t of targets) if (!f.ohlcv.has(`oh:${t.pool}`)) c.ohlcv.known++;
    for (const r of b.rows) {
      if (!st.pmc) c.ohlcv.estimated += GRAD_RATE[r.launchpad] ?? 0; // destination
      const stage2Done = (stage2 === "tp" || st.tm !== null) && (stage2 === "tm" || st.tp.has(r.mint));
      if (!stage2Done) c.ohlcv.estimated += oOf(r.launchpad); // extra pools per token
    }
    for (const r of b.rows) if (tokeninfo.has(r.mint) && !f.tokeninfo.has(`ti:${r.mint}`)) c.tokeninfo.known++;
  }
  const total = Object.values(c).reduce((s, x) => s + x.known + Math.ceil(x.estimated), 0);
  return { blocks: blocks.length, tokens: rows.length, calls: c, total, assumptions: { o, grad_rate: { ...GRAD_RATE }, tp_pages: 1 } };
}

export { LAUNCHPADS };

// ---- read-only view of a finished lote (htm-compare.ts reads the end-to-end test through it) ----------------------
export interface TokenView {
  mint: string;
  launchpad: string;
  curve: string;
  destination: string | null;
  /** undefined: tokens/multi not asked for this block · null: asked, token absent from the answer */
  tm: TokenMultiRec | null | undefined;
  tp: PoolRec[] | undefined;
  /** OHLCV-hour volume of a pool of this lote (undefined: not fetched; null: fetch failed) */
  volume: Map<string, number | null>;
}
export function loteView(dir: string, rows: readonly PopulationRow[]): TokenView[] {
  const f = loteFiles(dir, () => {});
  for (const cp of Object.values(f)) cp.load({ readOnly: true });
  const out: TokenView[] = [];
  const volByMint = new Map<string, Map<string, number | null>>();
  for (const l of f.ohlcv.withPrefix("oh:")) {
    const m = (l.mint as string | undefined) ?? "";
    if (!volByMint.has(m)) volByMint.set(m, new Map());
    volByMint.get(m)!.set(l.key.slice(3), l.status === "ok" ? (l.volume_usd as number) : null);
  }
  for (const b of blocksOf(rows)) {
    const st = blockState(f, b);
    for (const r of b.rows) {
      const volume = volByMint.get(r.mint) ?? new Map<string, number | null>();
      out.push({ mint: r.mint, launchpad: r.launchpad, curve: r.pool_address, destination: st.destOf.get(r.mint) ?? null,
        tm: st.tm === null ? undefined : st.tm.get(r.mint) ?? null, tp: st.tp.get(r.mint), volume });
    }
  }
  return out;
}
