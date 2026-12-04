// Budgeted CoinGecko Pro API client (spike and pipeline).
//
// Safety rules enforced here (see CLAUDE.md):
// - Auth only via the `x-cg-pro-api-key` header; the key never goes in the URL.
// - Headers and request objects are never logged or stored. A request is logged
//   as `METHOD path?query`; HTTP errors as status + body (with the key redacted).
// - Every attempt (retries included) is a call: it is appended to a persistent
//   ledger and checked against the global cap and the per-question sub-budget
//   BEFORE it is sent.
// - 401/403 stop immediately; more than 3 consecutive 429 stop the run.
// - A lockfile prevents two processes of the same budget scope from running at once.
// - Budget SCOPES (spike, pipeline) are independent: each one has its own ledger, cap,
//   sub-budgets, lock and raw-file folder (the folder of its ledger).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";

export const BASE_URL = "https://pro-api.coingecko.com/api/v3";
export const TOTAL_CAP = 3000; // spike scope
export const SUB_BUDGETS = { // spike scope
  a: 10,
  b: 400,
  c: 150,
  d: 100,
  e: 100,
  f: 150,
  g: 300,
  h: 150,
  pilot: 600,
  meta: 10,
  snap: 1600,
} as const;
export const PIPELINE_TOTAL_CAP = 150_000;
export const PIPELINE_SUB_BUDGETS = {
  capture: 6000,
  tokenpools: 40_000,
  graduation: 2000,
  ohlcv: 90_000,
  tokeninfo: 6000,
  naive: 1000,
  demo: 4000,
  stability: 300,
  meta: 50,
} as const;
export type SpikeQuestion = keyof typeof SUB_BUDGETS;
export type PipelineQuestion = keyof typeof PIPELINE_SUB_BUDGETS;
export type Question = SpikeQuestion | PipelineQuestion;

export const RPM = 300;
export const MAX_RETRIES = 3;
export const MAX_CONSECUTIVE_429 = 3;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DEFAULT_DATA_DIR = path.join(REPO_ROOT, "data/raw/spike");

/** A budget scope: its own ledger (lock and raw files go in the ledger's folder), cap and sub-budgets. */
export interface BudgetScope {
  name: string;
  ledgerPath: string;
  totalCap: number;
  subBudgets: Readonly<Record<string, number>>;
}
export const SPIKE_SCOPE: BudgetScope = Object.freeze({
  name: "spike",
  ledgerPath: path.join(DEFAULT_DATA_DIR, "ledger.jsonl"),
  totalCap: TOTAL_CAP,
  subBudgets: SUB_BUDGETS,
});
export const PIPELINE_SCOPE: BudgetScope = Object.freeze({
  name: "pipeline",
  ledgerPath: path.join(REPO_ROOT, "data/raw/pipeline/ledger.jsonl"),
  totalCap: PIPELINE_TOTAL_CAP,
  subBudgets: PIPELINE_SUB_BUDGETS,
});
export const SCOPES: Readonly<Record<string, BudgetScope>> = { spike: SPIKE_SCOPE, pipeline: PIPELINE_SCOPE };

export class BudgetExceededError extends Error {}
export class AuthError extends Error {}
export class RateLimitStopError extends Error {}
export class LockError extends Error {}
/** Non-retryable HTTP error (e.g. 400/404/422). `body` is already key-redacted. */
export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: string) {
    super(message);
  }
}

export interface LedgerEntry {
  ts: string;
  method: string;
  path: string; // path + query, never auth
  status: number; // 0 = network error / timeout
  bytes: number;
  question: Question;
}

export interface ClientOptions {
  apiKey: string;
  /** Budget scope (default: spike). */
  scope?: BudgetScope;
  /** Relocates the scope's ledger, lock and raw files to this folder (tests). Default: the ledger's folder. */
  dataDir?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
  rpm?: number;
  timeoutMs?: number;
}

type QueryValue = string | number | boolean | undefined;

