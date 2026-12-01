# E9 Hybrid — Local Integration and Experiments

**Scope:** Independent improvement of E8-A evidence verification, no changes to
`src/e8a.py`, `src/e8a_evidence.py`, `src/cli.py`, `src/e7_*`, or GitHub.

## Changes in this package

- `src/e9_features.py` — exact time-aware changes, recent trajectory summaries,
  and historical change-reference coverage; **no labels or hard-coded fault thresholds**.
- `src/e9_validation.py` — conservative check of explicitly stated five-minute
  numerical claims. Bad claims trigger one repair; unresolved claims abstain as
  `unknown`, **never forced to `normal`**.
- `src/e9_evidence.py` — evidence review receives calculated facts and the E7
  screening **status only**, avoiding unreliable screening prose anchoring.
- `src/e9.py` — separate E9 entrypoint, marks outputs `E9_Hybrid_v1`.
- `src/cli_e9.py` — compatibility adapter to original `src.cli` and `--method e8a`
  (no modification to Tyra's original CLI or E8-A).
- `run_e9_test_manifest.py` — asserts that every E9 output has the E9 marker.
- `run_e9_matrix.sh` — one command for E9 1.7B / E8-A 4B / E9 4B (sequential).
- `compare_e9.py` — paired status comparison; optionally takes separate labels
  for post-inference metrics.
- `tests/` — pure-Python offline tests.

## Installation (VS Code Terminal on Mac)

Run from the local project root:

```bash
cd /Users/jiahan/FYP/LLM_Experiments/asset-intelligence-digital-twin/tyra_agentic_rag_m1
mkdir -p e9_previous_versions
cp src/e9.py src/e9_evidence.py src/cli_e9.py run_e9_test_manifest.py e9_previous_versions/
unzip -o ~/Downloads/E9_Hybrid_Integration.zip -d .
python -m compileall -q src/e9.py src/e9_evidence.py src/e9_features.py src/e9_validation.py src/cli_e9.py run_e9_test_manifest.py
python -m unittest discover -s tests -v
```

`e9_previous_versions` contains a backup of the **previous E9**, not Tyra's E8-A.
Do not put archive files from `e9_previous_versions` back into `src/`.

## One-command model comparison

Make sure Ollama is running and `ollama list` shows both models. Activate your
existing Python environment if needed, then:

```bash
export DB_PATH="$PWD/data/building.duckdb"
export NUM_CTX=4096
bash run_e9_matrix.sh 1
```

`1` = **one case with 12 observations**, for smoke/DEV only. Increase to `2`,
`3`, etc. only once the original manifest's next cases fall within the timestamps
of your local DuckDB. If `data/building.duckdb` holds only January–March 2026,
older cases in the original 40-case manifest cannot run until the source data
for those dates is ingested. Do not silently replace test cases or manufacture
observations to get to 480.

This sequentially executes:

1. E9 Hybrid, Qwen3 1.7B, reusing the existing one-case E8-A 1.7B screening
   if `results/e8a_q1_pilot.jsonl` exists (otherwise runs E8-A for the N cases).
2. Original E8-A, Qwen3 4B, same manifest/window.
3. E9 Hybrid, Qwen3 4B, reusing the **4B original** screening.
4. Paired status and efficiency comparisons for both models.

Original baseline and E9 outputs are in different `results/` paths. If an
output already exists, the runner refuses to overwrite it; this is intentional.
For another run, use new output filenames or archive the experiment files first.

**IMPORTANT:** `e8a` may still appear as method in CLI logs; this is the compatibility
interface. Genuine new E9 outputs must contain `experiment_variant=E9_Hybrid_v1`;
`run_e9_test_manifest.py` rejects any outputs without this marker.

## Comparing custom saved results

```bash
python compare_e9.py \
  --baseline results/e8a_q1_pilot.jsonl \
  --candidate results/e9_hybrid_qwen3_1_7b_n1.jsonl
```

If you have *independent* ground truth labels in a separate CSV/JSONL with
`sensor_id, origin, label` (where label = `normal` or `anomaly`), add
`--labels path/to/labels.csv` **only during the post-inference evaluation**.
Labels are not part of E9 retrieval or prompting.

## Research interpretation

- `evidence_status=grounded` in E8-A only verifies citations and explicit
  structured comparisons; it does not prove the fault label is correct.
- E9 also checks a **limited** set of unambiguous numerical prose claims; it
  cannot verify *all* natural-language statements or detect every fault.
- 3-hour median / quantiles describe the recent trajectory, NOT a certified
  normal range. Faults may persist during the whole window.
- Weekly reference statistics are marked unavailable if fewer than 8 samples;
  this does not mean the reading is normal.
- An `unknown` is an abstention. Always report abstentions separately, and
  distinguish reductions in false alarms from lost recall / coverage.
- The same-model E8-A vs E9 comparison isolates the pipeline **only when the
  cached screening inputs really match**; check the printed screening match.
- 1.7B vs 4B is a model comparison, not evidence that E9 alone improves.
- CASE-0001 has already been used for iterations. Report it as *development*
  evidence and reserve other cases for unbiased evaluation.

## If the screening cache is rejected

The source package does not include `src/e8a_cache.py`, so its cache-format
validation cannot be independently reproduced here. Keep original files as-is,
and share the exact error or provide `src/e8a_cache.py`. Do not simply bypass
cache checks and call it a paired experiment.
