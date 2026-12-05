// Live synthetic forecasting; separate from the January benchmark. Read-only database access.
import {registry} from './sensorContract.js';
const metrics={temperature:{prefix:'TEMP',unit:'°C',min:15,max:42},co2:{prefix:'CO2',unit:'ppm',min:420,max:5000},humidity:{prefix:'RH',unit:'%RH',min:20,max:100},energy:{prefix:'PWR',unit:'kW',min:0,max:30}};
const models=['qwen3:1.7b','qwen3:4b'];
const tools=['get_sensor_history','calculate_trends','get_operational_context'];
const STEP=300000, MIN_HISTORY=4;
// CONTEXT_AWARE_V2: mandatory evidence plus agent-selected supplementary retrieval.
const metricContext={
 co2:['headcount','ventilation_multiplier','day_type'],
 temperature:['ac_on','ac_setpoint_c','outdoor_temp_c','headcount','solar_w_m2','day_type'],
 humidity:['outdoor_humidity_pct','rainfall_mm_per_h','ac_on','outdoor_temp_c','headcount','day_type'],
 energy:['headcount','room_ac_states','ac_setpoint_c','ventilation_multiplier','outdoor_temp_c','solar_w_m2','day_type']
};
const guidance={co2:'Consider occupancy and ventilation together; zero current occupants does not guarantee an empty room in the future.',temperature:'Consider actual AC state, setpoint, outdoor temperature and occupancy. Setpoint is not the measured room temperature.',humidity:'Consider outdoor humidity, rain and actual AC state. Rain alone does not establish the indoor response.',energy:'Predict the legacy aggregate synthetic power proxy in kW, mapped to the Level 5 BIM marker, considering all simulated room occupancy and AC states. It is not a measured Level 5 load; energy is calculated separately.'};
const round=(n,d=2)=>Number(n.toFixed(d));
const finite=(n)=>typeof n==='number'&&Number.isFinite(n);
const safe=(n)=>finite(n)?n:null;
const target=(metric,room)=>{if(!Object.hasOwn(metrics,metric))throw Error('Select a supported metric');const kind=metric==='energy'?'power':metric;const point=registry.find(p=>p.sensorType===kind&&(metric==='energy'||p.assetId===room||p.simulatorRoomId===room));if(!point)throw Error('No monitored '+kind+' sensor in the selected BIM location');return point;};
const select=(metric,room)=>target(metric,room).code;
function contextFor(c,room,metric){
 const h=c.simulated_headcounts||{},a=c.simulated_ac_states||{},w=c.weather||{},o=c.operation||{};
 const keys=[...new Set(registry.filter(p=>p.sensorType==='occupancy').map(p=>p.simulatorRoomId))];
 const alias=target(metric,room).simulatorRoomId;
 const floor=metric==='energy';
 return {headcount:floor?(keys.every(k=>finite(h[k]))?keys.reduce((s,k)=>s+h[k],0):null):safe(h[alias]),
  ac_on:floor?null:safe(a[alias]),...(floor?{room_headcounts:Object.fromEntries(keys.map(k=>[k,safe(h[k])])),room_ac_states:Object.fromEntries(keys.map(k=>[k,safe(a[k])]))}:{}),
  ventilation_multiplier:safe(o.ventilation),ac_setpoint_c:safe(o.setpoint_c),ac_mode:o.ac_mode??null,attendance_factor:safe(o.attendance_factor),
  outdoor_temp_c:safe(w.outdoor_temp_c),outdoor_humidity_pct:safe(w.outdoor_humidity_pct),rainfall_mm_per_h:safe(w.rainfall_mm_per_h),solar_w_m2:safe(w.solar_radiation_w_m2),day_type:c.calendar?.day_type??null};
}
// Select actual observations nearest a five-minute grid anchored to the cutoff, without interpolation.
export function prepareSnapshot(raw,{metric,room,replay,cutoff}){
 const m=metrics[metric],t=Date.parse(cutoff);const rows=raw.map(r=>({t:new Date(r.timestamp).getTime(),value:r.quality==='synthetic'&&finite(r.value)&&r.value>=m.min&&r.value<=m.max?r.value:null,context:contextFor(r.context||{},room,metric)})).filter(r=>Number.isFinite(r.t)&&r.t<=t&&r.t>=t-12*STEP).sort((a,b)=>a.t-b.t);
 const latest=rows.at(-1);const observed=[];
 if(latest&&latest.t===t&&latest.value!==null){
  // Keep the contiguous, valid tail of actual simulator observations.
  // The supported simulation steps are 5, 60 and 300 seconds.
  let start=rows.length-1;
  while(start>0){
   const previous=rows[start-1],next=rows[start];
   if(previous.value===null||next.t-previous.t>STEP)break;
   start--;
  }

  // Select causal observations without requiring identical clock alignment.
  // Non-overlapping windows prevent reusing the same observation.
  for(let k=0;k<=12;k++){
   const at=t-k*STEP;let best=null;
   for(let i=start;i<rows.length;i++){
    const r=rows[i];
    if(r.t<=at&&at-r.t<STEP&&(!best||r.t>best.t))best=r;
   }
   if(!best||best.value===null)break;
   observed.unshift({timestamp:new Date(best.t).toISOString(),value:best.value,context:best.context});
  }
 }
 const current=observed.at(-1)||null;
 const contextReady=current&&current.context.headcount!==null&&current.context.ventilation_multiplier!==null&&(metric==='energy'?Object.values(current.context.room_ac_states).every(v=>v!==null):current.context.ac_on!==null);
 return {synthetic:true,replay_id:replay,cutoff:new Date(t).toISOString(),metric,room,point_code:select(metric,room),floor_level:target(metric,room).floor,location_code:target(metric,room).assetId,ifc_sensor_id:target(metric,room).ifcSensorId,unit:m.unit,observed,current,ready:observed.length>=MIN_HISTORY&&!!contextReady,history_minutes:observed.length?round((t-Date.parse(observed[0].timestamp))/60000,1):0,minimum_history_minutes:15,reason:!current?'Latest matching sensor observation is unavailable or invalid.':!contextReady?'Current headcount or AC/ventilation context is missing.':observed.length<MIN_HISTORY?'Collect at least 15 simulated minutes of uninterrupted sensor and operating history.':null};
}
export function retrieve(snapshot,tool){
 const rows=snapshot.observed;
 if(tool==='get_sensor_history')return rows.map(r=>({timestamp:r.timestamp,value:r.value}));
 if(tool==='get_operational_context')return rows.map(r=>({timestamp:r.timestamp,target_value:r.value,...Object.fromEntries(metricContext[snapshot.metric].map(k=>[k,r.context[k]??null]))}));
 if(tool==='calculate_trends'){
  const first=rows[0],last=rows.at(-1),v=rows.map(r=>r.value),minutes=(Date.parse(last.timestamp)-Date.parse(first.timestamp))/60000;
  return {window_minutes:minutes,first:first.value,last:last.value,min:Math.min(...v),max:Math.max(...v),mean:round(v.reduce((s,x)=>s+x,0)/v.length),change:round(last.value-first.value),change_per_minute:round((last.value-first.value)/minutes,4),headcounts:rows.map(r=>r.context.headcount)};
 }
 throw Error('Unknown retrieval tool');
}
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const str={type:'string'};
async function ollama(model,system,input,format){
 const host=new URL(process.env.TWINLABS_MONITOR_URL||process.env.OLLAMA_HOST||'http://127.0.0.1:11434');
 if(host.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(host.hostname)||host.username||host.password)throw Error('Use a local Ollama HTTP URL');
 const res=await fetch(new URL('/api/chat',host),{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(180000),body:JSON.stringify({model,stream:false,think:false,format,options:{temperature:0,num_ctx:6144,num_predict:1000},messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(input)}]})});
 if(!res.ok)throw Error(`Ollama HTTP ${res.status}. Verify the selected model is installed.`);
 const data=await res.json();return JSON.parse(data.message?.content||'');
}
export async function generate(snapshot,model,call=ollama){
 if(!snapshot.ready)throw Error(snapshot.reason||'Insufficient observations');
 const started=Date.now(),m=metrics[snapshot.metric],current=snapshot.current;
 const evidence=[{id:'CURRENT',data:current},{id:'BASELINE',data:{method:'persistence',value:current.value,meaning:'Repeat the latest observation at every horizon.'}}];
 const task={metric:snapshot.metric,point_code:snapshot.point_code,floor_level:snapshot.floor_level,location_code:snapshot.location_code,ifc_sensor_id:snapshot.ifc_sensor_id,unit:m.unit,cutoff:snapshot.cutoff,horizon_minutes:60,step_minutes:5,history_minutes:snapshot.history_minutes,source:'synthetic operational data',future_actuals_available:false};
 const trace=[];
 const addTool=(tool,source,reason)=>{const id=`TOOL-${trace.length+1}`;evidence.push({id,data:retrieve(snapshot,tool)});trace.push({id,tool,reason,source});};
 addTool('get_operational_context','required_context','Required time-aligned operating history for '+snapshot.metric+'; '+guidance[snapshot.metric]);
 // The model still chooses supplementary retrieval. Required context cannot be skipped.
 const plan=await call(model,'You are a building forecasting agent. Operational history has already been retrieved. Choose one or two distinct supplementary tools useful for this metric. Use the available evidence and do not retrieve future observations. Return JSON only.',{...task,evidence,available_tools:{get_sensor_history:'Recent measured/simulated target sensor samples',calculate_trends:'Numerical summary of recent target history',get_operational_context:'Already supplied; do not select again'}},obj({tools:{type:'array',items:{type:'string',enum:tools.filter(t=>t!=='get_operational_context')},minItems:1,maxItems:2},reason:str}));
 if(!Array.isArray(plan.tools)||plan.tools.length<1||plan.tools.length>2||new Set(plan.tools).size!==plan.tools.length||!plan.tools.every(t=>tools.includes(t)))throw Error('Model returned an invalid tool plan. Try again.');
 const additional=plan.tools.filter(t=>t!=='get_operational_context');
 if(!additional.length)throw Error('Model did not select a supplementary tool. Try again.');
 for(const tool of additional)addTool(tool,'llm_selected',String(plan.reason||'').slice(0,600));
 const supplementaryIds=trace
 .filter(t=>t.source==='llm_selected')
 .map(t=>t.id);

 const requestForecast=(feedback=[])=>call(model,'Forecast the selected target at +5,+10,...,+60 simulated minutes using only the supplied evidence. Return exactly 12 numerical values in chronological order. Assume current operations persist unless evidence justifies another explicit assumption. Do not claim measured future conditions, exact diagnosis, confidence intervals, or actual physical building data. Explain how relevant observed operating conditions influence your forecast, Return context_evidence_id as TOOL-1 and supplementary_evidence_id as one of the supplied agent-selected tool IDs. Be explicit about uncertainty in future occupancy, HVAC and weather. A flat forecast is acceptable if evidence supports it; never invent changes. Do not state numerical slopes or forecast changes in interpretation; the application calculates these directly. Energy target is aggregate synthetic power in kW, not kWh, mapped to a BIM marker rather than a verified floor meter. Return JSON only.',{...task,evidence,metric_guidance:guidance[snapshot.metric],
        required_citations:{
         context_evidence_id:'TOOL-1',
         supplementary_evidence_id:supplementaryIds
        },correction:feedback.length?{
      instruction:'Regenerate the complete forecast and correct every listed validation failure. Return valid JSON only.',
      failures:feedback
    }:undefined},obj({predictions:{type:'array',items:{type:'number',minimum:m.min,maximum:m.max},minItems:12,maxItems:12},interpretation:str,assumptions:{type:'array',items:str,maxItems:4},context_evidence_id:{
         type:'string',enum:['TOOL-1']
        },
        supplementary_evidence_id:{
         type:'string',enum:supplementaryIds
        }}));

 function validateForecast(result){
  const errors=[];

  if(!Array.isArray(result?.predictions)||
     result.predictions.length!==12)
   errors.push('Return exactly 12 numerical predictions.');
  else if(!result.predictions.every(
    v=>finite(v)&&v>=m.min&&v<=m.max))
   errors.push('All predictions must be finite numbers between '+m.min+' and '+m.max+' '+m.unit+'.');

  if(typeof result?.interpretation!=='string'||
     !result.interpretation.trim())
   errors.push('Return a non-empty interpretation.');

  if(!Array.isArray(result?.assumptions)||
     result.assumptions.length>4||
     !result.assumptions.every(x=>typeof x==='string'))
   errors.push('Return an assumptions array of up to four strings.');

  const ids=result?.evidence_ids;

  if(!Array.isArray(ids)||!ids.length||
     !ids.every(id=>evidence.some(e=>e.id===id)))
   errors.push('Use valid context_evidence_id and supplementary_evidence_id values from: '+evidence.map(e=>e.id).join(', '));

  if(!Array.isArray(ids)||!ids.includes('TOOL-1'))
   errors.push('Set context_evidence_id to TOOL-1.');

  if(!Array.isArray(ids)||!ids.some(id=>
     trace.some(t=>t.id===id&&t.source==='llm_selected')))
   errors.push('Set supplementary_evidence_id to one of: '+supplementaryIds.join(', ')+'');

  return errors;
 }

 let result=null;
 let failures=[];
 let llmCalls=1;

 for(let attempt=0;attempt<2;attempt++){
  llmCalls++;
  try{
   const proposal=await requestForecast(failures);
   result=proposal&&typeof proposal==='object'
    ?{...proposal,evidence_ids:[
      proposal.context_evidence_id,
      proposal.supplementary_evidence_id
     ]}
    :proposal;
   failures=validateForecast(result);
  }catch(error){
   if(!(error instanceof SyntaxError))throw error;
   failures=['Return syntactically valid JSON.'];
  }

  if(!failures.length)break;

  console.warn(
   '[Operational forecast]',
   snapshot.metric,model,
   'Attempt '+(attempt+1)+':',
   failures.join(' ')
  );
 }

 if(failures.length)
  throw Error('Model response failed validation after two attempts. '+failures.join(' '));

 const predictions=result.predictions.map((value,i)=>({timestamp:new Date(Date.parse(snapshot.cutoff)+(i+1)*STEP).toISOString(),value:round(value),baseline:current.value}));
 const first=predictions[0].value,last=predictions.at(-1).value,delta=round(last-current.value),min=Math.min(...predictions.map(p=>p.value)),max=Math.max(...predictions.map(p=>p.value));
 const calculated_summary=`From ${current.value} ${m.unit} at cutoff to ${last} ${m.unit} at +60 min (change ${delta>0?'+':''}${delta} ${m.unit}). First prediction: ${first} ${m.unit}; predicted range: ${min}–${max} ${m.unit}.`;
 return {...snapshot,status:'valid',model,calculated_summary,forecast_version:'context_aware_v2',generated_at:new Date().toISOString(),predictions,interpretation:result.interpretation.slice(0,1500),assumptions:result.assumptions.slice(0,4).map(x=>x.slice(0,400)),evidence_ids:result.evidence_ids,tool_trace:trace,llm_calls:llmCalls,tool_calls:trace.length,latency_ms:Date.now()-started,energy_kwh:snapshot.metric==='energy'?round(predictions.reduce((s,p)=>s+p.value/12,0),3):null};
}
export function registerOperationalForecast(app,{pool,schema,getSource}){
 if(!['twin18','digital_twin'].includes(schema))throw Error('Unsupported schema');
 let running=false;
 const local=(req,res,next)=>{const origin=req.headers.origin;if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||origin&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))return res.sendStatus(403);res.setHeader('Cache-Control','no-store');next();};
 async function snapshot(metric,room){
  const point=select(metric,room);
  if(!pool)throw Error('Operational forecasting requires PostgreSQL.');
  const source=getSource();if(source?.simulation?.kind!=='hybrid'||!source.replay_id||Date.now()-Date.parse(source.received_at_utc)>90000)throw Error('Start the running hybrid simulator and wait for incoming readings.');
  // Anchor to the exact accepted batch, not the simulator's separately formatted clock.
  const {rows}=await pool.query(`WITH cutoff_batch AS (SELECT reading_timestamp FROM ${schema}.simulation_context_history WHERE replay_id=$1 AND sequence=$3::bigint ORDER BY reading_timestamp DESC LIMIT 1) SELECT floor(extract(epoch FROM c.reading_timestamp)*1000)::float8 AS timestamp,c.context,r.reading_value::float8 AS value,r.quality FROM ${schema}.simulation_context_history c CROSS JOIN cutoff_batch b LEFT JOIN ${schema}.sensor_readings r ON r.replay_id=c.replay_id AND r.reading_timestamp=c.reading_timestamp AND r.point_code=$2 WHERE c.replay_id=$1 AND c.reading_timestamp BETWEEN b.reading_timestamp - interval '60 minutes' AND b.reading_timestamp ORDER BY c.reading_timestamp DESC LIMIT 4000`,[source.replay_id,point,source.sequence]);
  if(getSource()?.replay_id!==source.replay_id)throw Error('Simulation run changed. Refresh and retry.');
  if(!rows.length)throw Error('No saved context for the latest accepted batch. Check context history.');
  const cutoff=new Date(rows[0].timestamp).toISOString();
  const prepared=prepareSnapshot(rows,{metric,room,replay:source.replay_id,cutoff});
  if(!prepared.current)prepared.reason=`Latest saved batch has no usable matching ${point} reading (quality: ${rows[0].quality??'no matching sensor row'}; value: ${rows[0].value??'missing'}).`;
  return prepared;
 }
 app.get('/api/operational-forecast/status',local,async(req,res)=>{try{res.json(await snapshot(req.query.metric,req.query.room));}catch(e){res.status(503).json({error:e.message});}});
 app.post('/api/operational-forecast/generate',local,async(req,res)=>{
  const {metric,room,model}=req.body||{};if(!models.includes(model))return res.status(400).json({error:'Select a supported Qwen3 model.'});
  if(running)return res.status(429).json({error:'An operational forecast is already running.'});running=true;
  try{const s=await snapshot(metric,room);if(!s.ready)return res.status(409).json({error:s.reason});const f=await generate(s,model);if(getSource()?.replay_id!==s.replay_id)return res.status(409).json({error:'Simulation restarted during inference. Generate a new forecast.'});res.json(f);}catch(e){res.status(503).json({error:e.message});}finally{running=false;}
 });
}
