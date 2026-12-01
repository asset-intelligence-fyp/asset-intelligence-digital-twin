"""E9 label-free, causal numerical evidence for sensor verification.

These are measurements and reference summaries, NOT anomaly predictions.
Never reads annotations, labels, future samples or learned weights.
"""
from __future__ import annotations

from datetime import datetime, timezone
from statistics import median
from typing import Any


def _time(value: str) -> datetime:
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("E9 requires timezone-aware observation timestamps")
    return dt.astimezone(timezone.utc)


def _q(values: list[float], p: float) -> float | None:
    if not values:
        return None
    seq = sorted(values)
    x = (len(seq) - 1) * p
    lo = int(x)
    hi = min(lo + 1, len(seq) - 1)
    return round(seq[lo] + (seq[hi] - seq[lo]) * (x - lo), 5)


def _rounded(x: float | None, digits: int = 5):
    return None if x is None else round(x, digits)


def make_numeric_facts(current: dict, readings: list[dict], trajectory: dict) -> dict[str, Any]:
    """Compute strict as-of features from already-observed target-sensor data.

    Normality is never inferred from within-window statistics: a fault can persist.
    Historic same-weekday change stats may be absent (e.g. only one week in DB).
    """
    cutoff = _time(current["timestamp"])
    sensor = current["sensor_id"]
    current_value = float(current["value"])
    rows_by_time: dict[datetime, float] = {}
    for row in readings:
        if row.get("sensor_id") != sensor:
            continue
        ts = _time(row["timestamp"])
        if ts > cutoff:
            raise ValueError("E9 blocked a future recent observation")
        rows_by_time[ts] = float(row["value"])
    rows_by_time[cutoff] = current_value
    ordered = sorted(rows_by_time.items())
    vals = [v for _, v in ordered]
    if not vals:
        raise ValueError("No current observation")

    recent_last = ordered[-9:]
    previous = [(ts, v) for ts, v in ordered if ts < cutoff]
    prev = previous[-1] if previous else None
    exact_5m = prev is not None and (cutoff - prev[0]).total_seconds() == 300
    delta_5m = current_value - prev[1] if exact_5m else None
    consecutive_five_minute_pairs = []
    for (t1, a), (t2, b) in zip(ordered, ordered[1:]):
        if (t2 - t1).total_seconds() == 300:
            consecutive_five_minute_pairs.append((a, b))
    five_deltas = [b - a for a, b in consecutive_five_minute_pairs]
    recent_median = median(vals)
    recent_mad = median(abs(x - recent_median) for x in vals)
    recent_range = max(vals) - min(vals)
    span_hours = (ordered[-1][0] - ordered[0][0]).total_seconds() / 3600

    # The lag values below are computed only where actual exact timestamps exist.
    short_changes = {}
    for minutes in (15, 30, 60, 180):
        from datetime import timedelta
        before = rows_by_time.get(cutoff - timedelta(minutes=minutes))
        short_changes[f"{minutes}m"] = _rounded(current_value - before) if before is not None else None

    hist = trajectory.get("historical_change_reference") or {}
    historic_changes = {}
    for lag in ("1h", "3h", "6h", "24h"):
        ref = hist.get(lag) or {}
        n = int(ref.get("n") or 0)
        current_delta = ref.get("current_delta")
        reference_usable = n >= 8 and ref.get("p10") is not None and ref.get("p90") is not None
        historic_changes[lag] = {
            "reference_samples": n,
            "current_change": current_delta,
            "historical_p10": ref.get("p10") if reference_usable else None,
            "historical_p90": ref.get("p90") if reference_usable else None,
            "reference_sufficient": reference_usable,
            "comparison": (
                "outside_descriptive_10_90_percentile" if (
                    current_delta is not None and
                    (current_delta < ref["p10"] or current_delta > ref["p90"])
                ) else "inside_descriptive_10_90_percentile"
            ) if reference_usable and current_delta is not None else "unavailable",
        }

    return {
        "current_value": current_value,
        "as_of": current["timestamp"],
        "exact_previous_5m": {
            "available": bool(exact_5m),
            "previous_value": _rounded(prev[1]) if exact_5m else None,
            "change": _rounded(delta_5m),
        },
        "causal_recent_window": {
            "samples": len(vals),
            "span_hours": _rounded(span_hours, 3),
            "median": _rounded(recent_median),
            "p10": _q(vals, .1),
            "p90": _q(vals, .9),
            "mad": _rounded(recent_mad),
            "range": _rounded(recent_range),
            "total_change": _rounded(vals[-1] - vals[0]),
            "note": "Descriptive recent trajectory; not a verified normal baseline",
        },
        "changes_from_exact_earlier_times": short_changes,
        "five_minute_changes": {
            "available_pairs": len(five_deltas),
            "median_absolute": _rounded(median(abs(x) for x in five_deltas)) if five_deltas else None,
            "max_absolute": _rounded(max(abs(x) for x in five_deltas)) if five_deltas else None,
        },
        "same_weekday_historical_change_reference": historic_changes,
        "same_weekday_reference_warning": (
            "No sufficient prior same-weekday historical sample; do not claim a normal threshold"
            if not all(x["reference_sufficient"] for x in historic_changes.values())
            else "Historical reference is descriptive and may contain faults"
        ),
        # Internal validation facts; do not send all pairs to the LLM prompt.
        "_consecutive_5m_pairs": consecutive_five_minute_pairs,
    }


def public_numeric_facts(facts: dict) -> dict:
    """Remove implementation-only numerical cross-check material from LLM input."""
    return {k: v for k, v in facts.items() if not k.startswith("_")}
