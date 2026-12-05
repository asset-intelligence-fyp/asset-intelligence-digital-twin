#!/usr/bin/env bash
# Extra profile: F5/full-page reload and xeokit model readiness while virtual users stay connected.
# Results DO NOT count as a clean source-to-browser latency acceptance run.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"; cd "$ROOT/.."
USERS="${1:-1000}"
case "$USERS" in 100|250|500|750|1000) ;; *) echo 'Choose 100 250 500 750 or 1000' >&2;exit 2;; esac
OUT="$ROOT/results/reload_stress_$USERS";mkdir -p "$OUT"
SSE='';RES='';cleanup(){ code=$?;if [ "$code" -ne 0 ];then test -z "$SSE"||kill "$SSE" 2>/dev/null||true;test -z "$RES"||kill "$RES" 2>/dev/null||true;fi;};trap cleanup EXIT
node "$ROOT/sse_users.mjs" --users "$USERS" --ramp 20 --warmup 5 --duration 180 --out "$OUT/sse.json" > "$OUT/sse.log" 2>&1 & SSE=$!
node "$ROOT/resources.mjs" --seconds 210 --every 2 --out "$OUT/resources.csv" > "$OUT/resources.log" 2>&1 & RES=$!
sleep 35
if ! kill -0 "$SSE" 2>/dev/null; then echo 'SSE load generator stopped unexpectedly';cat "$OUT/sse.log";exit 2;fi
node "$ROOT/browser_perf.mjs" --base http://127.0.0.1:5173 --reloads 5 --duration 60 --out "$OUT/browser_reload_under_load.json" 2>&1 | tee "$OUT/browser_reload_under_load.log"
wait "$SSE";wait "$RES"
echo "Page reload under load collected at $OUT; do not use this interrupted-browser run as clean <=5s acceptance evidence."
