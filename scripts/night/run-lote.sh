#!/usr/bin/env bash
# Night run of one lote (docs/night-runbook.md). Run it from WSL, in the repo root or anywhere:
#   scripts/night/run-lote.sh <lote> [run.ts args, e.g. --cohort 12-02]
# 1. Preflight: run.ts --dry-run --check-budget with the same args (0 calls). Prints the budget table (used / sub-budget / left)
#    and aborts if the pending calls of the worst scenario do not fit in what is left.
# 2. Starts a supervisor detached from the terminal (setsid + nohup), log in logs/night-<lote>-<ts>.log, and returns.
#    The supervisor runs run.ts and acts on its exit code: 0 → done; 3 (429) → wait 10 min and resume, at most 3 times;
#    5 (5xx, 408 or network error after cg.ts's patient retries) → wait 10 min and resume, at most 6 times (own counter);
#    2 (budget cap) and 1 (error: a real bug) → stop, no retry.
# 3. At the end: checks that the log has no API key and no Helius URL, and writes logs/night-<lote>-<ts>.status.
# Test hooks (env): NIGHT_ROOT (repo root), NIGHT_RUN (the run.ts command), NIGHT_WAIT_S (wait after a 429 or a 5),
# NIGHT_FOREGROUND=1 (supervise in this process), NIGHT_TS (timestamp of the file names).
set -uo pipefail

ROOT="${NIGHT_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
RUN="${NIGHT_RUN:-node --import tsx scripts/pipeline/run.ts}"
WAIT_S="${NIGHT_WAIT_S:-600}"
MAX_RETRIES=3
EXIT_RATE_LIMIT=3
MAX_SERVER_RETRIES=6
EXIT_SERVER_ERROR=5

utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# The log must never hold a key or the Helius URL. The key values are read from .env at run time and go from sed to grep through
# a pipe (process substitution, /dev/fd/N): never to a file, never into an argument (ps shows only the .env path and the sed/awk
# programs) and never printed. No `set -x` anywhere in this script.
key_values() { # stdout: COINGECKO_API_KEY / HELIUS_API_KEY values of .env, ≥ 8 chars each
  [[ -f "$ROOT/.env" ]] || return 0
  sed -n -E 's/^[[:space:]]*(export[[:space:]]+)?(COINGECKO_API_KEY|HELIUS_API_KEY)[[:space:]]*=[[:space:]]*["'"'"']?([^"'"'"'[:space:]#]+).*/\3/p' "$ROOT/.env" \
    | awk 'length($0) >= 8'
}
secrets_check() { # <log> → prints "clean" or "FOUND"
  local log="$1"
  # an empty pattern list (no .env, no key) matches nothing
  if grep -qiE 'api-key=|helius-rpc\.com|x-cg-pro-api-key:|x_cg_pro_api_key=' "$log" || grep -qF -f <(key_values) "$log"; then
    echo FOUND
  else
    echo clean
  fi
}

supervise() { # <lote> <ts> [run args...]; stdout/stderr already go to the log
  local lote="$1" ts="$2"; shift 2
  local log="$ROOT/logs/night-$lote-$ts.log" status="$ROOT/logs/night-$lote-$ts.status"
  local start code attempts=0 retries=0 server_retries=0
  start="$(utc)"
  cd "$ROOT" || exit 1
  while :; do
    attempts=$((attempts + 1))
    echo "[night $(utc)] attempt $attempts: $RUN --lote $lote $*"
    $RUN --lote "$lote" "$@"
    code=$?
    echo "[night $(utc)] run.ts exit $code"
    if [[ $code -eq $EXIT_RATE_LIMIT && $retries -lt $MAX_RETRIES ]]; then
      retries=$((retries + 1))
      echo "[night $(utc)] 429: waiting ${WAIT_S} s, then resuming (retry $retries of $MAX_RETRIES)"
      sleep "$WAIT_S"
      continue
    fi
    if [[ $code -eq $EXIT_SERVER_ERROR && $server_retries -lt $MAX_SERVER_RETRIES ]]; then
      server_retries=$((server_retries + 1))
      echo "[night $(utc)] exit 5 (5xx/408/network): waiting ${WAIT_S} s, then resuming (retry $server_retries of $MAX_SERVER_RETRIES)"
      sleep "$WAIT_S"
      continue
    fi
    break
  done
  local secrets
  secrets="$(secrets_check "$log")"
  echo "[night $(utc)] secrets check of the log: $secrets"
  {
    echo "lote=$lote"
    echo "args=$*"
    echo "exit_code=$code"
    echo "start=$start"
    echo "end=$(utc)"
    echo "attempts=$attempts"
    echo "secrets_check=$secrets"
    echo "log=logs/night-$lote-$ts.log"
  } > "$status.tmp" && mv "$status.tmp" "$status"
  return "$code"
}

if [[ "${1:-}" == "--supervise" ]]; then shift; supervise "$@"; exit $?; fi

lote="${1:-}"
[[ "$lote" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "usage: scripts/night/run-lote.sh <lote> [run.ts args]" >&2; exit 64; }
shift
cd "$ROOT" || exit 1
mkdir -p logs

echo "== preflight: $RUN --lote $lote $* --dry-run --check-budget (0 calls)"
$RUN --lote "$lote" "$@" --dry-run --check-budget
pre=$?
if [[ $pre -ne 0 ]]; then
  echo "ABORT: preflight exit $pre (4 = the pending calls do not fit in what is left of the budget). Nothing was started." >&2
  exit 65
fi

ts="${NIGHT_TS:-$(date -u +%Y%m%dT%H%M%SZ)}"
log="logs/night-$lote-$ts.log"
if [[ "${NIGHT_FOREGROUND:-0}" == "1" ]]; then
  "${BASH_SOURCE[0]}" --supervise "$lote" "$ts" "$@" > "$log" 2>&1 < /dev/null
  exit $?
fi
setsid nohup "${BASH_SOURCE[0]}" --supervise "$lote" "$ts" "$@" > "$log" 2>&1 < /dev/null &
echo "started: supervisor pid $!  ·  log $log  ·  status logs/night-$lote-$ts.status (written at the end)"
echo "follow it with: tail -f $log"
