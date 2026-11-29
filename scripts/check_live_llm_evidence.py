"""Compare recorded E8-A input values against the same website backend history.

Run on the host after simulator + Python E8-A bridge are running.
Read-only diagnostic; never submits data to an LLM or reads ground-truth keys.
"""
from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timezone
from urllib.request import urlopen


def stamp(value):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("Expected an offset-aware timestamp")
    return dt.astimezone(timezone.utc).timestamp()


def audit(bootstrap, monitor):
    active_replay = (bootstrap.get("simulation") or {}).get("replay_id")
    history = (bootstrap.get("data") or {}).get("Historical_Sensor_Readings") or []
    report = {
        "active_replay_id": active_replay,
        "results": [],
        "counts": {},
        "warning": "This checks input provenance; it does not measure classification accuracy.",
    }
    for result in monitor.get("results", []):
        code = result.get("point_code") or result.get("sensor_id")
        attested = result.get("source_input_attested") is True
        digest = result.get("source_payload_sha256")
        latest = result.get("latest_observation") or {}
        status = "not_attested"
        comparable = []
        if (active_replay is not None and result.get("replay_id") != active_replay):
            status = "replay_mismatch"
        elif not attested or not isinstance(digest, str) or len(digest) != 64:
            status = "not_attested"
        elif latest.get("sensor_id") != code:
            status = "sensor_mismatch"
        else:
            try:
                cutoff = stamp(result.get("requested_cutoff") or result.get("as_of"))
                bucket = int(stamp(result["as_of"]) // 300)
                for row in history:
                    if row.get("point_code") != code:
                        continue
                    t = stamp(row["timestamp"])
                    if t <= cutoff and int(t // 300) == bucket and isinstance(row.get("value"), (int, float)):
                        comparable.append((t, float(row["value"])))
                if not comparable:
                    status = "source_history_expired_or_missing"
                else:
                    observed = max(comparable)[1]
                    actual = float(latest["value"])
                    status = ("matched_backend_history" if math.isclose(
                        observed, actual, rel_tol=0, abs_tol=1e-8) else "value_mismatch")
            except (KeyError, TypeError, ValueError, OverflowError):
                status = "invalid_source_timestamp_or_value"
        report["results"].append({
            "sensor_id": code,
            "as_of": result.get("as_of"),
            "source_status": status,
            "source_bucket_status": result.get("source_input_status"),
            "coverage_3h": (result.get("history_coverage") or {}).get("target_buckets_3h"),
            "verified_status": result.get("verified_status"),
        })
        report["counts"][status] = report["counts"].get(status, 0) + 1
    return report


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base", default="http://127.0.0.1:3001",
                    help="The existing local TwinLabs Express API")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    base = args.base.rstrip("/")
    if base not in ("http://127.0.0.1:3001", "http://localhost:3001"):
        ap.error("Only the local TwinLabs API is supported; no remote history export")
    with urlopen(base + "/api/bootstrap", timeout=15) as response:
        bootstrap = json.load(response)
    with urlopen(base + "/api/ai/e8a/status", timeout=15) as response:
        monitor = json.load(response)
    result = audit(bootstrap, monitor)
    text = json.dumps(result, indent=2, ensure_ascii=False)
    print(text)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as output:
            output.write(text + "\n")


if __name__ == "__main__":
    main()
