# TwinLabs: 100–1,000 simultaneous users and 1 Hz sensor benchmark kit

This kit was written from the current `feature/velvet-ui` code. It does **not** contain fabricated test results. The local Mac must execute the workloads.

## Evidence and exact architecture

Active API: `server/sensorServer.js`. Simulated Python batches are posted to `/api/sensor-readings` (18 indoor sensor readings per batch), then broadcast on **SSE** `/api/events?format=batch`. `src/services/twin.tsx` ingests a batch into React state and sends `/api/benchmarks/rendered` after two animation frames. An API report is exposed at `/api/benchmarks/latency`. The API supports `TWIN_STORAGE=memory` or configured PostgreSQL; old `server/index.js` is legacy. The default hybrid simulator emits every FIVE real seconds; the following benchmark overrides it to ONE second. The model is rendered by xeokit in an actual Chrome browser.

## 0. Inspect and set up your Mac

From VS Code Terminal:

```bash
cd /Users/emily/Desktop/TwinLabs-Git
git branch --show-current
git status --short
git rev-parse HEAD
node -v
python3 --version
git lfs pull
npm ci
brew install k6
k6 version
npm install --no-save --package-lock=false playwright
ulimit -n
```

If `git branch --show-current` is not `feature/velvet-ui`, switch **only after protecting local work**. Do not automatically discard local edits. If `npm ci` runs after adding Playwright, install Playwright again. A recent Google Chrome installation is expected by the real-browser script; Playwright uses `channel:'chrome'`.

Inspect `.env`: this kit never changes it. If `.env` sets a real database, `TWIN_STORAGE=memory` from the launch command takes precedence. Start with **memory for an isolated baseline**; re-run in PostgreSQL later if that is your claimed final storage configuration. Keep sensor simulations synthetic and do not test a public production site without explicit permission.

## 1. Start the full website with one sensor update PER SECOND

In VS Code **Terminal A**:

```bash
cd /Users/emily/Desktop/TwinLabs-Git
TWIN_STORAGE=memory SIMULATOR_AUTOSTART=true SIMULATOR_MODE=hybrid SIM_STEP_SECONDS=1 SIM_INTERVAL_SECONDS=1 SIM_CLOCK_DOMAIN=same_host SIM_SEED=42 npm run dev
```

Expected: Vite website at `http://localhost:5173`, sensor API at `http://localhost:3001`, one Python hybrid generator, optional local AI bridge. Check **18/18 channels** in the app and use these commands from another terminal:

```bash
curl -fsS http://127.0.0.1:3001/api/health
curl -fsS http://127.0.0.1:3001/api/live-status
```

**Do not start a second publisher.** If the Python AI bridge causes `npm run dev` to stop, that is an environment/setup defect. An *API-only* diagnostic run can use three separate terminals with `TWIN_STORAGE=memory npm run dev:api`, `SIM_STEP_SECONDS=1 SIM_INTERVAL_SECONDS=1 SIM_CLOCK_DOMAIN=same_host npm run simulator`, and `npm run dev:web`; label it explicitly "AI bridge excluded". It is not the same workload as the full website.

## 2. Before each scenario

The fairest **cold-start comparison** uses the same machine, same `SIM_SEED`, same simulator settings, the same storage mode, and a **fresh API process** for each level, because bootstrap history grows during a run. Stop Terminal A with Ctrl+C and restart the exact launch command. Check 18/18 sensors. Close all other TwinLabs tabs before measurement. Do not minimize the Playwright Chrome window; keep it on its visible Overview tab. Avoid switching pages during the measured window.

The test suite uses ONE actual Chrome browser (with BIM), plus N protocol virtual users. The reported level `N` therefore means **N SSE virtual clients + one real browser**; record this distinction. Virtual clients each open an SSE stream, GET `/api/bootstrap` once, and GET `/api/live-status` every 5 seconds. A virtual client is *not* a second Chrome WebGL viewer and does not acknowledge a React paint.

## 3. Run each of the five concurrency scenarios

