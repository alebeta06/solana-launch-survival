#!/usr/bin/env bash
# Morning check of a night run (docs/night-runbook.md), 0 calls:
#   scripts/night/morning-check.sh <lote>
# OK only if: the last logs/night-<lote>-*.status says exit 0 with a clean secrets check, AND run.ts --dry-run (same args)
# reports 0 pending calls. Prints the pipeline ledger summary and a reminder to compare it with /key (not called here).
# Test hooks (env): NIGHT_ROOT, NIGHT_RUN, NIGHT_LEDGER.
set -uo pipefail

ROOT="${NIGHT_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
RUN="${NIGHT_RUN:-node --import tsx scripts/pipeline/run.ts}"
LEDGER="${NIGHT_LEDGER:-$ROOT/data/raw/pipeline/ledger.jsonl}"
lote="${1:-}"
[[ "$lote" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "usage: scripts/night/morning-check.sh <lote>" >&2; exit 64; }
cd "$ROOT" || exit 1

fail=()
status="$(ls -1 logs/night-"$lote"-*.status 2>/dev/null | sort | tail -n 1)"
args=""
if [[ -z "$status" ]]; then
  fail+=("no logs/night-$lote-*.status (the run did not finish, or never started: look at the last logs/night-$lote-*.log)")
else
  echo "== $status"
  cat "$status"
  get() { sed -n "s/^$1=//p" "$status"; }
  args="$(get args)"
  [[ "$(get exit_code)" == "0" ]] || fail+=("exit_code=$(get exit_code) (2 = budget cap, 1 = error, 3 = 429 after 3 retries, 5 = 5xx/408/network error after 6 retries)")
  [[ "$(get secrets_check)" == "clean" ]] || fail+=("secrets_check=$(get secrets_check): the log holds a key or the Helius URL; do not share it")
fi

echo
echo "== pending calls: $RUN --lote $lote $args --dry-run (0 calls)"
# shellcheck disable=SC2086 # args are run.ts flags as written in the status file
out="$($RUN --lote "$lote" $args --dry-run 2>&1)"
echo "$out" | grep -v '^plan-json:'
pending="$(echo "$out" | sed -n 's/^plan-json: //p' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).pending)}catch{console.log("?")}})')"
[[ "$pending" == "0" ]] || fail+=("pending calls: $pending (expected 0)")

echo
echo "== pipeline ledger: $LEDGER"
if [[ -f "$LEDGER" ]]; then
  node -e '
    const fs = require("fs"); const by = {}, st = {}; let n = 0, last = "";
    for (const l of fs.readFileSync(process.argv[1], "utf8").split("\n")) { if (!l.trim()) continue; const j = JSON.parse(l);
      n++; by[j.question] = (by[j.question] ?? 0) + 1; st[j.status] = (st[j.status] ?? 0) + 1; last = j.ts; }
    console.log(`calls ${n} · last ${last}`); console.log(`by question ${JSON.stringify(by)}`); console.log(`by HTTP status ${JSON.stringify(st)}`);' "$LEDGER"
else
  fail+=("no ledger at $LEDGER")
fi
echo
echo "REMINDER: compare the ledger total with the credits used in /key (run it yourself; this script makes no call)."
echo
if [[ ${#fail[@]} -eq 0 ]]; then
  echo "RESULT: OK (lote $lote)"
  exit 0
fi
echo "RESULT: FALLO (lote $lote)"
for f in "${fail[@]}"; do echo "  - $f"; done
exit 1
