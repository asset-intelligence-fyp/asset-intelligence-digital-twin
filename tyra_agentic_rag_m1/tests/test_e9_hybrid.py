"""Offline E9 causality/numeric audit tests; no Ollama or DuckDB required."""
import unittest
from datetime import datetime, timedelta, timezone

from src.e9_features import make_numeric_facts, public_numeric_facts
from src.e9_validation import audit_numeric_prose, apply_numeric_audit


def observations(values, *, sensor="TEMP-EXAMPLE"):
    base = datetime(2026, 1, 6, 22, 45, tzinfo=timezone.utc)
    return [
        {"id": f"OBS{i:04}", "sensor_id": sensor,
         "timestamp": (base + timedelta(minutes=5*i)).strftime("%Y-%m-%dT%H:%M:%SZ"),
         "value": value}
        for i, value in enumerate(values, 1)
    ]


class E9HybridTests(unittest.TestCase):
    def setUp(self):
        self.rows = observations([25.23, 25.39, 25.43, 25.48, 25.48])
        self.facts = make_numeric_facts(self.rows[-1], self.rows, {"historical_change_reference": {}})

    def test_five_minute_exact(self):
        self.assertEqual(self.facts["exact_previous_5m"]["change"], 0)
        self.assertEqual(self.facts["exact_previous_5m"]["previous_value"], 25.48)

    def test_longer_change_not_five_minutes(self):
        self.assertEqual(len(audit_numeric_prose("rose from 25.23 to 25.48 within 5 minutes", self.facts)), 1)
        self.assertEqual(audit_numeric_prose("rose from 25.43 to 25.48 within 5 minutes", self.facts), [])

    def test_wrong_direction(self):
        self.assertEqual(len(audit_numeric_prose("decreased from 25.48 to 25.57", self.facts)), 1)
        self.assertEqual(audit_numeric_prose("increased from 25.43 to 25.48", self.facts), [])

    def test_no_fake_baseline(self):
        self.assertEqual(self.facts["same_weekday_historical_change_reference"]["1h"]["reference_samples"], 0)
        self.assertEqual(self.facts["same_weekday_historical_change_reference"]["1h"]["comparison"], "unavailable")

    def test_contradiction_abstains_not_auto_normal(self):
        base = {"evidence_status": "grounded", "verified_status": "anomaly"}
        decision = {"explanation": "rose from 25.23 to 25.48 within 5 minutes"}
        result = apply_numeric_audit(base, decision, self.facts)
        self.assertEqual(result["evidence_status"], "unsupported_numeric_claim")
        self.assertEqual(result["verified_status"], "unknown")

    def test_causal_only(self):
        rows = self.rows + [{**self.rows[-1], "timestamp": "2026-01-07T00:00:00Z"}]
        with self.assertRaises(ValueError):
            make_numeric_facts(self.rows[-1], rows, {})

    def test_no_cross_sensor(self):
        mixed = self.rows + [{**self.rows[0], "sensor_id": "OTHER", "value": 9000}]
        facts = make_numeric_facts(self.rows[-1], mixed, {})
        self.assertLess(facts["causal_recent_window"]["range"], 1)

    def test_no_internal_in_prompt(self):
        self.assertNotIn("_consecutive_5m_pairs", public_numeric_facts(self.facts))

    def test_missing_previous_exact_five_minute(self):
        rows = [self.rows[0], self.rows[-1]]
        facts = make_numeric_facts(rows[-1], rows, {})
        self.assertFalse(facts["exact_previous_5m"]["available"])
        self.assertIsNone(facts["exact_previous_5m"]["change"])


if __name__ == '__main__':
    unittest.main()
