import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFloorHeatmapGrid} from '../src/viewer/heatmapField.js';
import {buildFloorAndAlertBands, buildSensorHotspotBands} from '../src/viewer/roomHeatmapRegions.js';
const grid=buildFloorHeatmapGrid([[0,60,0,20,60.2,12]],60,{cellSize:1,offset:.10});
const normal={code:'normal',guid:'n',x:3,z:5,score:0,abnormal:false};
const warning={code:'warn',guid:'w',x:10,z:6,score:.55,abnormal:false};
const alarm={code:'alarm',guid:'a',x:16,z:5,score:1,abnormal:true};
const footprints={sensors:{a:{roomGuid:'r'}},rooms:{r:{positions:[14,60,3,18,60,3,18,60,7,14,60,7],indices:[0,1,2,0,2,3]}}};
const area=b=>{let a=0;for(let i=0;i<b.positions.length;i+=9){const p=b.positions.slice(i,i+9);a+=Math.abs((p[3]-p[0])*(p[8]-p[2])-(p[5]-p[2])*(p[6]-p[0]))/2;}return a;};
const meanX=b=>{let sum=0,count=0;for(let i=0;i<b.positions.length;i+=3){sum+=b.positions[i];count++;}return sum/count;};
const atBase=b=>b.positions.every((v,i)=>i%3!==1||Math.abs(v-60.1)<1e-7);
test('hotspot overlay concentrates around warning and abnormal sensors while preserving floor coverage',()=>{
 const bands=buildFloorAndAlertBands(grid,[normal,warning,alarm],footprints,60,'status');
 const base=bands.filter(atBase);
 const overlay=bands.filter(b=>!atBase(b));
 assert.ok(base.length>0);
 assert.ok(Math.abs(base.reduce((a,b)=>a+area(b),0)-240)<.01);
 assert.ok(overlay.length>0);
 assert.ok(overlay.some(b=>meanX(b)>14)); // alarm hotspot/highlight near x=16
 assert.ok(overlay.some(b=>meanX(b)>8&&meanX(b)<12)); // warning hotspot near x=10
});
test('green-only normal readings do not create a distracting hotspot overlay',()=>{
 const spots=buildSensorHotspotBands([normal],60,32);
 assert.equal(spots.length,0);
});
