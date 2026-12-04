// Budgeted Helius JSON-RPC client (Solana mainnet), for the contrast of CoinGecko data with the chain.
//
// Safety rules (see CLAUDE.md):
// - The Helius URL carries the key in its query (?api-key=). That URL is NEVER logged, stored, printed or put in an
//   error: it only exists inside the fetch call. Logs, ledger and raw files record the JSON-RPC method and params only.
// - Everything the client writes or logs is redacted (the key → [REDACTED]), like cg.ts.
// - Every attempt (retries included) is a call: appended to the scope's ledger and checked against the cap and the
//   per-question sub-budget BEFORE it is sent (budget.ts, scope "rpc").
// - 5 requests/s; at most 3 retries with backoff; 401/403 stop at once; more than 3 consecutive 429 stop the run.
// - JSON-RPC errors (`error` field) are recorded in the ledger with code and message, and thrown as RpcError.

import path from "node:path";
import { config as loadDotenv } from "dotenv";
import {
  REPO_ROOT, BudgetStore, Throttle, AuthError, RateLimitStopError, parseRetryAfter, truncate,
  type BudgetScope, type BaseEntry,
} from "./budget.js";

const ENDPOINT = "https://mainnet.helius-rpc.com/"; // + ?api-key=<key>, built only inside send()
export const RPC_TOTAL_CAP = 5000;
export const RPC_SUB_BUDGETS = { contrast: 3000, meta: 50 } as const;
export type RpcQuestion = keyof typeof RPC_SUB_BUDGETS;
export const RPC_SCOPE: BudgetScope = Object.freeze({
  name: "rpc",
  ledgerPath: path.join(REPO_ROOT, "data/raw/rpc/ledger.jsonl"),
  totalCap: RPC_TOTAL_CAP,
  subBudgets: RPC_SUB_BUDGETS,
});
export const RPS = 5;
export const MAX_RETRIES = 3;
export const MAX_CONSECUTIVE_429 = 3;

/** JSON-RPC or non-retryable HTTP error. `rpcMessage` is already redacted; the URL is never included. */
export class RpcError extends Error {
  constructor(message: string, readonly status: number, readonly code: number | null, readonly rpcMessage: string) {
    super(message);
  }
}

export interface RpcLedgerEntry extends BaseEntry {
  method: "POST";
  rpc_method: string;
  params: unknown[];
  bytes: number;
  rpc_error?: { code: number | null; message: string };
}

export interface HeliusOptions {
  apiKey: string;
  scope?: BudgetScope;
  dataDir?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
  rps?: number;
  timeoutMs?: number;
}

export class HeliusClient {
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
  private consecutive429 = 0;
  private id = 0;

  constructor(opts: HeliusOptions) {
    if (!opts.apiKey) throw new Error("HELIUS_API_KEY is missing");
    // The key goes in a URL: refuse anything that would be percent-encoded (redaction matches the raw key only).
    if (encodeURIComponent(opts.apiKey) !== opts.apiKey) throw new Error("HELIUS_API_KEY has unexpected characters");
    this.apiKey = opts.apiKey;
    const now = (this.now = opts.now ?? Date.now);
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.logFn = opts.log ?? ((l) => process.stderr.write(l + "\n"));
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.throttle = new Throttle(1000 / (opts.rps ?? RPS), now, this.sleep);
    this.store = new BudgetStore({ scope: opts.scope ?? RPC_SCOPE, dataDir: opts.dataDir, secret: this.apiKey, now });
    this.scope = this.store.scope;
    this.dataDir = this.store.dataDir;
    this.ledgerPath = this.store.ledgerPath;
  }

  async call<T = unknown>(method: string, params: unknown[], question: RpcQuestion): Promise<T> {
    return (await this.callWithEvidence<T>(method, params, question)).result;
  }

