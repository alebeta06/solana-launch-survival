// Budgeted CoinGecko Pro API client for the Day-1 spike.
//
// Safety rules enforced here (see CLAUDE.md):
// - Auth only via the `x-cg-pro-api-key` header; the key never goes in the URL.
// - Headers and request objects are never logged or stored. A request is logged
//   as `METHOD path?query`; HTTP errors as status + body (with the key redacted).
// - Every attempt (retries included) is a call: it is appended to a persistent
//   ledger and checked against the global cap and the per-question sub-budget
//   BEFORE it is sent.
// - 401/403 stop immediately; more than 3 consecutive 429 stop the run.
// - A lockfile prevents two spike processes from running at once.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";

export const BASE_URL = "https://pro-api.coingecko.com/api/v3";
export const TOTAL_CAP = 3000;
export const SUB_BUDGETS = {
  a: 10,
  b: 400,
  c: 150,
  d: 100,
  e: 100,
  f: 150,
  g: 300,
  meta: 10,
} as const;
export type Question = keyof typeof SUB_BUDGETS;

export const RPM = 300;
export const MAX_RETRIES = 3;
export const MAX_CONSECUTIVE_429 = 3;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DEFAULT_DATA_DIR = path.join(REPO_ROOT, "data/raw/spike");

export class BudgetExceededError extends Error {}
export class AuthError extends Error {}
export class RateLimitStopError extends Error {}
export class LockError extends Error {}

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
  private lastSentAt = -Infinity;
  private consecutive429 = 0;
  private closed = false;
  private readonly onExit = () => this.close();

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error("COINGECKO_API_KEY is missing");
    this.apiKey = opts.apiKey;
    this.dataDir = opts.dataDir ?? DEFAULT_DATA_DIR;
    this.ledgerPath = path.join(this.dataDir, "ledger.jsonl");
    this.lockPath = path.join(this.dataDir, ".lock");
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
    if (this.closed) throw new Error("client is closed");
    if (!(question in SUB_BUDGETS)) throw new Error(`unknown question: ${question}`);
    const pathQuery = buildPathQuery(endpoint, query);

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      this.checkBudget(question);
      await this.throttle();

      this.log(`GET ${pathQuery} [${question}]${attempt ? ` retry ${attempt}` : ""}`);
      let status = 0;
      let body = "";
      let retryAfterMs: number | undefined;
      try {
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

      this.appendLedger({
        ts: new Date(this.now()).toISOString(),
        method: "GET",
        path: pathQuery,
        status,
        bytes: Buffer.byteLength(body),
        question,
      });

      if (status >= 200 && status < 300) {
        this.consecutive429 = 0;
        this.saveRaw(question, pathQuery, body);
        return JSON.parse(body) as T;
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
      if (!retryable) throw new Error(`HTTP ${status} on GET ${pathQuery}`);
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

  private checkBudget(question: Question): void {
    const { total, byQuestion } = this.usage();
    if (total >= TOTAL_CAP) {
      throw new BudgetExceededError(`spike cap reached: ${total}/${TOTAL_CAP} calls in ledger`);
    }
    const used = byQuestion[question] ?? 0;
    if (used >= SUB_BUDGETS[question]) {
      throw new BudgetExceededError(
        `sub-budget for question '${question}' reached: ${used}/${SUB_BUDGETS[question]}`,
      );
    }
  }

  private async throttle(): Promise<void> {
    const wait = this.lastSentAt + this.minIntervalMs - this.now();
    if (wait > 0) await this.sleep(wait);
    this.lastSentAt = this.now();
  }

  private appendLedger(entry: LedgerEntry): void {
    fs.appendFileSync(this.ledgerPath, this.redact(JSON.stringify(entry)) + "\n");
  }

  private saveRaw(question: Question, pathQuery: string, body: string): void {
    const dir = path.join(this.dataDir, question);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, "-");
    const slug = pathQuery.replace(/^\//, "").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 120);
    fs.writeFileSync(path.join(dir, `${stamp}_${slug}.json`), this.redact(body));
  }

  private acquireLock(): void {
    for (let i = 0; i < 2; i++) {
      try {
        fs.writeFileSync(this.lockPath, String(process.pid), { flag: "wx" });
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        const pid = readLockPid(this.lockPath);
        if (pid !== undefined && isAlive(pid)) {
          throw new LockError(`another spike process (pid ${pid}) holds ${this.lockPath}`);
        }
        fs.rmSync(this.lockPath, { force: true }); // stale lock from a dead process
      }
    }
    throw new LockError(`could not acquire ${this.lockPath}`);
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
