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
// - Transient failures — 5xx, 408 and network errors/timeouts (status 0) — get patient retries (SERVER_ERROR_WAITS_MS,
//   ±20 % jitter, Retry-After honoured if longer); after the last one, ServerErrorStopError (run.ts → exit 5, the night
//   supervisor waits and resumes). 429 keeps its own mechanism (short schedule 1 s · 2 s · 4 s, RateLimitStopError).
// - A lockfile prevents two processes of the same budget scope from running at once. A lock left by a dead pid is
//   released automatically only with `reclaimStaleLock` (run.ts); everywhere else it still has to be deleted by hand.
// - Budget SCOPES (spike, pipeline) are independent: each one has its own ledger, cap,
//   sub-budgets, lock and raw-file folder (the folder of its ledger). The scope, budget,
//   ledger, lock, raw-file and rate-limit machinery is shared with helius.ts (budget.ts).

import path from "node:path";
import { config as loadDotenv } from "dotenv";
import {
  REPO_ROOT, BudgetStore, Throttle, AuthError, RateLimitStopError, parseRetryAfter, truncate,
  type BudgetScope,
} from "./budget.js";

export { BudgetExceededError, AuthError, RateLimitStopError, LockError, type BudgetScope } from "./budget.js";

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
export const PIPELINE_TOTAL_CAP = 230_000;
export const PIPELINE_SUB_BUDGETS = {
  capture: 6000,
  tokenpools: 85_000,
  graduation: 3000,
  ohlcv: 135_000,
  tokeninfo: 6000,
  naive: 1000,
  demo: 4000,
  stability: 300,
  meta: 50,
} as const;
export type SpikeQuestion = keyof typeof SUB_BUDGETS;
export type PipelineQuestion = keyof typeof PIPELINE_SUB_BUDGETS;
export type Question = SpikeQuestion | PipelineQuestion;

/** Client-side limit. Real plan limit: 500 RPM (/key, 2026-12-06); the margin is for "check a token" and retries. */
export const RPM = 450;
export const MAX_RETRIES = 3;
export const MAX_CONSECUTIVE_429 = 3;
/** Waits before each retry of a 5xx answer: 5 attempts in all, ~197 s worst case before giving up. */
export const SERVER_ERROR_WAITS_MS = [2_000, 15_000, 60_000, 120_000] as const;
/** Each 5xx wait is multiplied by a factor in [1 − J, 1 + J). */
export const SERVER_ERROR_JITTER = 0.2;

export const DEFAULT_DATA_DIR = path.join(REPO_ROOT, "data/raw/spike");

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

/** Non-retryable HTTP error (e.g. 400/404/422). `body` is already key-redacted. */
export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: string) {
    super(message);
  }
}

/** Every attempt of one request failed transiently — 5xx, 408 or network error (1 + SERVER_ERROR_WAITS_MS.length attempts): the run must stop. */
export class ServerErrorStopError extends Error {
  override name = "ServerErrorStopError";
  constructor(message: string, readonly status: number) {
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
  /** Jitter source for the 5xx waits, in [0, 1) (tests). Default Math.random. */
  random?: () => number;
  /** If the scope's lock is held by a dead pid, release it (logged: "stale lock from pid X released") instead of failing. Only run.ts sets it. */
  reclaimStaleLock?: boolean;
}

type QueryValue = string | number | boolean | undefined;

export class CgClient {
  readonly scope: BudgetScope;
  readonly dataDir: string;
  readonly ledgerPath: string;
  private readonly apiKey: string;
  private readonly store: BudgetStore;
  private readonly throttle: Throttle;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly logFn: (line: string) => void;
  private readonly timeoutMs: number;
  private readonly random: () => number;
  private consecutive429 = 0;

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error("COINGECKO_API_KEY is missing");
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.logFn = opts.log ?? ((l) => process.stderr.write(l + "\n"));
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.random = opts.random ?? Math.random;
    this.throttle = new Throttle(Math.ceil(60_000 / (opts.rpm ?? RPM)), this.now, this.sleep); // whole ms, rounded up: never above the limit
    this.store = new BudgetStore({
      scope: opts.scope ?? SPIKE_SCOPE, dataDir: opts.dataDir, secret: this.apiKey, now: this.now,
      reclaimStaleLock: opts.reclaimStaleLock, log: this.logFn, // the lock line holds a path and a pid, no secret
    });
    this.scope = this.store.scope;
    this.dataDir = this.store.dataDir;
    this.ledgerPath = this.store.ledgerPath;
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
    if (this.store.isClosed) throw new Error("client is closed");
    this.store.assertQuestion(question);
    const pathQuery = buildPathQuery(endpoint, query);

    let retries = 0; // 429 (short schedule)
    let serverErrors = 0; // 5xx, 408 and network errors (patient schedule)
    for (let attempt = 0; ; attempt++) {
      // Check + reserve happen in the same synchronous step: no await in between,
      // so concurrent calls cannot all pass the check against the same ledger sum.
      const release = this.store.reserve(question);
      let status = 0;
      let body = "";
      let retryAfterMs: number | undefined;
      try {
        await this.throttle.wait();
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
        this.store.append({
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
        const rawFile = this.store.saveRaw(question, pathQuery, body);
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

      const transient = status === 0 || status === 408 || status >= 500;
      if (!transient && status !== 429) {
        throw new HttpError(`HTTP ${status} on GET ${pathQuery}`, status, this.redact(truncate(body, 1000)));
      }
      if (transient) {
        const what = status === 0 ? "network error (status 0)" : `HTTP ${status}`;
        if (serverErrors === SERVER_ERROR_WAITS_MS.length) {
          throw new ServerErrorStopError(
            `GET ${pathQuery}: ${what}; ${serverErrors + 1} attempts failed (5xx, 408 or network error) ` +
              `(waits ${SERVER_ERROR_WAITS_MS.map((w) => w / 1000).join(" · ")} s ±${SERVER_ERROR_JITTER * 100} %); stopping`,
            status,
          );
        }
        const base = SERVER_ERROR_WAITS_MS[serverErrors++]!;
        const wait = Math.round(base * (1 - SERVER_ERROR_JITTER + 2 * SERVER_ERROR_JITTER * this.random()));
        this.log(`${what}: waiting ${(Math.max(wait, retryAfterMs ?? 0) / 1000).toFixed(1)} s before retry (transient ${serverErrors} of ${SERVER_ERROR_WAITS_MS.length})`);
        await this.sleep(Math.max(wait, retryAfterMs ?? 0));
        continue;
      }
      if (retries === MAX_RETRIES) {
        throw new Error(`GET ${pathQuery} failed after ${MAX_RETRIES} retries (last status ${status})`);
      }
      await this.sleep(retryAfterMs ?? 1000 * 2 ** retries++);
    }
  }

  /** Sum of the persistent ledger: total and per question. */
  usage(): { total: number; byQuestion: Record<string, number> } {
    return this.store.usage();
  }

  close(): void {
    this.store.close();
  }

  private log(line: string): void {
    this.logFn(this.redact(line));
  }

  private redact(s: string): string {
    return this.store.redact(s);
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
