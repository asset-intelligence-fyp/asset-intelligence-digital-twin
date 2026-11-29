# Website LLM grounding and sensor-data quality audit

## What this change proves

The Express E8-A monitor already uses the same simulator-backed sensor history as the website. The Python E8-A adapter runs the existing retrieval workflow against that snapshot, not browser text or hidden ground-truth labels.

The new input contract adds:

1. **Exact request-byte SHA-256**: The loopback Python worker hashes the HTTP JSON bytes actually received. Express hashes the bytes it sent and discards mismatched responses. The hash comes from trusted code, never the LLM.
2. **Observed current value**: The Python adapter returns the actual normalized current sensor value stored in its temporary DuckDB. Express compares the sensor ID, UTC five-minute bucket and numeric value against the target's backend reading. A mismatch never becomes a displayed result.
3. **History-coverage audit**: Each result includes how many real target-sensor five-minute buckets exist within 1h, 3h and 24h. Gaps are *not* interpolated. The AI Monitoring panel displays the verified observed value and completeness.
4. **Replay isolation**: The existing monitor still discards completed inference if the simulation replay ID changes. It records whether the simulated source advanced to a newer five-minute bucket during inference.
5. **Independent read-only audit**: The new script compares displayed E8-A evidence against backend history on the same source-clock bucket.

This strengthens **data provenance**, not necessarily model accuracy. A hash only confirms the request bytes, and numerical grounding does not validate the model's fault diagnosis or every natural-language claim. Neither hallucinations nor false positives can be guaranteed to disappear.

## Local verification

With a current simulator and E8-A bridge running on the host:

```bash
python3 -m unittest discover -s tests -p 'test_e8a_website.py' -v
python3 -m unittest discover -s tests -p 'test_live_llm_evidence.py' -v
node --test tests/e8aMonitoring.test.mjs
npm run build
python3 scripts/check_live_llm_evidence.py --out runtime/e8a_source_audit.json
```

Open AI Monitoring and inspect the **Evaluated observation** field. It should match the same sensor and five-minute source bucket in the website's simulator history. Different buckets after the model finishes are labelled as newer simulator readings. The script distinguishes a true mismatch from history that has already been evicted. An empty inference list is not successful source verification.

When starting a bridge with a changed contract, restart **both** Express and the separate E8-A Python bridge. A previous worker binary will not return the fields required by the new contract, and the monitor will deliberately reject it rather than display unverified evidence.

## Identified history limitation

The hybrid generator's default time step is **5 simulated seconds**, with 18 points per batch. Express memory keeps at most 18,000 raw rows across the entire run. At that cadence, this holds only about **83 simulated minutes**, assuming complete 18-point batches: 18,000 / 18 × 5 seconds. The PostgreSQL history query is also bounded to the most recent 18,000 raw rows, even if the database contains more.

The model can therefore lack the 3-hour, 24-hour and multi-day historical references even though the source is updating rapidly. The history-coverage fields identify this rather than pretending that the absent reference exists.

**Implemented in this PR:** A separate E8-A-only seven-day in-process five-minute rollup retains last observed source values by active replay, sensor code and UTC source bucket. It does not alter dashboard animation, automatic rule alerts, raw PostgreSQL rows or SSE. It remains causal and never interpolates missing readings. This substantially extends **available** history during a continuous run, but does not invent past readings at startup.

**Remaining engineering task:** Persist five-minute rollups in PostgreSQL to recover full 24-hour and multi-week history after server restarts; the in-process rollup is intentionally lost on restart. Do not interpolate missing buckets or use future observations. Include replay ID, sensor ID and source bucket in the persistence key.

## Dataset findings and fixes

The currently committed audit says:

| Split | Rows | Key quality findings |
| --- | ---: | --- |
| 2023–2025 normal synthetic stream | 5,681,664 | 18 complete sensors per five-minute batch; no gaps/duplicates reported |
| 2026 Q1 fault-injected synthetic stream | 466,560 | 223 missing, 312 noisy, 1,366 drift-labelled; 216 injected events |

These figures indicate a structurally consistent dataset; they **do not** establish physical realism. Other issues need an independent audit:

- Confirm that injected fault intervals correspond to observable deviations; “fault active” and “detectable at this instant” are not equivalent.
- Verify that rain/humidity, HVAC/temperature, headcount/CO₂, light/daylight and power/occupancy relationships have realistic lags and variation. These should not be forced into deterministic monotonic rules.
- Keep operational context from the hybrid simulator's `simulation.weather`, `simulation.operation` and `simulation.simulated_headcounts` separate from indoor sensor readings. Map it by replay, source timestamp and room/HVAC zone, never by guessing aliases.
- Verify provenance of the source labelled `nasa_power_hourly_interpolated`; the source label in the dataset was not independently authenticated.
- Check that the real-world Level 3 source rooms mapped into demonstration BIM locations remain marked as synthetic aliases.
- Separate development and final test simulations by **new seeds, periods and fault episodes**. The already examined 480 E7/E8-A examples are not an untouched holdout for E8-B.
- Use both an event-enriched benchmark and a continuous normal operation stream. Report end-to-end recall, precision, coverage, event recall/delay and false alerts per sensor-day. Do not reward `unknown` as a correct normal classification.

## Planned accuracy improvement after source verification and time-series retention

Measure a **context-aware robust baseline** on development data, using sensor- and room-specific historical references conditioned on time-of-day, occupancy, HVAC and outdoor weather. Use deterministic calculations for deltas, persistence and reference-band comparisons; use the LLM for deciding which evidence to request and for explaining a candidate, not for inventing numerical values or declaring a definite equipment fault from a small variation.

Keep the existing Basic and Traditional RAG experiments as baselines. Evaluate the improved model on identical unseen events with both optional retrieval enabled and disabled. A proposed change is successful only if it reduces false alarms **without a material drop in end-to-end recall or classification coverage**.

**Status:** This PR implements the *source integrity and visibility* layer only. It does **not** introduce a new anomaly detector or claim a higher F1 score, which requires unseen labeled inference.
