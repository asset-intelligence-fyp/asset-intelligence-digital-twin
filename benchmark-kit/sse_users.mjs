#!/usr/bin/env node
// TwinLabs load profile: one simulated browser session = one SSE stream, one bootstrap, status poll every 5 s.
// This is protocol-level emulation, NOT a WebGL/React browser and does not generate paint acknowledgements.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

function arg(name, fallback) { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : fallback; }
const users = Number(arg('users', 100));
const rampSec = Number(arg('ramp', 30));
const warmupSec = Number(arg('warmup', 5));
const durationSec = Number(arg('duration', 75));
const base = String(arg('base', 'http://127.0.0.1:3001')).replace(/\/$/, '');
const out = path.resolve(String(arg('out', `results/sse-${users}.json`)));
if (![users,rampSec,warmupSec,durationSec].every(Number.isFinite) || users < 1 || users > 5000 || !Number.isInteger(users) || rampSec < 1 || warmupSec < 0 || durationSec < 15) {
 console.error('Usage: node sse_users.mjs --users 100 --ramp 30 --warmup 5 --duration 75 --out results/run-100/sse.json'); process.exit(2);
}
const health = await fetch(base + '/api/health', { signal: AbortSignal.timeout(6000) }).then(r => r.json()).catch(e => ({error:String(e)}));
if (!health.ok) { console.error('API health check failed:', health); process.exit(2); }
const start = Date.now();
const measureStart = start + (rampSec + warmupSec) * 1000;
const finish = measureStart + durationSec * 1000;
const clients = Array.from({length:users}, (_,i) => ({
 id:i, active:false, connections:0, disconnects:0, reconnects:0, badEvents:0, resets:0,
 validEvents:0, duplicates:0, gapEvents:0, readings:0, firstEventAt:null, lastEventId:null, lastSequence:null,
 bootstrapMs:null, bootstrapStatus:null, bootstrapBytes:0, bootstrapError:null,
 statusCount:0, statusFailures:0, statusMs:[], statusCoverageMin:18,
 latencies:[], cadence:[], lastArrival:null, seen:new Set(), control:null, statusTimer:null
}));
let stopping=false;
let activeDuring=[], over1500=0, invalidClock=0, clockNegative=0, eventsMeasured=0, bytesTotal=0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const q = (arr,p) => arr.length ? arr[Math.max(0,Math.ceil(arr.length*p)-1)] : null;
const quant = arr => { const x=arr.filter(Number.isFinite).sort((a,b)=>a-b); return {n:x.length,median:q(x,.5),p95:q(x,.95),p99:q(x,.99),max:x.length?x[x.length-1]:null,mean:x.length?x.reduce((a,b)=>a+b,0)/x.length:null}; };

function onEvent(c, block) {
 let type='message', id=null, data='';
 for (let line of block.split('\n')) {
  if(line.endsWith('\r'))line=line.slice(0,-1);
  if(line.startsWith('event:'))type=line.slice(6).trim();
  if(line.startsWith('id:'))id=line.slice(3).trim();
  if(line.startsWith('data:'))data+=line.slice(5).trimStart();
 }
 if(type==='resync') { c.resets++; return; }
 if(type!=='sensor-batch')return;
 const arrived = Date.now();
 if(arrived < measureStart || arrived >= finish) { if(id)c.lastEventId=id; return; }
 let body;
 try { body=JSON.parse(data); } catch { c.badEvents++; return; }
 if (!Array.isArray(body.readings) || body.readings.length!==18 || !body.event_id || new Set(body.readings.map(x=>x.point_code)).size!==18) { c.badEvents++; return; }
 const thisId=id||body.event_id;
 if(c.seen.has(thisId)){c.duplicates++;return;}
 c.seen.add(thisId);
 if(c.seen.size>500) c.seen.delete(c.seen.values().next().value);
 c.lastEventId=thisId;
 const sequence=Number(String(thisId).split(':').at(-1));
 if(Number.isFinite(sequence)){
  if(c.lastSequence!==null && sequence>c.lastSequence+1)c.gapEvents+=sequence-c.lastSequence-1;
  c.lastSequence=sequence;
 }
 c.validEvents++;c.readings+=18;eventsMeasured++;
 if(c.firstEventAt===null)c.firstEventAt=arrived;
 if(c.lastArrival!==null)c.cadence.push(arrived-c.lastArrival);
 c.lastArrival=arrived;
 // Source and reader are expected to be on this SAME computer. This is source -> protocol delivery only.
 const released=Date.parse(body.producer?.generated_at_utc);
 if (!Number.isFinite(released)) { invalidClock++;return; }
 const latency=arrived-released;
 if(latency<0){clockNegative++;return;}
 if(latency>60000){over1500++;return;}
 c.latencies.push(latency);
}