  /** Like call(), plus the request description (method + params, no URL) and the raw file that backs the result. */
  async callWithEvidence<T = unknown>(
    method: string,
    params: unknown[],
    question: RpcQuestion,
  ): Promise<{ result: T; request: string; rawFile: string }> {
    if (this.store.isClosed) throw new Error("client is closed");
    this.store.assertQuestion(question);
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(method)) throw new Error(`invalid JSON-RPC method: ${method}`);
    const request = `${method} ${JSON.stringify(params)}`;
    const body = JSON.stringify({ jsonrpc: "2.0", id: String(++this.id), method, params });

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const release = this.store.reserve(question); // check + reserve in one synchronous step
      let status = 0;
      let text = "";
      let retryAfterMs: number | undefined;
      try {
        await this.throttle.wait();
        this.log(`POST ${truncate(request, 300)} [${question}]${attempt ? ` retry ${attempt}` : ""}`);
        const res = await this.fetchImpl(`${ENDPOINT}?api-key=${this.apiKey}`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        status = res.status;
        text = await res.text();
        retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
      } catch (err) {
        // Only name + message, redacted: never the cause (it can carry the request URL).
        this.log(`network error on POST ${truncate(request, 300)}: ${(err as Error).name}: ${(err as Error).message}`);
      }
      const rpcErr = parseRpcError(text);
      const entry: RpcLedgerEntry = {
        ts: new Date(this.now()).toISOString(), method: "POST", rpc_method: method, params, status,
        bytes: Buffer.byteLength(text), question,
      };
      if (rpcErr) entry.rpc_error = { code: rpcErr.code, message: truncate(rpcErr.message, 500) };
      try {
        this.store.append(entry);
      } finally {
        release(); // the call is now counted by the ledger itself
      }

      if (status >= 200 && status < 300) {
        this.consecutive429 = 0;
        if (rpcErr) {
          const msg = this.redact(rpcErr.message);
          this.log(`JSON-RPC error ${rpcErr.code} on ${truncate(request, 300)}: ${truncate(msg, 500)}`);
          throw new RpcError(`JSON-RPC error ${rpcErr.code} on ${method}: ${truncate(msg, 500)}`, status, rpcErr.code, msg);
        }
        const rawFile = this.store.saveRaw(question, `${method}_${typeof params[0] === "string" ? params[0] : ""}`, text);
        return { result: (JSON.parse(text) as { result: T }).result, request, rawFile };
      }

      if (status !== 0) this.log(`HTTP ${status} on POST ${truncate(request, 300)}: ${truncate(this.redact(text), 1000)}`);
      if (status === 401 || status === 403) {
        throw new AuthError(`HTTP ${status} on ${method}; stopping, no retries`);
      }
      if (status === 429) {
        this.consecutive429++;
        if (this.consecutive429 > MAX_CONSECUTIVE_429) {
          throw new RateLimitStopError(`${this.consecutive429} consecutive 429 responses; stopping`);
        }
      } else {
        this.consecutive429 = 0;
      }
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable) {
        const msg = this.redact(rpcErr?.message ?? truncate(text, 500));
        throw new RpcError(`HTTP ${status} on ${method}: ${truncate(msg, 500)}`, status, rpcErr?.code ?? null, msg);
      }
      if (attempt === MAX_RETRIES) {
        throw new Error(`${method} failed after ${MAX_RETRIES} retries (last status ${status})`);
      }
      await this.sleep(retryAfterMs ?? 1000 * 2 ** attempt);
    }
    throw new Error("unreachable");
  }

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

/** Client configured from .env (HELIUS_API_KEY loaded by dotenv into a private object, not process.env). */
export function createHeliusClient(opts: Omit<HeliusOptions, "apiKey"> = {}): HeliusClient {
  const env: Record<string, string> = {};
  loadDotenv({ path: path.join(REPO_ROOT, ".env"), quiet: true, processEnv: env });
  return new HeliusClient({ ...opts, apiKey: env.HELIUS_API_KEY ?? "" });
}

function parseRpcError(text: string): { code: number | null; message: string } | null {
  try {
    const j = JSON.parse(text) as { error?: { code?: unknown; message?: unknown } };
    if (!j || typeof j !== "object" || !j.error) return null;
    return { code: typeof j.error.code === "number" ? j.error.code : null, message: String(j.error.message ?? "") };
  } catch {
    return null;
  }
}
