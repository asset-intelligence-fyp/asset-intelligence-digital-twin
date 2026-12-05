import test from 'node:test';
import assert from 'node:assert/strict';
import {registry} from '../server/sensorContract.js';
import {registerBuildingAssistant} from '../server/buildingAssistant.js';
const at='2026-12-05T13:19:10.000Z', run='test-run';
const hum=registry.find(p=>p.ifcSensorId==='L04-WC-HUM-01');
const meet=registry.find(p=>p.ifcSensorId==='L03-MEET-HUM-01');
const power=registry.find(p=>p.ifcSensorId==='L05-ELEC-POWER-01');
assert.ok(hum&&meet&&power,'Test requires the integrated multi-floor registry');
const rows=registry.map(p=>({point_code:p.code,value:p===hum?89.23:p===meet?72.35:p===power?0.63:p.unit==='binary'?0:20,timestamp:at}));
rows.find(r=>r.point_code===power.code).value=0.63;
const alerts=[{id:97,point_code:hum.code,time:at,level:'Warning',replay_id:run,reading_snapshot:{value:89.23}}, {id:96,point_code:meet.code,time:at,level:'Warning',replay_id:'old-run',resolved_at:at,reading_snapshot:{value:75.01}}];
const source={replay_id:run,simulation:{weather:{timestamp:at,outdoor_temp_c:26.88,outdoor_humidity_pct:89.79,solar_radiation_w_m2:0,rainfall_mm_per_h:0,mode:'auto'},operation:{ac_mode:'auto',setpoint_c:24,ventilation:1,attendance_factor:1}}};
function mockDraft(text,ids,possible_explanations=[]){return {interpretation:[{text,evidence_ids:ids}],possible_explanations,recommended_checks:[]};}
async function ask(question,reply,{scope='building',conversation=[],use_model=true,fixtureAlerts=alerts}={}){
 let handler, result;const requests=[];
 const app={get(){},post(path,fn){if(path==='/api/assistant/building')handler=fn;}};
 registerBuildingAssistant(app,{getHistory:async()=>rows,getSource:()=>source,getAlerts:async()=>fixtureAlerts,fetchImpl:async(_url,opts)=>{const body=JSON.parse(opts.body);const prompt=JSON.parse(body.prompt);requests.push({body,prompt});const draft=reply(prompt.evidence,requests.length,prompt);return {ok:true,json:async()=>({done_reason:'stop',response:JSON.stringify(draft)})};}});
 const res={code:200,status(n){this.code=n;return this;},setHeader(){},json(d){result=d;return this;}};
 await handler({socket:{remoteAddress:'127.0.0.1'},headers:{},body:{question,scope,conversation,use_model}},res);
 assert.equal(res.code,200,JSON.stringify(result));return {result,requests};
}
const find=(e,type,sensor)=>e.find(f=>f.type===type&&(!sensor||f.sensor_id===sensor));
test('Qwen answers registry inventory; model receives canonical IDs, not legacy IDs',async()=>{
 const {result,requests}=await ask('Show all sensors on Level 3',e=>{const r=find(e,'registered_channels');assert.equal(r.count,5);return mockDraft(r.channels.map(c=>c.sensor_id).join(', '),[r.id]);});
 assert.equal(requests.length,1);assert.equal(result.model_used,true);assert.match(result.answer,/Qwen answer/);assert.match(result.answer,/L03-MEET-LIGHT-01/);assert.doesNotMatch(requests[0].body.prompt,/latest:|PIR-L03|TEMP-L03/);
});
test('Qwen answers power meter location after a Level 3 turn',async()=>{
 const {result,requests}=await ask('Which floor contains the power meter?',e=>{const r=find(e,'registered_channels');return mockDraft('L05-ELEC-POWER-01 is on Level 05.',[r.id]);},{conversation:[{question:'Show all sensors on Level 3',scope:'Level_03'}]});
 assert.equal(result.model_used,true);assert.equal(requests.length,1);assert.equal(requests[0].prompt.prior_questions.length,0);assert.match(result.answer,/Level 05/);
});
test('Active warning cannot be called normal by citing the measurement alone; corrected retry is accepted',async()=>{
 const {result,requests}=await ask('Are there any abnormal sensors on Level 4?',(e,n)=>{const m=find(e,'measurement',hum.ifcSensorId),a=find(e,'incident',hum.ifcSensorId);assert.equal(m.value,89.23);assert.equal(a.state,'open_current_run');return n===1?mockDraft('Humidity is within normal range for humidity.',[m.id]):mockDraft('The washroom humidity is 89.23 %RH with an open warning.',[m.id,a.id]);});
 assert.equal(requests.length,2);assert.match(requests[1].prompt.retry_instruction,/unsupported_normal_range_claim/);assert.equal(result.model_used,true);assert.match(result.answer,/open warning/);assert.match(result.answer,/Recorded alert status/);
});
test('Recovered Level 3 warning is not a current warning',async()=>{
 const {result,requests}=await ask('Show all sensors on Level 3',e=>{const a=find(e,'incident',meet.ifcSensorId);return mockDraft('The humidity sensor is currently in a warning state.',[a.id]);});
 assert.equal(requests.length,2);assert.equal(result.model_used,false);assert.equal(result.model_failure.code,'MODEL_RESPONSE_REJECTED');assert.doesNotMatch(result.answer,/currently in a warning state/);
});
test('Qwen must acknowledge unavailable Level 4 temperature instead of using setpoint',async()=>{
 const {result,requests}=await ask('What is the current temperature on Level 4?',(e,n)=>{const a=find(e,'measurement_availability');assert.ok(a.unregistered_metrics.includes('temperature'));return n===1?mockDraft('The temperature is 24 °C.',[a.id]):mockDraft('No temperature sensor is registered on the requested floor.',[a.id]);});
 assert.equal(requests.length,2);assert.equal(result.model_used,true);assert.match(result.answer,/No temperature sensor/);
});
test('External rainfall has a visible Qwen answer',async()=>{
 const {result,requests}=await ask('What is the current external rainfall?',e=>{const w=find(e,'external_weather');assert.equal(w.rainfall_mm_per_h,0);return mockDraft('External rainfall is 0 mm/h.',[w.id]);});
 assert.equal(requests.length,1);assert.equal(result.model_used,true);assert.match(result.answer,/Qwen answer\nExternal rainfall is 0 mm\/h/);
});
test('Unsupported normality in explanations is rejected too',async()=>{
 const {result}=await ask('Why might humidity be increasing on Level 4?',e=>{const m=find(e,'measurement',hum.ifcSensorId);return mockDraft('Humidity is 89.23 %RH.',[m.id],['Humidity is within normal range.']);});
 assert.equal(result.model_used,false);assert.match(result.model_failure.message,/unsupported_normal_range_claim/);
});
test('Explicit no-model diagnostic keeps stored-evidence fallback',async()=>{
 const {result,requests}=await ask('Show all sensors on Level 3',()=>{throw Error('should not call')},{use_model:false});assert.equal(requests.length,0);assert.equal(result.model_used,false);
});

test('Wrong BIM floor cannot be justified by a number in a sensor ID',async()=>{
 const {result,requests}=await ask('Which floor contains the power meter?',(e,n)=>{const r=find(e,'registered_channels');return mockDraft(n===1?'L05-ELEC-POWER-01 is on Level 01.':'L05-ELEC-POWER-01 is on Level 05.',[r.id]);});
 assert.equal(requests.length,2);assert.match(requests[1].prompt.retry_instruction,/floor_not_in_cited_evidence/);assert.equal(result.model_used,true);
});
