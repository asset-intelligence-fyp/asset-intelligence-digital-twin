import unittest
from tools.hybrid_simulator.engine import HybridSimulator

class MultiFloorSimulatorTest(unittest.TestCase):
    def test_mapped_rooms_and_legacy_ids(self):
        sim=HybridSimulator(seed=42,start='2026-11-05T10:00:00+08:00',step_seconds=300)
        batch,_=sim.step()
        mapping={p['code']:p for p in sim.registry}
        self.assertEqual(len(batch['readings']),len(mapping))
        for row in batch['readings']:
            p=mapping[row['sensor_id']]
            self.assertEqual(row['room_id'],p['assetId'])
            self.assertEqual(row['floor_level'],p['floor'])
            self.assertEqual(row['simulator_room_id'],p['simulatorRoomId'])
            self.assertEqual(row['location_code'],p['assetId'])
        context=batch['simulation']
        self.assertEqual(context['weather']['rain_sensor_id'],'RAIN-EXT-01')
        self.assertEqual(context['weather']['location_code'],'EXT-01')
        self.assertIsNone(context['weather']['floor_level'])
        self.assertFalse(context['weather']['ifc_linked'])
        self.assertNotIn('RAIN-EXT-01',mapping)
        self.assertEqual(set(context['location_floors'].values()),{'Level_02','Level_03','Level_04','Level_05'})
        for legacy,count in context['simulated_headcounts'].items():
            mapped=sim.alias_to_location[legacy]
            self.assertEqual(context['simulated_location_headcounts'][mapped],count)

if __name__=='__main__':
    unittest.main()
