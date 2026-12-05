#!/usr/bin/env bash
# Run this from the repository, e.g. bash benchmark-kit/run_stage.sh 100
# API, Vite and ONE hybrid simulator must already be running on this Mac.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"
USERS="${1:-100}"
case "$USERS" in 100|250|500|750|1000) ;; *) echo 'Choose 100, 250, 500, 750 or 1000.' >&2; exit 2;; esac
cd "$REPO"
BROWSER=''
RESOURCES=''
cleanup(){
 code=$?
 if [ "$code" -ne 0 ]; then
  test -z "$BROWSER" || kill "$BROWSER" 2>/dev/null || true
  test -z "$RESOURCES" || kill "$RESOURCES" 2>/dev/null || true
 fi
}
trap cleanup EXIT
OUT="$ROOT/results/$USERS"; mkdir -p "$OUT"
curl --fail --silent --show-error http://127.0.0.1:3001/api/health > "$OUT/health.json"
curl --fail --silent --show-error http://127.0.0.1:3001/api/live-status > "$OUT/source-status.json"
python3 - "$OUT/health.json" <<'PY'
import json,sys
x=json.load(open(sys.argv[1]));assert x.get('ok') is True, x
print('API health:',x)
PY
python3 - "$OUT/source-status.json" <<'PY'
import json,sys
x=json.load(open(sys.argv[1]));p=x.get('producer') or {}
print('Simulator source:',p.get('name'),'interval:',p.get('release_interval_seconds'),'channels:',x.get('received_points'))
if p.get('name')!='calibrated_hybrid_v1' or p.get('release_interval_seconds')!=1 or x.get('received_points')!=18:
 raise SystemExit('PRE-FLIGHT FAILED: need exactly one live calibrated hybrid publisher at 1-second interval and all 18 sensor channels.')
PY
{
  date -u '+utc=%Y-%m-%dT%H:%M:%SZ'
  printf 'branch='; git branch --show-current
  printf 'commit='; git rev-parse HEAD
  printf 'node='; node --version
  printf 'python='; python3 --version
  printf 'macOS='; sw_vers -productVersion 2>/dev/null || true
  printf 'architecture='; uname -m
  printf 'memory_bytes='; sysctl -n hw.memsize 2>/dev/null || true
  printf 'file_descriptor_limit='; ulimit -n
} > "$OUT/environment.txt"
if ! test -d node_modules/playwright; then
 echo 'Playwright missing. Install at repository root: npm install --no-save --package-lock=false playwright' >&2
 echo 'Full benchmark requires Chrome + WebGL; aborting to avoid presenting partial data as complete.' >&2
 exit 2
fi
printf '\nStarting actual graphical Chrome measurement (do not minimize window).\n'
node "$ROOT/browser_perf.mjs" --base http://127.0.0.1:5173 --reloads 1 --duration 140 --reset-latency true --out "$OUT/browser.json" > "$OUT/browser.log" 2>&1 & BROWSER=$!
# Give Chrome time to load the actual BIM and reset source-to-browser latency.
sleep 15
if ! kill -0 "$BROWSER" 2>/dev/null; then
 cat "$OUT/browser.log";echo 'Browser failed; stopping.' >&2; exit 2
fi
node "$ROOT/resources.mjs" --seconds 135 --every 2 --out "$OUT/resources.csv" > "$OUT/resources.log" 2>&1 & RESOURCES=$!
node "$ROOT/sse_users.mjs" --users "$USERS" --ramp 20 --warmup 5 --duration 90 --out "$OUT/sse.json" 2>&1 | tee "$OUT/sse.log"
wait "$BROWSER" || { cat "$OUT/browser.log";echo 'Real browser test failed.' >&2;exit 1; }
wait "$RESOURCES" || { echo 'Resource logging failed.' >&2;exit 1; }
if ! test -s "$OUT/latency.json"; then echo "No browser-ack latency snapshot captured while browser was open" >&2;exit 1; fi
python3 "$ROOT/make_report.py" --results "$ROOT/results"
echo "Finished $USERS protocol sessions + one Chrome validation session. Evidence: $OUT"
echo "Full report: $ROOT/results/FINAL_REPORT.md"
