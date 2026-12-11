// scripts/night/*.sh with a simulated run.ts (no network, no real ledger): retry logic, preflight, status, secrets check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXIT_OVER_BUDGET } from "../scripts/pipeline/run.js";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUN_LOTE = path.join(REPO, "scripts/night/run-lote.sh"), MORNING = path.join(REPO, "scripts/night/morning-check.sh");

/**
 * Fake run.ts: a dry-run prints a plan-json (pending from FAKE_PENDING) and exits FAKE_PRE; a real run pops the next exit code
 * from codes.txt, logs one line per call to calls.txt and prints FAKE_PRINT (to test the secrets check).
 */
function sandbox(codes: number[], o: { pre?: number; pending?: number; print?: string; env?: string; extraEnv?: Record<string, string> } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "night-test-"));
  fs.writeFileSync(path.join(root, "codes.txt"), codes.join("\n") + "\n");
  const fake = path.join(root, "fake-run.sh");
  fs.writeFileSync(fake, `#!/usr/bin/env bash
cd "${root}"
if [[ " $* " == *" --dry-run "* ]]; then echo "plan-json: {\\"pending\\":${o.pending ?? 100},\\"fits\\":true}"; exit ${o.pre ?? 0}; fi
echo "$*" >> calls.txt
echo "${o.print ?? "progress line"}"
code="$(head -n 1 codes.txt)"; tail -n +2 codes.txt > codes.tmp; mv codes.tmp codes.txt
exit "\${code:-1}"
`);
  fs.chmodSync(fake, 0o755);
  if (o.env !== undefined) fs.writeFileSync(path.join(root, ".env"), o.env);
  const env = { ...process.env, NIGHT_ROOT: root, NIGHT_RUN: fake, NIGHT_WAIT_S: "0", NIGHT_FOREGROUND: "1", NIGHT_TS: "T", ...o.extraEnv };
  const run = (...args: string[]) => spawnSync("bash", [RUN_LOTE, ...args], { env, encoding: "utf8" });
  const morning = (lote: string, extra: Record<string, string> = {}) => spawnSync("bash", [MORNING, lote], { env: { ...env, ...extra }, encoding: "utf8" });
  const status = (lote = "1") => Object.fromEntries(fs.readFileSync(path.join(root, `logs/night-${lote}-T.status`), "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
  const calls = () => (fs.existsSync(path.join(root, "calls.txt")) ? fs.readFileSync(path.join(root, "calls.txt"), "utf8").trim().split("\n") : []);
  const log = (lote = "1") => fs.readFileSync(path.join(root, `logs/night-${lote}-T.log`), "utf8");
  return { root, run, morning, status, calls, log, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const cases: [string, number[], number, number][] = [
  ["3, 3, 0 → resumes twice after the 429s and ends 0", [3, 3, 0], 0, 3],
  ["2 (budget cap) → stops, no retry", [2, 0], 2, 1],
  ["1 (error) → stops, no retry", [1, 0], 1, 1],
  ["3, 3, 3, 3 → three retries at most, ends 3", [3, 3, 3, 3, 0], 3, 4],
  ["5, 5, 0 → resumes twice after the 5xx stops and ends 0", [5, 5, 0], 0, 3],
  ["5 ×7 → six retries at most, ends 5", [5, 5, 5, 5, 5, 5, 5, 0], 5, 7],
  ["5 and 3 keep separate counters: 3, 5 ×6, 3, 0 → ends 0", [3, 5, 5, 5, 5, 5, 5, 3, 0], 0, 9],
  ["5 then 1 → the 1 still stops, no retry", [5, 1, 0], 1, 2],
];
for (const [name, codes, exit, attempts] of cases) {
  test(`run-lote: ${name}`, () => {
    const s = sandbox(codes);
    try {
      const r = s.run("1", "--cohort", "12-02");
      assert.equal(r.status, exit, r.stdout + r.stderr);
      const st = s.status();
      assert.equal(st.exit_code, String(exit));
      assert.equal(st.attempts, String(attempts));
      assert.equal(st.args, "--cohort 12-02");
      assert.equal(st.secrets_check, "clean");
      assert.match(st.start!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      assert.match(st.end!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      assert.equal(s.calls().length, attempts);
      assert.ok(s.calls().every((c) => c === "--lote 1 --cohort 12-02"), "every attempt with the same args");
    } finally { s.done(); }
  });
}

test("run-lote: preflight over budget (exit 4) → aborts, run.ts never started, no status", () => {
  const s = sandbox([0], { pre: EXIT_OVER_BUDGET });
  try {
    const r = s.run("1");
    assert.equal(r.status, 65);
    assert.match(r.stderr, /ABORT: preflight exit 4/);
    assert.deepEqual(s.calls(), []);
    assert.equal(fs.existsSync(path.join(s.root, "logs/night-1-T.status")), false);
  } finally { s.done(); }
});

test("run-lote: a key from .env or a Helius URL in the log → secrets_check FOUND (the key itself is never printed by the check)", () => {
  const KEY = "CG-fakefakefake123";
  for (const [print, env] of [[`header ${KEY}`, `COINGECKO_API_KEY="${KEY}"\n`], ["GET https://mainnet.helius-rpc.com/?api-key=xyz", ""]] as const) {
    const s = sandbox([0], { print, env });
    try {
      s.run("1");
      assert.equal(s.status().secrets_check, "FOUND");
      assert.equal(s.log().split(KEY).length - 1, print.includes(KEY) ? 1 : 0, "only run.ts's own line has it");
    } finally { s.done(); }
  }
});

test("morning-check: OK only with exit 0, clean log and 0 pending; FALLO otherwise, with the reason", () => {
  const ledger = (root: string) => { const f = path.join(root, "ledger.jsonl"); fs.writeFileSync(f, '{"ts":"2026-12-11T05:00:00Z","question":"ohlcv","status":200}\n'); return { NIGHT_LEDGER: f }; };
  const ok = sandbox([0], { pending: 0 });
  try {
    ok.run("1");
    const r = ok.morning("1", ledger(ok.root));
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /RESULT: OK/);
    assert.match(r.stdout, /calls 1/);
    assert.match(r.stdout, /\/key/);
  } finally { ok.done(); }
  const pending = sandbox([0], { pending: 12 });
  try {
    pending.run("1");
    const r = pending.morning("1", ledger(pending.root));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /RESULT: FALLO[\s\S]*pending calls: 12/);
  } finally { pending.done(); }
  const budget = sandbox([2], { pending: 0 });
  try {
    budget.run("1");
    const r = budget.morning("1", ledger(budget.root));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /RESULT: FALLO[\s\S]*exit_code=2/);
  } finally { budget.done(); }
  const none = sandbox([], { pending: 0 });
  try {
    const r = none.morning("1", ledger(none.root));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /no logs\/night-1-\*\.status/);
  } finally { none.done(); }
});

// ---- the keys of .env: never in a file, never in an argument ----------------------------------------------------
const KEY = "CG-fakefakefake123", HKEY = "helius0fake0key0value";

test("secrets_check: after failed runs (error, budget cap, preflight abort, key found) no temporary file is left", () => {
  for (const [codes, pre, print] of [[[1], 0, "x"], [[2], 0, "x"], [[0], EXIT_OVER_BUDGET, "x"], [[0], 0, `leak ${KEY}`]] as const) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "night-tmpdir-"));
    const s = sandbox([...codes], { pre, print, env: `COINGECKO_API_KEY=${KEY}\nHELIUS_API_KEY=${HKEY}\n`, extraEnv: { TMPDIR: tmp } });
    try {
      s.run("1");
      assert.deepEqual(fs.readdirSync(tmp), [], `temporary files left after codes ${codes} / preflight ${pre}`);
      assert.deepEqual(fs.readdirSync(path.join(s.root, "logs")).filter((f) => f.endsWith(".tmp")), []);
    } finally { s.done(); fs.rmSync(tmp, { recursive: true, force: true }); }
  }
});

