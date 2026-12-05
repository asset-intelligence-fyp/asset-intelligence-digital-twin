import test from 'node:test';
import assert from 'node:assert/strict';
import {registry,normalizeReadings} from '../server/sensorContract.js';
import {pointsForScope,resolveSpatialScope,requestedFloors} from '../server/spatialScope.js';
import {externalRain,verifyWeatherMetadata} from '../server/externalWeather.js';
import {buildingFacts} from '../server/buildingAssistant.js';
import {scopedE8A} from '../server/e8aAssistant.js';
import {prepareSnapshot} from '../server/operationalForecast.js';
const timestamp='2026-11-05T10:00:00+08:00';
const input=p=>({sensor_id:p.code,room_id:p.assetId,simulator_room_id:p.simulatorRoomId,location_code:p.assetId,floor_level:p.floor,ifc_sensor_id:p.ifcSensorId,ifc_global_id:p.guid,sensor_type:p.sensorType,unit:p.unit,value:p.unit==='binary'?0:p.sensorType==='co2'?500:p.sensorType==='power'?2:25,timestamp,quality_flag:'ok'});
test('actual floors, explicit natural language, and legacy codes are separate',()=>{
 assert.deepEqual(['Level_02','Level_03','Level_04','Level_05'].map(s=>pointsForScope(s).length),[5,5,7,1]);
 assert.equal(resolveSpatialScope('building','Show Level 4 sensors'),'Level_04');
 assert.equal(resolveSpatialScope('building','Compare Levels 2 and 3'),'floors:Level_02,Level_03');
 assert.equal(resolveSpatialScope('building','L04 readings'),'Level_04');
 assert.deepEqual(requestedFloors('TEMP-L03-OPEN-01'),[]);
 assert.throws(()=>resolveSpatialScope('building','Level 1 status'),/No monitored/);
 assert.throws(()=>resolveSpatialScope('L02-OPEN','Level 4 status'),/conflicts/);
});
test('external rainfall does not belong to an indoor floor or BIM registry',()=>{
 assert.equal(registry.length,18);
 assert.equal(externalRain.rain_sensor_id,'RAIN-EXT-01');
 assert.equal(externalRain.location_code,'EXT-01');
 assert.equal(externalRain.floor_level,null);
 assert.equal(externalRain.ifc_linked,false);
 assert.equal(pointsForScope('external').length,0);
 assert.equal(resolveSpatialScope('building','Show external rain sensor'),'external');
 assert.equal(resolveSpatialScope('external','Show Level 4 sensors'),'Level_04');
 assert.equal(resolveSpatialScope('building','Does external rainfall affect Level 4 humidity?'),'Level_04');
 assert.throws(()=>verifyWeatherMetadata({floor_level:'Level_03'}),/external weather metadata/);
 const rows=normalizeReadings({readings:registry.map(input)});
 const source={simulation:{weather:{timestamp,outdoor_temp_c:29,outdoor_humidity_pct:80,solar_radiation_w_m2:120,rainfall_mm_per_h:2.4,mode:'rain'}}};
 const evidence=buildingFacts(rows,source,{scope:'external'}).facts;
 assert.equal(evidence.filter(f=>f.id.startsWith('latest:')).length,0);
 assert.match(evidence.find(f=>f.id==='weather').text,/RAIN-EXT-01/);
 assert.equal(evidence.find(f=>f.id==='weather').floor_level,null);
});
test('canonical simulator payload and legacy replay both normalize to the same BIM floor',()=>{
 const rows=normalizeReadings({readings:registry.map(input)});
 assert.equal(rows.length,18);
 assert.deepEqual(rows.map(r=>r.floor_level),registry.map(p=>p.floor));
 for(const p of registry){
  const legacy={...input(p),room_id:p.simulatorRoomId};
  assert.equal(normalizeReadings(legacy)[0].location_code,p.assetId);
  assert.throws(()=>normalizeReadings({...input(p),floor_level:'Level_99'}),/metadata/i);
 }
});
test('Level 4 assistant facts and E8A never select another floor',()=>{
 const history=normalizeReadings({readings:registry.map(input)});
 const result=buildingFacts(history,{}, {scope:'Level_04'});
 const actual=result.facts.filter(f=>f.id.startsWith('latest:'));
 assert.equal(actual.length,7);
 assert.ok(actual.every(f=>f.text.includes('Level 04')));
 const state={results:registry.map(p=>({workflow:'E8-A',point_code:p.code,as_of:timestamp,replay_id:'a',assessment:'verified_anomaly'}))};
 assert.equal(scopedE8A(state,{scope:'Level_04',asOf:timestamp,replayId:'a'}).length,7);
});
test('operational forecasting resolves washroom humidity by actual BIM location',()=>{
 const snapshot=prepareSnapshot([], {metric:'humidity',room:'L04-WC',replay:'x',cutoff:timestamp});
 assert.equal(snapshot.point_code,registry.find(p=>p.assetId==='L04-WC'&&p.sensorType==='humidity').code);
 assert.equal(snapshot.floor_level,'Level_04');
});
