"""Offline proof that E9 catches false numerical prose and requests one repair."""
import unittest
from types import SimpleNamespace
from src.e7_validation import EvidenceLedger
from src.e9_evidence import evidence_packet, verify_with_repair, review_prompt


class Response:
    def __init__(self, value): self.value = value
    def model_dump(self): return self.value


class FakeLLM:
    def __init__(self, responses): self.responses = responses; self.prompts = []
    def ask(self, system, prompt, schema):
        self.prompts.append((system, prompt))
        return Response(self.responses.pop(0))


class IntegrationTests(unittest.TestCase):
    def setUp(self):
        ledger = EvidenceLedger('2026-01-06T23:00:00Z')
        rows = ledger.add_rows('TEMP-EXAMPLE', [
            {'timestamp':'2026-01-06T22:45:00Z','value':25.23},
            {'timestamp':'2026-01-06T22:50:00Z','value':25.43},
            {'timestamp':'2026-01-06T22:55:00Z','value':25.48},
            {'timestamp':'2026-01-06T23:00:00Z','value':25.48}
        ], source='recent')
        self.ledger = ledger
        self.packet = evidence_packet(SimpleNamespace(sensor_id='TEMP-EXAMPLE'),
            {'current': rows[-1], 'readings': rows},
            {'current_changes':{}, 'historical_change_reference':{}}, [], ledger)
        self.current, self.previous = rows[-1]['id'], rows[-2]['id']

    def test_grounded_comparison_but_false_narrative_triggers_repair(self):
        wrong = {'status':'suspect', 'evidence_ids':[self.current,self.previous],
                 'comparisons':[{'left_id':self.current,'right_id':self.previous,
                                 'relation':'equal_to'}],
                 'explanation':'Temperature rose from 25.23 to 25.48 within 5 minutes.'}
        correct = {'status':'normal', 'evidence_ids':[self.current],
                   'comparisons':[], 'explanation':'Latest measurement is unchanged; insufficient evidence for a fault.'}
        llm = FakeLLM([wrong, correct])
        proposal, validation, audit = verify_with_repair(llm, None,
            {'status':'anomaly','explanation':'WRONG SCREENING NARRATIVE'},
            self.packet, self.ledger, 'TEMP-EXAMPLE')
        self.assertEqual(audit['first_evidence_status'], 'unsupported_numeric_claim')
        self.assertTrue(audit['repair_attempted'])
        self.assertEqual(validation['verified_status'], 'normal')
        self.assertEqual(len(llm.prompts), 2)
        self.assertNotIn('WRONG SCREENING NARRATIVE', llm.prompts[0][1])
        self.assertNotIn('_consecutive_5m_pairs', llm.prompts[0][1])
        self.assertIn('numeric', llm.prompts[0][1].lower())


if __name__ == '__main__': unittest.main()