export class CgClient {
  readonly scope: BudgetScope;
  readonly dataDir: string;
  readonly ledgerPath: string;
  private readonly lockPath: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly logFn: (line: string) => void;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  // Next free send slot. Claimed synchronously, so concurrent callers queue up
  // instead of all reading the same value and firing in a burst.
  private nextSlotAt = -Infinity;
  // Calls reserved but not yet written to the ledger (in flight in this process).
  private pendingTotal = 0;
  private readonly pending = new Map<Question, number>();
  private rawSeq = 0;
  private consecutive429 = 0;
  private closed = false;
  private readonly onExit = () => this.close();

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error("COINGECKO_API_KEY is missing");
    this.apiKey = opts.apiKey;
    this.scope = opts.scope ?? SPIKE_SCOPE;
    this.dataDir = opts.dataDir ?? path.dirname(this.scope.ledgerPath);
    this.ledgerPath = opts.dataDir ? path.join(opts.dataDir, "ledger.jsonl") : this.scope.ledgerPath;
    this.lockPath = path.join(path.dirname(this.ledgerPath), ".lock"); // one lock per ledger = per scope
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.logFn = opts.log ?? ((l) => process.stderr.write(l + "\n"));
    this.minIntervalMs = 60_000 / (opts.rpm ?? RPM);
    this.timeoutMs = opts.timeoutMs ?? 30_000;

