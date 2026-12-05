import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {heatmapSamples} from '../src/viewer/heatmapField.js';
import {buildRoomHeatRegions} from '../src/viewer/roomHeatmapRegions.js';
import {buildHeatmapBands} from '../src/viewer/heatmapBands.js';
const points=JSON.parse(readFileSync(new URL('../shared/sensorRegistry.json',import.meta.url)));
const nav=JSON.parse(readFileSync(new URL('../shared/modelNavigation.json',import.meta.url)));
const footprints=JSON.parse(readFileSync(new URL('../shared/roomFootprints.json',import.meta.url)));
const defs=JSON.parse(readFileSync(new URL('../shared/sensorDefinitions.json',import.meta.url)));
const code='RH-L03-WC-01';
const values={temperature:24,humidity:55,co2:650,occupancy:0,light:400,water_leakage:0,power:3};
const readings=()=>Object.fromEntries(points.map(p=>[p.code,{value:values[p.sensorType],quality:'synthetic'}]));
const inputs=(r,metric='status',events=[])=>heatmapSamples(points,nav.sensors,r,metric,defs,events);
const regions=(s,metric='status')=>buildRoomHeatRegions(s.filter(v=>v.floor==='Level_04'),footprints,null,67.6,metric);
const red=rs=>rs.find(r=>r.inputs.some(s=>s.code===code));
test('84.51% toilet humidity makes its IFC room red, without making other rooms red',()=>{
 const r=readings();r[code].value=84.51;
 const rs=regions(inputs(r)),target=red(rs);
 assert.ok(target?.alarm);assert.equal(target.inputs[0].score,1);
 assert.ok(target.key.startsWith('room:'));
 assert.ok(rs.some(v=>v.key!==target.key&&v.inputs[0].score===0));
 const bands=buildHeatmapBands(target.grid,target.inputs,32);
 assert.equal(bands.length,1);assert.equal(bands[0].index,31);
 const room=footprints.rooms[footprints.sensors[points.find(p=>p.code===code).guid].roomGuid];
 const xs=room.positions.filter((_,i)=>i%3===0),zs=room.positions.filter((_,i)=>i%3===2);
 for(let i=0;i<target.grid.positions.length;i+=3){
  assert.ok(target.grid.positions[i]>=Math.min(...xs)-1e-6&&target.grid.positions[i]<=Math.max(...xs)+1e-6);
  assert.ok(target.grid.positions[i+2]>=Math.min(...zs)-1e-6&&target.grid.positions[i+2]<=Math.max(...zs)+1e-6);
 }
});
test('unresolved automatic alert forces red, including acknowledged alerts; recovery and manual test events do not',()=>{
 const r=readings(),event={point_code:code,automatic:true,acknowledged:true,resolved_at:null};
 assert.equal(red(regions(inputs(r,'status',[event]))).inputs[0].score,1);
 assert.equal(red(regions(inputs(r,'humidity',[event]),'humidity')).inputs[0].score,1);
 assert.equal(red(regions(inputs(r,'status',[{...event,resolved_at:'2026-12-02'}]))).inputs[0].score,0);
 assert.equal(red(regions(inputs(r,'status',[{...event,automatic:false,synthetic:true}]))).inputs[0].score,0);
});
test('missing readings do not create a healthy room, but an unresolved alert remains visible',()=>{
 const r={[code]:{value:null,quality:'missing'}};
 assert.equal(inputs(r).length,0);
 const s=inputs(r,'status',[{point_code:code,automatic:true,resolved_at:null}]);
 assert.equal(s.length,1);assert.equal(s[0].score,1);
});
test('no unmonitored region is added; unlinked meeting sensors use a small local vicinity',()=>{
 assert.equal(buildRoomHeatRegions([],footprints,null,63.65,'status').length,0);
 const sample=inputs(readings()).find(s=>s.code==='CO2-L03-MEET-01');
 const [r]=buildRoomHeatRegions([sample],footprints,null,63.65,'status');
 assert.ok(r.key.startsWith('vicinity:'));
 for(let i=0;i<r.grid.positions.length;i+=3)assert.ok(Math.hypot(r.grid.positions[i]-sample.x,r.grid.positions[i+2]-sample.z)<=1.350001);
});