Unzip this kit into the repository as `benchmark-kit/`, so the absolute path is `/Users/emily/Desktop/TwinLabs-Git/benchmark-kit/`. In **Terminal B**:

```bash
cd /Users/emily/Desktop/TwinLabs-Git
bash benchmark-kit/run_stage.sh 100
```

The command launches a real Chrome viewer and records reload time, frame intervals, SSE virtual sessions, bootstrap and status latency, SSE source-to-delivery timing, reconnections/gaps, and process CPU/RSS. It writes everything to `benchmark-kit/results/100/` and generates `benchmark-kit/results/FINAL_REPORT.md` plus `summary.csv`.

For each next load, **stop and restart Terminal A**, wait for 18/18 channels, then run the next one in Terminal B:

```bash
bash benchmark-kit/run_stage.sh 250
bash benchmark-kit/run_stage.sh 500
bash benchmark-kit/run_stage.sh 750
bash benchmark-kit/run_stage.sh 1000
```

These commands are **alternatives to run one at a time**, not commands to paste all at once. If 500 users cause instability, stop and document the result. Avoid treating a crashed 1,000-client run as zero latency or a pass.

The run-stage script runs a 20-second ramp-up, a 5-second warm-up, a 90-second measured steady period, with the browser kept active for 140 seconds. At 1 Hz, a clean 90-second steady period ought to provide about 90 events per fully connected user, but actual counts and gaps are retained as observed. The scripts will require available CPU/memory/file descriptors; with a 1,000-user test on one Mac, the load generator also consumes resources.

## 4. Separate k6 HTTP tests (recommended)

k6 is useful for isolated HTTP request latency and p95/p99. It **does not simulate the SSE stream** in the accompanying `http_k6.js`. Run it **separately** from the SSE stage to avoid accidentally testing 2N users. Start the website as before, then:

```bash
cd /Users/emily/Desktop/TwinLabs-Git
USERS=100  BASE=http://127.0.0.1:3001 SUMMARY=benchmark-kit/results/100/k6.json  k6 run benchmark-kit/http_k6.js
USERS=250  BASE=http://127.0.0.1:3001 SUMMARY=benchmark-kit/results/250/k6.json  k6 run benchmark-kit/http_k6.js
USERS=500  BASE=http://127.0.0.1:3001 SUMMARY=benchmark-kit/results/500/k6.json  k6 run benchmark-kit/http_k6.js
USERS=750  BASE=http://127.0.0.1:3001 SUMMARY=benchmark-kit/results/750/k6.json  k6 run benchmark-kit/http_k6.js
USERS=1000 BASE=http://127.0.0.1:3001 SUMMARY=benchmark-kit/results/1000/k6.json k6 run benchmark-kit/http_k6.js
```

One command at a time. k6 ramps to N virtual users, GETs bootstrap once per VU and GETs live-status every 5 seconds. Its example engineering thresholds are bootstrap p95<5s, status p95<1s and HTTP failure rate<1%; **these are not your team's official source-to-twin acceptance rule**. k6 summaries go in each stage directory.

For strict comparison restart the app before the k6 profile too, then note the run ID and difference in app state. In a research report, do not combine independent runs as if their 1000 clients were simultaneously connected to the same application.

## 5. Separate page reload / WebGL baseline

Run a **single-browser baseline** before load (with no extra simulated users):

```bash
node benchmark-kit/browser_perf.mjs --reloads 5 --duration 60 --out benchmark-kit/results/baseline/browser.json
```

For the high-load run, the stage runner collects one browser trial. Compare baseline p95 viewer readiness, rAF p95, long frames (over 50 ms/100 ms), page errors and WebGL 2 availability. Main-thread requestAnimationFrame timing is a responsiveness proxy and does not prove the xeokit GPU completed frames. Full-page F5/reload tests should be **separate** from clean source-to-screen latency acceptance because reloading may cause missing acknowledgements.

## 6. Results / threshold logic

