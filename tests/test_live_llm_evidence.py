"""Offline source-provenance tests. No live model or database required."""
import unittest
from scripts.check_live_llm_evidence import audit

class ProvenanceAuditTests(unittest.TestCase):
    def test_matching_historical_value_is_detected(self):
        history = [{"point_code": "TEMP-1", "timestamp": "2026-01-01T02:19:01Z", "value": 26},
                   {"point_code": "TEMP-1", "timestamp": "2026-01-01T02:20:20Z", "value": 999}]
        bootstrap = {"simulation": {"replay_id": "run1"}, "data": {"Historical_Sensor_Readings": history}}
        result = {"point_code": "TEMP-1", "replay_id": "run1",
                  "source_input_attested": True, "source_payload_sha256": "a"*64,
                  "as_of": "2026-01-01T02:15:00Z",
                  "requested_cutoff": "2026-01-01T02:19:01Z",
                  "latest_observation": {"sensor_id":"TEMP-1", "value":26}}
        report = audit(bootstrap, {"results":[result]})
        self.assertEqual(report["counts"], {"matched_backend_history": 1})

    def test_tampered_and_evicted_results_are_distinguished(self):
        bootstrap = {"simulation":{"replay_id":"run1"}, "data":{"Historical_Sensor_Readings":[]}}
        basic = {"point_code":"TEMP-1", "replay_id":"run1",
                 "source_input_attested":True, "source_payload_sha256":"a"*64,
                 "as_of":"2026-01-01T02:15:00Z",
                 "latest_observation":{"sensor_id":"TEMP-1","value":26}}
        report = audit(bootstrap, {"results":[basic, {**basic,"source_input_attested":False}]})
        self.assertEqual(report["counts"]["source_history_expired_or_missing"], 1)
        self.assertEqual(report["counts"]["not_attested"], 1)

if __name__ == "__main__":
    unittest.main()