test("secrets_check: the key values never appear in the arguments of grep, sed or awk (what ps would show)", () => {
  const shims = fs.mkdtempSync(path.join(os.tmpdir(), "night-shims-"));
  const argvLog = path.join(shims, "argv.txt");
  for (const tool of ["grep", "sed", "awk"]) {
    const real = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    fs.writeFileSync(path.join(shims, tool), `#!/usr/bin/env bash\nprintf '%s\\n' "${tool} $*" >> "${argvLog}"\nexec ${real} "$@"\n`);
    fs.chmodSync(path.join(shims, tool), 0o755);
  }
  const s = sandbox([0], { print: `leak ${KEY}`, env: `COINGECKO_API_KEY="${KEY}"\nHELIUS_API_KEY=${HKEY}\n`, extraEnv: { PATH: `${shims}:${process.env.PATH}` } });
  try {
    s.run("1");
    assert.equal(s.status().secrets_check, "FOUND", "the check still sees the key");
    const argv = fs.readFileSync(argvLog, "utf8");
    assert.match(argv, /^grep -qF -f \/dev\/fd\/\d+ /m, "the keys reach grep through a pipe");
    assert.ok(!argv.includes(KEY) && !argv.includes(HKEY), "a key value in an argument");
  } finally { s.done(); fs.rmSync(shims, { recursive: true, force: true }); }
});

test("run-lote.sh / morning-check.sh: no xtrace and no temporary file anywhere", () => {
  for (const f of [RUN_LOTE, MORNING]) {
    const src = fs.readFileSync(f, "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    assert.doesNotMatch(src, /set\s+-[a-z]*x|set\s+-o\s+xtrace|bash\s+-x|mktemp/, f);
  }
});