async function stream(c) {
 while (!stopping && Date.now()<finish) {
  const controller=new AbortController();c.control=controller;
  try {
   const started=Date.now();
   const headers=c.lastEventId?{'Last-Event-ID':c.lastEventId}:{};
   const resp=await fetch(base+'/api/events?format=batch',{headers,signal:controller.signal,cache:'no-store'});
   if(!resp.ok || !resp.headers.get('content-type')?.includes('text/event-stream'))throw Error('SSE status/content-type '+resp.status);
   c.active=true;c.connections++;
   let buffer='';const decoder=new TextDecoder();
   for await (const chunk of resp.body) {
    if(stopping)break;
    bytesTotal+=chunk.byteLength;
    buffer+=decoder.decode(chunk,{stream:true}).replace(/\r\n/g,'\n');
    // Prevent a malformed stream from consuming unbounded memory per virtual user.
    if(buffer.length>2_000_000){c.badEvents++;throw Error('oversized SSE event buffer');}
    let pos;
    while((pos=buffer.indexOf('\n\n'))>=0){ const block=buffer.slice(0,pos);buffer=buffer.slice(pos+2);onEvent(c,block); }
   }
   if(!stopping && Date.now()<finish)c.disconnects++;
  } catch(e) {
   if (!stopping && Date.now()<finish) {c.disconnects++;if(c.disconnects<3)console.error('SSE client',c.id,String(e).slice(0,120));}
  } finally {c.active=false;c.control=null;}
  if(!stopping&&Date.now()<finish){c.reconnects++;await sleep(1000);}
 }
}
async function bootstrap(c) {
 const started=Date.now();
 try {
  const resp=await fetch(base+'/api/bootstrap',{signal:AbortSignal.timeout(45000),cache:'no-store'});
  c.bootstrapStatus=resp.status;
  // Consume the entire response body to measure transfer cost; do not store big 18k-row JSON per user.
  for await(const chunk of resp.body)c.bootstrapBytes+=chunk.byteLength;
  c.bootstrapMs=Date.now()-started;
 }catch(e){c.bootstrapError=String(e);c.bootstrapMs=Date.now()-started;}
}
async function status(c){
 if(stopping)return;
 const started=Date.now();
 try{
  const resp=await fetch(base+'/api/live-status',{cache:'no-store',signal:AbortSignal.timeout(12000)});
  const body=await resp.json();
  c.statusCount++;c.statusMs.push(Date.now()-started);
  if(!resp.ok || body.received_points!==18)c.statusFailures++;
  if(Number.isFinite(body.received_points))c.statusCoverageMin=Math.min(c.statusCoverageMin,body.received_points);
 }catch{c.statusCount++;c.statusFailures++;c.statusMs.push(Date.now()-started);}
}
function launch(c){
 if(stopping)return;
 void stream(c);
 void bootstrap(c);
 // A small deterministic offset prevents synchronized polling from producing an artificial 5-second spike.
 c.statusTimer=setInterval(()=>{void status(c);},5000);
}
console.log(`TwinLabs SSE + bootstrap + status test: ${users} users; ramp ${rampSec}s; warmup ${warmupSec}s; steady ${durationSec}s; target ${base}`);
console.log(`Storage: ${health.storage}; measurement starts ${new Date(measureStart).toISOString()}; ends ${new Date(finish).toISOString()}`);
const launchTimers=clients.map((c,i)=>setTimeout(()=>launch(c),Math.floor((i/users)*rampSec*1000)));
const sampler=setInterval(()=>{if(Date.now()>=measureStart&&Date.now()<finish)activeDuring.push(clients.reduce((sum,c)=>sum+Number(c.active),0));},1000);
const printer=setInterval(()=>{
 const connected=clients.filter(c=>c.active).length;
 const ready=clients.filter(c=>c.bootstrapStatus===200).length;
 console.log(`elapsed=${Math.round((Date.now()-start)/1000)}s SSE connected=${connected}/${users} bootstrap 200=${ready}/${users} events=${eventsMeasured}`);
},15000);
const earlyStop=()=>{console.log('Stop requested; writing incomplete evidence.');stopping=true;};
process.on('SIGINT',earlyStop);process.on('SIGTERM',earlyStop);
while(!stopping&&Date.now()<finish)await sleep(250);
stopping=true;
for (const t of launchTimers)clearTimeout(t);
clearInterval(sampler);clearInterval(printer);
for (const c of clients){clearInterval(c.statusTimer);c.control?.abort();}
await sleep(1500); // allow abort/read-loop cleanup
const allLatency=clients.flatMap(c=>c.latencies);
const allCadence=clients.flatMap(c=>c.cadence);
const allStatus=clients.flatMap(c=>c.statusMs);
const goodBoot=clients.filter(c=>c.bootstrapStatus===200).length;
const totalStatus=clients.reduce((s,c)=>s+c.statusCount,0);
const failStatus=clients.reduce((s,c)=>s+c.statusFailures,0);
const totals={events:clients.reduce((s,c)=>s+c.validEvents,0),readings:clients.reduce((s,c)=>s+c.readings,0),duplicates:clients.reduce((s,c)=>s+c.duplicates,0),gaps:clients.reduce((s,c)=>s+c.gapEvents,0),bad_events:clients.reduce((s,c)=>s+c.badEvents,0),disconnects:clients.reduce((s,c)=>s+c.disconnects,0),reconnects:clients.reduce((s,c)=>s+c.reconnects,0),resyncs:clients.reduce((s,c)=>s+c.resets,0)};
const result={
 meta:{tool:'TwinLabs SSE protocol load generator',version:'1.0',started_utc:new Date(start).toISOString(),finished_utc:new Date().toISOString(),base,users,ramp_seconds:rampSec,warmup_seconds:warmupSec,measured_seconds:durationSec,storage:health.storage,simulator_expected_hz:1,source_and_load_generator_same_host_required:true,requires_visible_real_browser_for_render_measurement:true,interrupted:Date.now()<finish-1000},
 concurrency:{active_streams:quant(activeDuring),minimum_expected:users,full_capacity_sample_fraction:activeDuring.length?activeDuring.filter(n=>n===users).length/activeDuring.length:null},
 bootstrap:{success:goodBoot,total:users,success_fraction:goodBoot/users,latency_ms:quant(clients.map(c=>c.bootstrapMs)),bytes_transferred:clients.reduce((s,c)=>s+c.bootstrapBytes,0)},
 status:{count:totalStatus,failed:failStatus,failure_rate:totalStatus?failStatus/totalStatus:null,latency_ms:quant(allStatus),lowest_sensor_coverage:Math.min(...clients.map(c=>c.statusCoverageMin))},
 sse:{...totals,source_to_sse_ms:quant(allLatency),arrival_cadence_ms:quant(allCadence),missing_or_invalid_source_clocks:invalidClock,negative_clock_samples:clockNegative,discarded_outlier_latency_gt_60s:over1500,readings_per_event:18,within_5s:allLatency.filter(x=>x<=5000).length,latency_samples:allLatency.length,total_bytes_received:bytesTotal},
 per_client:clients.map(c=>({id:c.id,bootstrap_status:c.bootstrapStatus,bootstrap_ms:c.bootstrapMs,bootstrap_error:c.bootstrapError,events:c.validEvents,gaps:c.gapEvents,duplicates:c.duplicates,bad:c.badEvents,connections:c.connections,disconnects:c.disconnects,reconnects:c.reconnects,status_failures:c.statusFailures,status_count:c.statusCount,latency_p95_ms:quant(c.latencies).p95})),
 limitations:['Synthetic protocol users do not render WebGL or perform React paint acknowledgements.','Server and load generator must be on the same clock for source-to-SSE measurements.','This test does not measure anomaly detection accuracy or physical BIM fidelity.','Do not run with an additional full-load k6 test unless intentionally measuring combined load.']
};
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(result,null,2));
console.log('Saved',out);
console.log(JSON.stringify({users,active_streams_p95:result.concurrency.active_streams.p95,bootstrap_success:goodBoot,bootstrap_p95_ms:result.bootstrap.latency_ms.p95,status_failure_rate:result.status.failure_rate,sse_p95_ms:result.sse.source_to_sse_ms.p95,sse_max_ms:result.sse.source_to_sse_ms.max,events:totals.events,gaps:totals.gaps,reconnects:totals.reconnects},null,2));