    fs.mkdirSync(this.dataDir, { recursive: true });
    this.acquireLock();
    process.once("exit", this.onExit);
  }

  /** GET `endpoint` (e.g. "/key") and return parsed JSON. */
  async get<T = unknown>(
    endpoint: string,
    query: Record<string, QueryValue>,
    question: Question,
  ): Promise<T> {
    return (await this.getWithEvidence<T>(endpoint, query, question)).data;
  }

  /** Like get(), plus the exact path+query (no auth) and the raw file that backs the data. */
  async getWithEvidence<T = unknown>(
    endpoint: string,
    query: Record<string, QueryValue>,
    question: Question,
  ): Promise<{ data: T; pathQuery: string; rawFile: string }> {
    if (this.closed) throw new Error("client is closed");
    if (!Object.hasOwn(this.scope.subBudgets, question))
      throw new Error(`unknown question for scope '${this.scope.name}': ${question}`);
    const pathQuery = buildPathQuery(endpoint, query);

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      // Check + reserve happen in the same synchronous step: no await in between,
      // so concurrent calls cannot all pass the check against the same ledger sum.
      const release = this.reserveBudget(question);
      let status = 0;
      let body = "";
      let retryAfterMs: number | undefined;
      try {
        await this.throttle();
        this.log(`GET ${pathQuery} [${question}]${attempt ? ` retry ${attempt}` : ""}`);
        const res = await this.fetchImpl(BASE_URL + pathQuery, {
          method: "GET",
          headers: { accept: "application/json", "x-cg-pro-api-key": this.apiKey },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        status = res.status;
        body = await res.text();
        retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
      } catch (err) {
        this.log(`network error on GET ${pathQuery}: ${(err as Error).name}: ${(err as Error).message}`);
      }
      try {
        this.appendLedger({
          ts: new Date(this.now()).toISOString(),
          method: "GET",
          path: pathQuery,
          status,
          bytes: Buffer.byteLength(body),
          question,
        });
      } finally {
        release(); // the call is now counted by the ledger itself
      }

      if (status >= 200 && status < 300) {
        this.consecutive429 = 0;
        const rawFile = this.saveRaw(question, pathQuery, body);
        return { data: JSON.parse(body) as T, pathQuery, rawFile };
      }

      if (status !== 0) this.log(`HTTP ${status} on GET ${pathQuery}: ${truncate(body, 1000)}`);

      if (status === 401 || status === 403) {
        throw new AuthError(`HTTP ${status} on GET ${pathQuery}; stopping, no retries`);
      }
      if (status === 429) {
        this.consecutive429++;
        if (this.consecutive429 > MAX_CONSECUTIVE_429) {
          throw new RateLimitStopError(
            `${this.consecutive429} consecutive 429 responses; stopping`,
          );
        }
      } else {
        this.consecutive429 = 0;
      }

      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable) {
        throw new HttpError(`HTTP ${status} on GET ${pathQuery}`, status, this.redact(truncate(body, 1000)));
      }
      if (attempt === MAX_RETRIES) {
        throw new Error(`GET ${pathQuery} failed after ${MAX_RETRIES} retries (last status ${status})`);
      }
      await this.sleep(retryAfterMs ?? 1000 * 2 ** attempt);
    }
    throw new Error("unreachable");
  }

  /** Sum of the persistent ledger: total and per question. */
  usage(): { total: number; byQuestion: Record<string, number> } {
    const byQuestion: Record<string, number> = {};
    let total = 0;
    if (fs.existsSync(this.ledgerPath)) {
      for (const line of fs.readFileSync(this.ledgerPath, "utf8").split("\n")) {
        if (!line.trim()) continue;
        const e = JSON.parse(line) as LedgerEntry;
        total++;
        byQuestion[e.question] = (byQuestion[e.question] ?? 0) + 1;
      }
    }
    return { total, byQuestion };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    process.removeListener("exit", this.onExit);
    try {
      if (readLockPid(this.lockPath) === process.pid) fs.unlinkSync(this.lockPath);
    } catch {
      /* lock already gone */
    }
  }

  /** Synchronously checks ledger + in-flight reservations and reserves one call. */
  private reserveBudget(question: Question): () => void {
    const { total, byQuestion } = this.usage();
    const totalWithPending = total + this.pendingTotal;
    const { totalCap, subBudgets, name } = this.scope;
    if (totalWithPending >= totalCap) {
      throw new BudgetExceededError(
        `${name} cap reached: ${totalWithPending}/${totalCap} calls (ledger + in flight)`,
      );
    }
    const pendingQ = this.pending.get(question) ?? 0;
    const used = (byQuestion[question] ?? 0) + pendingQ;
    if (used >= subBudgets[question]!) {
      throw new BudgetExceededError(
        `sub-budget for question '${question}' reached: ${used}/${subBudgets[question]} (ledger + in flight)`,
      );
    }
    this.pendingTotal++;
    this.pending.set(question, pendingQ + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.pendingTotal--;
      this.pending.set(question, (this.pending.get(question) ?? 1) - 1);
    };
  }

  private async throttle(): Promise<void> {
    const now = this.now();
    const sendAt = Math.max(now, this.nextSlotAt);
    this.nextSlotAt = sendAt + this.minIntervalMs; // claimed before awaiting
    if (sendAt > now) await this.sleep(sendAt - now);
  }

  private appendLedger(entry: LedgerEntry): void {
    fs.appendFileSync(this.ledgerPath, this.redact(JSON.stringify(entry)) + "\n");
  }

  private saveRaw(question: Question, pathQuery: string, body: string): string {
    const dir = path.join(this.dataDir, question);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, "-");
    const slug = pathQuery.replace(/^\//, "").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 120);
    const seq = String(++this.rawSeq).padStart(4, "0"); // same-ms concurrent calls must not overwrite
    const file = path.join(dir, `${stamp}_${seq}_${slug}.json`);
    fs.writeFileSync(file, this.redact(body));
    return path.relative(REPO_ROOT, file);
  }

  // Atomic create: open(O_CREAT|O_EXCL) via flag "wx"; exactly one process wins.
  // A stale lock (dead owner) is NOT removed automatically: "check pid, then
  // delete, then create" would let two processes both reclaim it. Delete by hand.
  private acquireLock(): void {
    let fd: number;
    try {
      fd = fs.openSync(this.lockPath, "wx");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const pid = readLockPid(this.lockPath);
      const state = pid === undefined ? "unreadable" : isAlive(pid) ? "alive" : "dead (stale lock)";
      throw new LockError(
        `lock ${this.lockPath} is held by pid ${pid ?? "?"} [${state}]; ` +
          `if no ${this.scope.name} process is running, delete the lock file by hand`,
      );
    }
    try {
      fs.writeSync(fd, String(process.pid));
    } finally {
      fs.closeSync(fd);
    }
  }

  private log(line: string): void {
    this.logFn(this.redact(line));
  }

  private redact(s: string): string {
    return s.split(this.apiKey).join("[REDACTED]");
  }
}

/** Client configured from .env (loaded by dotenv into a private object, not process.env). */
export function createClient(opts: Omit<ClientOptions, "apiKey"> = {}): CgClient {
  const env: Record<string, string> = {};
  loadDotenv({ path: path.join(REPO_ROOT, ".env"), quiet: true, processEnv: env });
  return new CgClient({ ...opts, apiKey: env.COINGECKO_API_KEY ?? "" });
}

export function buildPathQuery(endpoint: string, query: Record<string, QueryValue>): string {
  if (!endpoint.startsWith("/")) throw new Error(`endpoint must start with '/': ${endpoint}`);
  if (endpoint.includes("?")) throw new Error("pass query params via the query object");
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (/api_key/i.test(k)) throw new Error(`auth must not go in the query string (${k})`);
    if (v !== undefined) params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${endpoint}?${qs}` : endpoint;
}

function parseRetryAfter(v: string | null): number | undefined {
  if (!v) return undefined;
  const secs = Number(v);
  return Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 120) * 1000 : undefined;
}

function readLockPid(lockPath: string): number | undefined {
  try {
    const pid = Number(fs.readFileSync(lockPath, "utf8").trim());
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + `…(+${s.length - n} chars)` : s;
}
