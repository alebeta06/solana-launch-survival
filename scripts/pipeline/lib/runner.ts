// Concurrent, resumable executor for one pipeline stage.
// - K workers (default 3) pull pending tasks; every API call goes through ONE CgClient, so the client's global
//   throttle (cg.ts, RPM) and its budget reservation apply to all workers together.
// - A task's checkpoint line is written only after the task resolved, i.e. after the client wrote ledger + raw.
// - Stop conditions (no new task starts; in-flight tasks finish and write their lines; progress.json is written):
//     BudgetExceededError → exit 2 · RateLimitStopError (cg.ts: consecutive 429s) → exit 3 ·
//     ServerErrorStopError (cg.ts: 5xx/408/network error on every patient retry) → exit 5 · anything else → exit 1.
//   A non-retryable HTTP answer (HttpError: 400/404/422…) is NOT a stop: it is recorded as status "error" and skipped
//   on resume. AuthError (401/403) stops with exit 1.
import { BudgetExceededError, HttpError, RateLimitStopError, ServerErrorStopError } from "../../lib/cg.js";
import { Checkpoint, writeJsonAtomic, type CheckpointLine } from "./checkpoint.js";

/** 4 is taken by run.ts --dry-run --check-budget (EXIT_OVER_BUDGET). */
export const EXIT = { done: 0, error: 1, budget: 2, rateLimit: 3, serverError: 5 } as const;
export type StopReason = "done" | "error" | "budget" | "rate_limit" | "server_error";
const CODE: Record<StopReason, number> = { done: EXIT.done, error: EXIT.error, budget: EXIT.budget, rate_limit: EXIT.rateLimit, server_error: EXIT.serverError };

export interface Task<D extends Record<string, unknown> = Record<string, unknown>> {
  key: string;
  /** Performs the API call(s) and returns the fields to store in the checkpoint line. */
  run: () => Promise<D>;
}

export interface RunOptions {
  stage: string;
  tasks: readonly Task[];
  checkpoint: Checkpoint;
  progressFile: string;
  concurrency?: number;
  /** Ledger usage, for the progress file (CgClient.usage). */
  usage?: () => { total: number; byQuestion: Record<string, number> };
  now?: () => number;
  log?: (line: string) => void;
  /** Checked before each new task: true → stop like an error (exit 1, "interrupted"); in-flight tasks still finish. */
  cancelled?: () => boolean;
  /** Write progress.json every N finished tasks (and always at the end). */
  progressEvery?: number;
}

export interface RunResult {
  stage: string;
  reason: StopReason;
  exitCode: number;
  total: number;
  skipped: number; // already in the checkpoint at start
  ok: number; // finished in this run
  errors: number; // terminal HttpError lines written in this run
  stopMessage?: string;
}

export async function runStage(opts: RunOptions): Promise<RunResult> {
  const K = opts.concurrency ?? 3;
  if (!Number.isInteger(K) || K < 1) throw new Error(`concurrency must be a positive integer, got ${K}`);
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((l) => process.stderr.write(l + "\n"));
  const cp = opts.checkpoint;
  if (!cp.isLoaded) cp.load(); // a caller running many small stages keeps one loaded checkpoint

  const seen = new Set<string>();
  for (const t of opts.tasks) {
    if (seen.has(t.key)) throw new Error(`duplicate task key: ${t.key}`);
    seen.add(t.key);
  }
  const pending = opts.tasks.filter((t) => !cp.has(t.key));
  const res: RunResult = { stage: opts.stage, reason: "done", exitCode: 0, total: opts.tasks.length, skipped: opts.tasks.length - pending.length, ok: 0, errors: 0 };
  const startedAt = now();
  let stopping: StopReason | null = null;
  let next = 0;
  let inFlight = 0;

  const writeProgress = (status: string) =>
    writeJsonAtomic(opts.progressFile, {
      stage: opts.stage,
      status,
      total: res.total,
      done: res.skipped + res.ok + res.errors,
      ok_this_run: res.ok,
      errors_this_run: res.errors,
      in_flight: inFlight,
      ledger: opts.usage?.() ?? null,
      started_at: new Date(startedAt).toISOString(),
      updated_at: new Date(now()).toISOString(),
      stop_message: res.stopMessage ?? null,
    });

  const stop = (reason: StopReason, err: unknown) => {
    if (stopping) return; // keep the first cause
    stopping = reason;
    res.stopMessage = `${(err as Error)?.name ?? "Error"}: ${(err as Error)?.message ?? String(err)}`;
    log(`[${opts.stage}] stopping (${reason}): ${res.stopMessage}; waiting for ${inFlight - 1} call(s) in flight`);
  };

  const worker = async () => {
    while (!stopping && next < pending.length) {
      if (opts.cancelled?.()) { stop("error", new Error("interrupted (signal); in-flight calls finish, relaunch to resume")); break; }
      const task = pending[next++]!;
      inFlight++;
      try {
        const data = await task.run();
        cp.append({ ...data, key: task.key, status: "ok" } as CheckpointLine);
        res.ok++;
      } catch (err) {
        if (err instanceof HttpError) {
          cp.append({ key: task.key, status: "error", http_status: err.status, message: err.message });
          res.errors++;
        } else if (err instanceof BudgetExceededError) stop("budget", err);
        else if (err instanceof RateLimitStopError) stop("rate_limit", err);
        else if (err instanceof ServerErrorStopError) stop("server_error", err);
        else stop("error", err); // AuthError, exhausted retries, bugs
      } finally {
        inFlight--;
      }
      const finished = res.ok + res.errors;
      if (opts.progressEvery && finished % opts.progressEvery === 0) writeProgress("running");
    }
  };

  writeProgress("running");
  await Promise.all(Array.from({ length: Math.min(K, Math.max(pending.length, 1)) }, worker));
  res.reason = stopping ?? "done";
  res.exitCode = CODE[res.reason];
  writeProgress(res.reason);
  log(`[${opts.stage}] ${res.reason}: ${res.skipped} skipped, ${res.ok} ok, ${res.errors} terminal errors, of ${res.total}`);
  return res;
}
