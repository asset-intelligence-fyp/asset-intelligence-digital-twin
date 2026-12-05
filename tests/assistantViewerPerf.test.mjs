import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../src/viewer/navigationController.js',import.meta.url),'utf8');
// Isolated execution of the actual focusSensor function with a mock scene.
// Not a WebGL or frame-rate benchmark.
const block=source.slice(source.indexOf(' function focusSensor(guid){'),source.indexOf(' function focusMaintenance(row){'));
function harness(initial){
 const calls=[];const state={ready:true,floor:'Level_02',mode:'xray',selectedGuid:'a',roomOutline:true,...initial};
 const p={guid:'b',floor:'Level_02'},cross={guid:'c',floor:'Level_03'};
 const sensors=new Map([['b',p],['c',cross]]),guidIndex=new Map([['b','id-b'],['c','id-c']]);
 const scene={setObjectsSelected:(ids,v)=>calls.push(['select',ids,v])};
 const roomFocus={status:()=> 'IFC room',bounds:()=>[1,2,3,4,5,6],update:(...a)=>calls.push(['room',...a])};
 const focus=new Function('state','sensors','guidIndex','scene','roomFocus','calls','points',`let pinSignature='old'; const cancelFlight=()=>calls.push(['cancel']); const unselect=()=>{state.selectedGuid=null;calls.push(['unselect'])}; const clipping=()=>calls.push(['clipping']); const scope=()=>calls.push(['full-scope']); const sensorFrame=s=>s; const fly=f=>calls.push(['fly',f.guid]); ${block}; return focusSensor;`)(state,sensors,guidIndex,scene,roomFocus,calls,[{guid:'b',sensorType:'humidity'},{guid:'c',sensorType:'temperature'}]);
 return {focus,calls,state};
}
test('same-floor X-ray focus updates room/selection without rebuilding all visibility',()=>{const {focus,calls,state}=harness({});assert.equal(focus('b'),true);assert.ok(!calls.some(c=>c[0]==='full-scope'));assert.ok(calls.some(c=>c[0]==='room'));assert.ok(calls.some(c=>c[0]==='fly'));assert.equal(state.hasRoomBoundary,true);assert.equal(state.cutaway,true);assert.equal(state.selectedGuid,'b');});
test('different floor or changed display mode still applies the full scene update',()=>{for(const [mode,id] of [['xray','c'],['solid','b'],['heatmap','b']]){const {focus,calls}=harness({mode});assert.equal(focus(id),true);assert.ok(calls.some(c=>c[0]==='full-scope'));assert.ok(calls.some(c=>c[0]==='fly'));}});
test('camera duration and inactive heatmap refresh guard remain intact',()=>{assert.match(source,/flyTo\(\{\.\.\.frame,duration:\.28\}/);assert.match(source,/else if\(state\.mode==='heatmap'\)refreshHeatmap\(\)/);});