The application measures the actual source-to-browser acknowledgement via `GET /api/benchmarks/latency` and `scripts/export_latency_report.py`. The benchmark `within_5s_for_this_run` is only returned if at least 30 18-reading batches were valid and acknowledged, all were <=5000ms, **no batches were omitted or pending** and no clock/eviction problems occurred. Missing acknowledgements are an incomplete run, not a pass. The reported acknowledgement is an upper bound after a React paint opportunity, not a direct measurement of GPU-completed rendering.

The protocol virtual-user test measures source-to-SSE arrival: it is **not** interchangeable with source-to-digital-twin UI latency. It also records one-second arrival cadence, missing event IDs, SSE disconnections, bootstrap download latency, error rate and resource usage. Do not claim hardware performance or actual 1000 GPU clients from these protocol numbers.

Regenerate your evidence-based report after all profiles:

```bash
python3 benchmark-kit/make_report.py --results benchmark-kit/results
open benchmark-kit/results/FINAL_REPORT.md
```

Review the raw `sse.json`, `browser.json`, `latency.json`, `resources.csv`, `k6.json` and `environment.txt` for each scenario. Include them or their calculations as appendices. Keep `benchmark-kit/results/` uncommitted if it contains environment details or excessive outputs.

## 7. PostgreSQL and AI accuracy are separate dimensions

For PostgreSQL, configure `.env` appropriately, run `npm run db:setup`, launch without forcing `TWIN_STORAGE=memory`, then repeat at minimum the 100, 500, and 1000 loads. Check `/api/health` reports `postgresql`; label results separately (e.g., move your original memory results to another folder before reusing names). 1000 bootstrap reads on a populated database may be much slower than the memory run.

The ≥85% anomaly accuracy criterion is **not** measured by this kit. Use your existing independently-labelled evaluation suite and report accuracy with precision/recall/F1/coverage. Load testing AI inference is also separate: tests here do not submit large numbers of Qwen requests, and the single local Qwen model could become a distinct capacity bottleneck. Record that limitation.

## 8. Integrity checklist

- Record the exact branch, SHA, macOS, CPU/RAM, Node, Python, Chrome, k6 version, storage mode, 1-second release interval, 18 sensor count, and raw output paths.
- Confirm same-host timing. Do not use simulator timestamps from historical dataset time to calculate transport latency.
- Check all load simulations retained expected active streams and 18/18 sensor coverage.
- Keep SSE gaps, resync events, disconnects, 503s, bootstrap errors and missing browser acknowledgements in the report.
- Compare 1 Hz source rate, source-to-SSE arrival, server commit, React acknowledgement, and viewer frame performance **as separate metrics**.
- Do not call results complete until the 100/250/500/750/1000 levels are executed with a real browser and recorded CPU/RSS.
- A scalability assessment is not a production SLA; this academic PoC remains synthetic and limited to the selected BIM model.

## 9. Generate a visual scaling figure

`make_report.py` also produces `results/scalability_p95.svg` once there is any measured latency data. It plots protocol SSE p95 and actual-browser acknowledgement p95 separately with the 5,000 ms target marked. Only the rows with measured numbers appear. The SVG can be inserted into your academic poster or report without exposing raw machine logs.

## 10. Optional but useful: F5/full-page reload while 1,000 protocol users are connected

This is **separate** from the clean source-to-browser-ack test because closing/reloading a browser can intentionally make a batch unacknowledged. Run it after the normal 1,000-user stage, with the website still running:

```bash
bash benchmark-kit/reload_stress.sh 1000
```

The script first ramps and maintains 1,000 SSE connections, then repeatedly navigates/reloads the actual graphical Chrome website five times, recording DOM readiness, xeokit viewer readiness, WebGL 2 success, frame timing, UI interactions, error messages and CPU/RSS. Results go in `benchmark-kit/results/reload_stress_1000/`. Compare this with `results/baseline/browser.json`. These reloads are closer to a true full-page refresh than an ordinary sensor-value update and must be reported as a distinct workload.
