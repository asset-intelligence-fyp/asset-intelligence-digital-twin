#!/usr/bin/env bash
# E9 Hybrid model-comparison experiment. Runs SEQUENTIALLY on the Mac.
set -euo pipefail
N="${1:-1}"
if ! [[ "$N" =~ ^[1-9][0-9]*$ ]]; then echo "Usage: bash run_e9_matrix.sh [number-of-cases]"; exit 1; fi
if [[ ! -f evaluation/E7_frozen_manifest.json || ! -f data/building.duckdb ]]; then
  echo 'Run from tyra_agentic_rag_m1 with E7 manifest and data/building.duckdb.'; exit 1
fi
export DB_PATH="$PWD/data/building.duckdb"
export NUM_CTX="${NUM_CTX:-4096}"

run() {
  local model="$1" variant="$2" runner="$3" screening_file="${4:-}"
  local suffix="${model//[:.]/_}"
  export OLLAMA_MODEL="$model"
  local args=(--manifest evaluation/E7_frozen_manifest.json --case-limit "$N" --max-rounds 2
      --out-dir "results/${variant}_${suffix}_n${N}_cases"
      --combined "results/${variant}_${suffix}_n${N}.jsonl")
  if [[ -n "$screening_file" ]]; then args+=(--screening-file "$screening_file"); fi
  echo "=== $variant / $model / $N case(s) ==="
  python "$runner" "${args[@]}"
}

# Save Qwen 1.7B baseline: for a single case reuse the user's previous pilot.
if [[ "$N" -eq 1 && -f results/e8a_q1_pilot.jsonl ]]; then
  baseline17='results/e8a_q1_pilot.jsonl'
  echo 'Using original E8-A Qwen 1.7B pilot for matched screening.'
else
  run qwen3:1.7b e8a_original run_e8a_test_manifest.py
  baseline17="results/e8a_original_qwen3_1_7b_n${N}.jsonl"
fi
# Existing E8-A records are the intended label-free screening cache.
run qwen3:1.7b e9_hybrid run_e9_test_manifest.py "$baseline17"

# Establish a same-model original baseline before testing Qwen 4B E9.
run qwen3:4b e8a_original run_e8a_test_manifest.py
baseline4="results/e8a_original_qwen3_4b_n${N}.jsonl"
run qwen3:4b e9_hybrid run_e9_test_manifest.py "$baseline4"

python compare_e9.py --baseline "$baseline17" --candidate "results/e9_hybrid_qwen3_1_7b_n${N}.jsonl"
python compare_e9.py --baseline "$baseline4" --candidate "results/e9_hybrid_qwen3_4b_n${N}.jsonl"
