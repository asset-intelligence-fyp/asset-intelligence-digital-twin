import test from 'node:test';
import assert from 'node:assert/strict';
import {registry} from '../server/sensorContract.js';
import {pointsForScope} from '../server/spatialScope.js';
import {resolveAssistantScope,resolveAssistantWindow,roundedChange,ruleEvidence} from '../server/assistantRetrieval.js';
import {buildingFacts,registerBuildingAssistant} from '../server/buildingAssistant.js';
const cutoff='2026-12-05T15:01:07.000Z',run='fixture';
const office=registry.find(p=>p.ifcSensorId==='L02-OPEN-TEMP-01');
const humidity=registry.find(p=>p.ifcSensorId==='L04-WC-HUM-01');
const meet=registry.find(p=>p.ifcSensorId==='L03-MEET-HUM-01');
const power=registry.find(p=>p.ifcSensorId==='L05-ELEC-POWER-01');
assert.ok(office&&humidity&&meet&&power);
const start=Date.parse(cutoff)-30*60000;
const value=(p,i)=>p===office?Number((26.61-i*.14/180).toFixed(2)):p===humidity?90.48:p===meet?73.21:p===power?0.59:p.unit==='binary'?0:p.sensorType==='co2'?460:p.sensorType==='light'?75:25;
const rows=Array.from({length:361},(_,i)=>registry.map(p=>({point_code:p.code,value:value(p,i),timestamp:new Date(start+i*5000).toISOString(),quality:'synthetic'}))).flat();
const alerts=[{id:104,point_code:humidity.code,time:cutoff,replay_id:run,level:'Critical',reading_snapshot:{value:90.48}},{id:103,point_code:humidity.code,time:cutoff,replay_id:'old',resolved_at:cutoff,level:'Critical',reading_snapshot:{value:90.05}},{id:89,point_code:registry.find(p=>p.ifcSensorId==='L02-OPEN-HUM-01').code,time:cutoff,replay_id:'old',resolved_at:cutoff,level:'Warning',reading_snapshot:{value:75.09}}];
const source={replay_id:run,simulation:{weather:{timestamp:cutoff,outdoor_temp_c:26.88,outdoor_humidity_pct:89.79,solar_radiation_w_m2:0,rainfall_mm_per_h:0,mode:'auto'},operation:{ac_mode:'auto',setpoint_c:24,ventilation:1,attendance_factor:1}}};
const find=(e,re)=>{const f=e.find(x=>re.test(x.text));assert.ok(f,'Missing evidence matching '+re);return f;};
const draft=(text,ids,checks=[])=>({interpretation:[{text,evidence_ids:ids}],possible_explanations:[],recommended_checks:checks});
async function ask(question,reply,{scope='building',window_minutes=60,conversation=[],use_model=true,fixtureAlerts=alerts,fixtureRows=rows,sourceOverride=source}={}){
 let handler,result;const requests=[];
 const app={get(){},post(path,fn){if(path==='/api/assistant/building')handler=fn;}};
 registerBuildingAssistant(app,{getHistory:async()=>fixtureRows,getSource:()=>sourceOverride,getAlerts:async()=>fixtureAlerts,fetchImpl:async(_url,opts)=>{const body=JSON.parse(opts.body);const prompt=JSON.parse(body.prompt);requests.push({body,prompt});return {ok:true,json:async()=>({done_reason:'stop',response:JSON.stringify(reply(prompt.evidence,requests.length,prompt))})};}});
 const res={code:200,status(n){this.code=n;return this;},setHeader(){},json(d){result=d;return this;}};
 await handler({socket:{remoteAddress:'127.0.0.1'},headers:{},body:{question,scope,window_minutes,conversation,use_model}},res);
 return {result,requests,code:res.code};
}
test('named rooms, floors, sensor IDs and multi-room comparisons use actual mapped scope',()=>{
 assert.equal(resolveAssistantScope('building','What changed in the open office during the last 15 minutes?'),'L02-OPEN');
 assert.equal(resolveAssistantScope('building','Has the washroom humidity recovered?'),'L04-WC');
 assert.equal(resolveAssistantScope('building','Show the electrical room'),'L05-ELEC');
 assert.equal(resolveAssistantScope('building','Compare CO₂ in the open office and meeting room'),'rooms:L02-OPEN,L03-MEET');
 assert.equal(pointsForScope('rooms:L02-OPEN,L03-MEET').length,10);
 assert.equal(resolveAssistantScope('building','Show Level 4 toilet humidity'),'L04-WC');
 assert.equal(resolveAssistantScope('building','Show L02-OPEN-TEMP-01'),office.code);
 assert.equal(pointsForScope(resolveAssistantScope('building','Compare L02-OPEN-TEMP-01 and L04-WC-HUM-01')).length,2);
 assert.equal(resolveAssistantScope('building','Show external rainfall'),'external');
 assert.equal(resolveAssistantScope('building','Does external rainfall affect washroom humidity?'),'L04-WC');
 assert.throws(()=>resolveAssistantScope('L02-OPEN','Show Level 4 toilet'),/conflict/i);
 assert.throws(()=>pointsForScope('rooms:L02-OPEN,FAKE'),/Unknown/);
});
test('natural-language duration overrides the UI default and rejects unsupported durations',()=>{
 assert.equal(resolveAssistantWindow('last 15 minutes',60),15);assert.equal(resolveAssistantWindow('past hour',15),60);
 assert.equal(resolveAssistantWindow('during the last 1.5 hours',60),90);assert.equal(resolveAssistantWindow('over the last 4 hours',15),240);
 assert.equal(resolveAssistantWindow('what changed recently?',15),15);
 assert.throws(()=>resolveAssistantWindow('last 5 hours',15));assert.throws(()=>resolveAssistantWindow('last 0 minutes',15));
});
test('15-minute named room request retrieves 181 points/channel and calls Qwen with cited derived change',async()=>{
 const {result,requests,code}=await ask('What changed in the open office during the last 15 minutes?',e=>{
  const t=find(e,/Open office — .*temperature.*Net change -0\.14/i);
  return draft('Temperature decreased by 0.14 °C.',[t.id]);
 });assert.equal(code,200,JSON.stringify(result));assert.equal(result.scope,'L02-OPEN');assert.equal(result.window_minutes,15);
 const current=result.facts.filter(f=>f.id.startsWith('latest:'));assert.equal(current.length,5);
 assert.ok(current.every(f=>f.location_code==='L02-OPEN'));
 const trends=result.facts.filter(f=>f.id.startsWith('history:'));assert.equal(trends.length,5);assert.ok(trends.every(f=>f.valid_count===181));
 assert.equal(trends.find(f=>f.point_code===office.code).change_value,-0.14);
 assert.equal(requests.length,1);assert.equal(result.model_used,true);assert.match(result.answer,/Qwen answer/);assert.match(result.answer,/0\.14/);
 assert.equal(requests[0].body.model,'qwen3:1.7b');assert.equal(requests[0].body.think,false);
 assert.ok(requests[0].prompt.evidence.every(f=>Object.keys(f).sort().join(',')==='id,text'));
 assert.doesNotMatch(requests[0].body.prompt,/TEMP-L03-OPEN-01|L04-WC/);
 assert.equal(requests[0].prompt.window_minutes,15);
});
test('multiple named rooms compare unicode CO₂ without unrelated channels',async()=>{
 const {result}=await ask('Compare CO₂ in the open office and meeting room',e=>draft('Both rooms have retrieved CO₂ readings.',[find(e,/Open office.*CO2/i).id,find(e,/Meeting room.*CO2/i).id]));
 assert.equal(result.scope,'rooms:L02-OPEN,L03-MEET');assert.deepEqual(result.facts.filter(f=>f.id.startsWith('latest:')).map(f=>f.category),['co2','co2']);assert.equal(result.model_used,true);
});
test('whole-building current questions retain 18 readings and balanced room trends',async()=>{
 const {result,requests}=await ask('Summarise the building',e=>draft('The toilet has an unresolved critical alert.',[find(e,/alert #104,/).id]));
 assert.equal(result.model_used,true);assert.equal(result.facts.filter(f=>f.id.startsWith('latest:')).length,18);
 assert.equal(new Set(result.facts.filter(f=>f.id.startsWith('history:')).map(f=>f.location_code)).size,5);
 assert.ok(!requests[0].prompt.evidence.some(f=>f.text.startsWith('Registered matching sensors')));
 assert.doesNotMatch(result.answer,/Check the linked leak sensor/);
});
test('whole-building change question retains trends from every location',async()=>{
 const {result}=await ask('What changed recently?',e=>draft('There are available trends across monitored locations.',[find(e,/Net change/).id]));
 assert.equal(result.facts.filter(f=>f.id.startsWith('history:')).length,18);
});
test('configured humidity limits are retrieved from existing definitions and distinct from observed extrema',async()=>{
 const {result,requests}=await ask('What is the current humidity in the washroom?',e=>draft('The washroom has an open critical alert.',[find(e,/alert #104,/).id]));
 assert.equal(result.scope,'L04-WC');const limits=result.facts.find(f=>f.id==='configured-monitoring-limits');assert.match(limits.text,/high limit 75 %RH/);assert.match(limits.text,/critical-high limit 90 %RH/);
 assert.match(limits.text,/not observed min\/max/);assert.match(requests[0].body.system,/Observed minimum and maximum are not normal limits/);
 assert.equal(result.model_used,true);assert.match(result.facts.find(f=>f.id==='current-alert-status').text,/alert #104/);
});
test('missing temperature on Level 4 is explicitly retrieved and still invokes Qwen',async()=>{
 const {result,requests}=await ask('What is the current temperature on Level 4?',e=>draft('No registered temperature sensor is available on this floor.',[find(e,/No registered indoor sensor for temperature/).id]));
 assert.equal(requests.length,1);assert.equal(result.model_used,true);assert.match(result.answer,/Measurement availability/);assert.equal(result.facts.filter(f=>f.id.startsWith('latest:')).length,0);
});
test('power meter inventory retains canonical registry, independent from previous room',async()=>{
 const {result,requests}=await ask('Which floor contains the power meter?',e=>draft('The power meter is on Level 05.',[find(e,/Registered matching sensors/).id]),{conversation:[{question:'Show Level 3 sensors',scope:'Level_03'}]});
 assert.equal(result.scope,'L05-ELEC');assert.equal(result.model_used,true);assert.deepEqual(requests[0].prompt.prior_questions,[]);
});
test('external rain retains evidence and invokes Qwen without indoor channels',async()=>{
 const {result,requests}=await ask('What is the current external rainfall?',e=>draft('External rainfall is 0 mm/h.',[find(e,/External virtual weather station/).id]));
 assert.equal(result.scope,'external');assert.equal(result.model_used,true);assert.equal(requests.length,1);assert.equal(result.facts.filter(f=>f.id.startsWith('latest:')).length,0);
});
test('genuinely unsupported measurement is rejected after two attempts',async()=>{
 const {result,requests}=await ask('What is the humidity in the washroom?',e=>draft('Humidity is 999.123 %RH.',[find(e,/L04-WC-HUM-01/).id]));
 assert.equal(requests.length,2);assert.equal(result.model_used,false);assert.match(result.model_failure.message,/unsupported_number/);assert.equal(result.model_attempts,2);
});
test('no-model diagnostic does not invoke inference; one sample does not claim a trend',async()=>{
 const {result,requests}=await ask('What changed recently in the open office?',()=>{throw Error('must not call')},{use_model:false,fixtureRows:rows.slice(-18)});
 assert.equal(requests.length,0);assert.equal(result.model_used,false);assert.match(result.facts.find(f=>f.id==='history:'+office.code).text,/Only one valid observation/);
 assert.equal(roundedChange(26.47,26.33,181),-.14);assert.equal(roundedChange(26.47,26.47,1),null);
});
test('explicit whole-building question is not overridden by previous scoped turn',async()=>{
 const {result}=await ask('Summarise the whole building',e=>draft('The building has retrieved sensor observations.',[find(e,/18 of 18/).id]),{conversation:[{question:'Show the toilet',scope:'L04-WC'}]});assert.equal(result.scope,'building');assert.equal(result.model_used,true);
});
