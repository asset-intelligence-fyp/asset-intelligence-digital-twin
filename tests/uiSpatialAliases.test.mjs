import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveSpatialScope,pointsForScope} from '../server/spatialScope.js';
import {registry} from '../server/sensorContract.js';
test('canonical BIM sensor IDs resolve without guessing floors from legacy IDs',()=>{
 for(const p of registry){assert.deepEqual(pointsForScope(p.ifcSensorId).map(x=>x.code),[p.code]);assert.equal(resolveSpatialScope('building','Show '+p.ifcSensorId),p.code);assert.equal(resolveSpatialScope(p.ifcSensorId,'Show current readings'),p.code)}
 assert.throws(()=>resolveSpatialScope('Level_02','Show L04-WC-HUM-01'),/conflicts/);
 assert.equal(resolveSpatialScope('building','Show external rainfall'),'external');
});
