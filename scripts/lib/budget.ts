// Shared budget machinery for the API clients (cg.ts = CoinGecko, helius.ts = Helius RPC).
// A SCOPE has its own ledger (append-only JSONL, one line per attempt), total cap and per-question sub-budgets.
// The lock and the raw files live in the ledger's folder, so they are per scope too.
// Everything this module writes or logs goes through `redact` (the caller's secret is replaced by [REDACTED]).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface BudgetScope {
  name: string;
  ledgerPath: string;
  totalCap: number;
  subBudgets: Readonly<Record<string, number>>;
}

export class BudgetExceededError extends Error {}
export class AuthError extends Error {}
export class RateLimitStopError extends Error {}
export class LockError extends Error {}

/** One ledger line. Every client adds its own fields (never auth). */
export interface BaseEntry {
  ts: string;
  status: number; // 0 = network error / timeout
  question: string;
}

export interface BudgetStoreOptions {
  scope: BudgetScope;
  /** Relocates the scope's ledger, lock and raw files to this folder (tests). Default: the ledger's folder. */
  dataDir?: string;
  /** The secret to redact from everything written. */
  secret: string;
  now: () => number;
  /** If the lock is held by a dead pid, release it and take it (logged through `log`). Default false: fail as always. */
  reclaimStaleLock?: boolean;
  log?: (line: string) => void;
}

/** Ledger + budget reservation + lock + raw files for one scope. */
export class BudgetStore {
  readonly scope: BudgetScope;
  readonly dataDir: string;
  readonly ledgerPath: string;
  private readonly lockPath: string;
  private readonly secret: string;
  private readonly now: () => number;
  private readonly reclaimStaleLock: boolean;
  private readonly log: (line: string) => void;
  // Calls reserved but not yet written to the ledger (in flight in this process).
  private pendingTotal = 0;
  private readonly pending = new Map<string, number>();
  private rawSeq = 0;
  private closed = false;
  private readonly onExit = () => this.close();

  constructor(opts: BudgetStoreOptions) {
    if (!opts.secret) throw new Error("secret is required (it is what gets redacted)");
    this.scope = opts.scope;
    this.secret = opts.secret;
    this.now = opts.now;
    this.reclaimStaleLock = opts.reclaimStaleLock ?? false;
    this.log = opts.log ?? ((l) => process.stderr.write(l + "\n"));
    this.dataDir = opts.dataDir ?? path.dirname(this.scope.ledgerPath);
    this.ledgerPath = opts.dataDir ? path.join(opts.dataDir, "ledger.jsonl") : this.scope.ledgerPath;
    this.lockPath = path.join(path.dirname(this.ledgerPath), ".lock"); // one lock per ledger = per scope
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(path.dirname(this.ledgerPath), { recursive: true });
    this.acquireLock();
    process.once("exit", this.onExit);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  assertQuestion(question: string): void {
    if (!Object.hasOwn(this.scope.subBudgets, question))
      throw new Error(`unknown question for scope '${this.scope.name}': ${question}`);
  }

  /** Sum of the persistent ledger: total and per question. */
  usage(): { total: number; byQuestion: Record<string, number> } {
    const byQuestion: Record<string, number> = {};
    let total = 0;
    if (fs.existsSync(this.ledgerPath)) {
      for (const line of fs.readFileSync(this.ledgerPath, "utf8").split("\n")) {
        if (!line.trim()) continue;
        const e = JSON.parse(line) as BaseEntry;
        total++;
        byQuestion[e.question] = (byQuestion[e.question] ?? 0) + 1;
      }
    }
    return { total, byQuestion };
  }

  /** Synchronously checks ledger + in-flight reservations and reserves one call. Returns the release function. */
  reserve(question: string): () => void {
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

  append<E extends BaseEntry>(entry: E): void {
    fs.appendFileSync(this.ledgerPath, this.redact(JSON.stringify(entry)) + "\n");
  }

  /** Saves a response body (redacted) under <dataDir>/<question>/ and returns its repo-relative path. */
  saveRaw(question: string, label: string, body: string): string {
    const dir = path.join(this.dataDir, question);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, "-");
    const slug = label.replace(/^\//, "").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 120);
    const seq = String(++this.rawSeq).padStart(4, "0"); // same-ms concurrent calls must not overwrite
    const file = path.join(dir, `${stamp}_${seq}_${slug}.json`);
    fs.writeFileSync(file, this.redact(body));
    return path.relative(REPO_ROOT, file);
  }

  redact(s: string): string {
    return s.split(this.secret).join("[REDACTED]");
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

  // Atomic create: open(O_CREAT|O_EXCL) via flag "wx"; exactly one process wins.
  // A stale lock (dead owner) is removed only with reclaimStaleLock, and only under a second atomic lock
  // (<lock>.reclaim): a bare "check pid, then delete, then create" would let two reclaimers both delete — the second one
  // deleting the lock the first had just taken. Under the guard, the pid is read again right before the unlink; the only
  // process that can replace a lock held by a dead pid is another reclaimer, and there is at most one. The final create
  // is the same atomic "wx": a plain acquirer that slips in between unlink and create wins, and the reclaimer gets LockError.
  private acquireLock(): void {
    let fd = this.tryCreateLock();
    if (fd === undefined) {
      const pid = readLockPid(this.lockPath);
      const alive = pid !== undefined && isAlive(pid);
      if (this.reclaimStaleLock && pid !== undefined && !alive && this.releaseStale(pid)) {
        this.log(`stale lock from pid ${pid} released (${this.lockPath})`);
        fd = this.tryCreateLock();
      }
      if (fd === undefined) {
        const now = readLockPid(this.lockPath);
        const state = now === undefined ? "unreadable" : isAlive(now) ? "alive" : "dead (stale lock)";
        throw new LockError(
          `lock ${this.lockPath} is held by pid ${now ?? "?"} [${state}]; ` +
            `if no ${this.scope.name} process is running, delete the lock file by hand`,
        );
      }
    }
    try {
      fs.writeSync(fd, String(process.pid));
    } finally {
      fs.closeSync(fd);
    }
  }

  /** fd of the newly created lock, or undefined if it already exists. */
  private tryCreateLock(): number | undefined {
    try {
      return fs.openSync(this.lockPath, "wx");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      return undefined;
    }
  }

  /** Deletes the lock if it still holds `deadPid`, under the <lock>.reclaim guard. false = someone else is on it. */
  private releaseStale(deadPid: number): boolean {
    const guard = `${this.lockPath}.reclaim`;
    let gfd: number;
    try {
      gfd = fs.openSync(guard, "wx");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      return false;
    }
    try {
      if (readLockPid(this.lockPath) !== deadPid) return false;
      fs.unlinkSync(this.lockPath);
      return true;
    } finally {
      fs.closeSync(gfd);
      fs.unlinkSync(guard);
    }
  }
}

/** Spaces sends at least `minIntervalMs` apart. Slots are claimed synchronously, so concurrent callers queue up. */
export class Throttle {
  private nextSlotAt = -Infinity;
  constructor(
    private readonly minIntervalMs: number,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  async wait(): Promise<void> {
    const now = this.now();
    const sendAt = Math.max(now, this.nextSlotAt);
    this.nextSlotAt = sendAt + this.minIntervalMs; // claimed before awaiting
    if (sendAt > now) await this.sleep(sendAt - now);
  }
}

export function parseRetryAfter(v: string | null): number | undefined {
  if (!v) return undefined;
  const secs = Number(v);
  return Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 120) * 1000 : undefined;
}

export function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + `…(+${s.length - n} chars)` : s;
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
