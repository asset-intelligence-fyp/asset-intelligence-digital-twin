import {effectiveWeatherScene} from './simulationControlView.js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {demoHistory,readingsAt,scenarioReadings,DEFAULT_SCENARIO} from './experienceMath.js';
import sensorRegistry from '../../shared/sensorRegistry.json';
export const POINTS = sensorRegistry;
export type PointCode = string;
export type AssetId = string;
export const ASSETS: AssetId[] = [...new Set(POINTS.map(p=>p.assetId))];
export interface Reading { point_code:string; value:number|null; timestamp:string; quality:string; source:'random'|'http'|'stored'; received_at_utc?:string; trace?:{trace_id:string;batch_size:number} }
export interface EventRecord { id:number; title:string; level:'Critical'|'Warning'|'Info'; description:string; source:string; zone:string; time:string; acknowledged:boolean; synthetic:boolean;automatic?:boolean;resolved_at?:string|null;detector?:string;rule?:string;evidence?:Array<{point_code:string;value:number|null;timestamp:string;quality:string}>;point_code?:string;reading_snapshot?:{value:number|null;timestamp:string;quality:string} }
interface Bootstrap {storage?:string;simulation?:{replay_id:string|null};data?:{
  Alerts?:EventRecord[];
  Assets?: Array<{asset_id:string;asset_name:string;asset_type:string;status:string;ifc_global_id?:string;manufacturer?:string;model?:string}>;
  Maintenance_Events?: Array<{maintenance_id:number;asset_id:string;event_date:string;event_type:string;maintenance_status:string;description:string;location_name?:string;floor_level?:string;point_code?:string|null;annotation_position?:number[]|null;anchor_type?:string|null}>;
  Sensor_Readings?: Array<{point_code:string;value:number|null;latest_update:string;quality:string}>;
  Historical_Sensor_Readings?: Array<{point_code:string;value:number|null;timestamp:string;quality:string}>;
  Anomaly_Results?: Array<{anomaly_id:number;asset_id:string;point_code:string;timestamp:string;description?:string;severity?:string;anomaly_status?:string;anomaly_score?:number}>;
}};
export type Weather = 'clear'|'cloudy'|'rain'|'night';
type Mode = 'random'|'http';
type TwinContext = {
 weather:Weather;setWeather:(v:Weather)=>void;weatherMotion:boolean;setWeatherMotion:(v:boolean)=>void;
 mode:Mode;setMode:(v:Mode)=>void;running:boolean;setRunning:(v:boolean)=>void;intervalMs:number;setIntervalMs:(v:number)=>void;
 readings:Record<string,Reading>;history:Reading[];events:EventRecord[];acknowledge:(id:number)=>Promise<void>;addTestEvent:(code?:string)=>void;
 assets:NonNullable<NonNullable<Bootstrap['data']>['Assets']>;maintenance:NonNullable<NonNullable<Bootstrap['data']>['Maintenance_Events']>;
 liveHistory:Reading[];liveReadings:Record<string,Reading>;replayTime:number|null;setReplayTime:(time:number|null)=>void;demo:boolean;setDemo:(value:boolean)=>void;scenario:boolean;setScenario:(value:boolean)=>void;scenarioConfig:typeof DEFAULT_SCENARIO;setScenarioConfig:(value:typeof DEFAULT_SCENARIO)=>void;horizon:number;setHorizon:(value:number)=>void;selectedRoom:string;setSelectedRoom:(value:string)=>void;assistantOpen:boolean;setAssistantOpen:(value:boolean)=>void;
 backendConnected:boolean; storage:string; httpCoverage:number; resetSimulator:()=>void;
};
const TwinContext=createContext<TwinContext|null>(null);
const nowIso=()=>new Date().toISOString();
const round=(v:number)=>Math.round(v*100)/100;
export function readingLabel(code:string, reading?:Reading){
 if(!reading)return '—';
 if(reading.value===null)return 'Unavailable';
 const point=POINTS.find(p=>p.code===code);
 if(point?.sensorType==='occupancy')return reading.value===1?'Occupied':'Vacant';
 if(point?.sensorType==='water_leakage')return reading.value===1?'Leak detected':'Dry';
 return `${reading.value.toFixed(2)} ${POINTS.find(p=>p.code===code)?.unit||''}`.trim();
}
export function displayTime(date?:string){if(!date)return '—';const d=new Date(date);return Number.isNaN(+d)?date:d.toLocaleString();}
const centers:Record<string,number>={temperature:24,humidity:55,co2:650,occupancy:0,light:350,power:2.1,water_leakage:0};
const initial:Record<string,number>=Object.fromEntries(POINTS.map(p=>[p.code,centers[p.sensorType]??0]));
function nextValues(previous:Record<string,number>){
 return Object.fromEntries(POINTS.map(p=>{
  const old=previous[p.code]??initial[p.code],center=initial[p.code];
  const value=p.unit==='binary'?(p.sensorType==='water_leakage'?0:(Math.random()<.04?1-old:old)):round(Math.max(0,old+(center-old)*.08+(Math.random()-.5)*(p.sensorType==='co2'?30:p.sensorType==='light'?25:p.sensorType==='power'?.15:.5)));
  return [p.code,value];
 }));
}
function storeEvents(events:EventRecord[]){try{localStorage.setItem('twinlabs_test_events_v1',JSON.stringify(events.filter(e=>e.id<0).slice(0,100)))}catch{}}
function restoreEvents():EventRecord[]{try{const x=JSON.parse(localStorage.getItem('twinlabs_test_events_v1')||'[]');return Array.isArray(x)?x:[]}catch{return []}}
function fromDb(data:Bootstrap['data']){
 const readings:Reading[]=(data?.Sensor_Readings||[]).map(r=>({point_code:r.point_code,value:r.value===null?null:Number(r.value),timestamp:r.latest_update,quality:r.quality||'simulated',source:'stored'}));
 const history:Reading[]=(data?.Historical_Sensor_Readings||[]).slice(-18000).map(r=>({point_code:r.point_code,value:r.value===null?null:Number(r.value),timestamp:r.timestamp,quality:r.quality||'simulated',source:'stored'}));
 return {readings,history};
}
export function TwinProvider({children}:{children:ReactNode}){
 const [demo,setDemo]=useState(false),[demoStep,setDemoStep]=useState(0),[replayTime,setReplayTime]=useState<number|null>(null),[scenario,setScenario]=useState(false),[scenarioConfig,setScenarioConfig]=useState(DEFAULT_SCENARIO),[horizon,setHorizon]=useState(1),[selectedRoom,setSelectedRoom]=useState('L02-OPEN'),[assistantOpen,setAssistantOpen]=useState(false);
 const demoOrigin=useRef(Math.floor(Date.now()/900000)*900000);
 const [weather,setWeather]=useState<Weather>('clear');
 const [weatherMotion,setWeatherMotion]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
 const [mode,setModeState]=useState<Mode>('http');
 const [running,setRunning]=useState(true);
 useEffect(()=>{if(!demo||!running)return;const timer=setInterval(()=>setDemoStep(s=>s+1),3000);return()=>clearInterval(timer)},[demo,running]);
 const [intervalMs,setIntervalMs]=useState(3000);
 const [readings,setReadings]=useState<Record<string,Reading>>({});
 const [history,setHistory]=useState<Reading[]>([]);
 const [assets,setAssets]=useState<TwinContext['assets']>([]);
 const [maintenance,setMaintenance]=useState<TwinContext['maintenance']>([]);
 useEffect(()=>{
  let active=true,busy=false;
  async function refresh(){if(!active||busy)return;busy=true;try{const r=await fetch('/api/maintenance',{cache:'no-store'});if(!r.ok)return;const data=await r.json();if(active&&Array.isArray(data.rows))setMaintenance(data.rows)}catch{/* preserve last known records */}finally{busy=false}}
  void refresh();const timer=setInterval(()=>void refresh(),5000);return()=>{active=false;clearInterval(timer)};
 },[]);
 const [demoAcknowledged,setDemoAcknowledged]=useState<number[]>([]);
 const [events,setEvents]=useState<EventRecord[]>(restoreEvents);
 const [backendConnected,setBackendConnected]=useState(false);
 const [storage,setStorage]=useState('unknown');
 const [httpCoverage,setHttpCoverage]=useState(0);
 const generator=useRef({...initial});
 const alertRevision=useRef(0);
 const sourceSession=useRef<string|null|undefined>(undefined),sourceRevision=useRef(0);
 const seenEvents=useRef(new Set<string>());
 const [bootstrapVersion,setBootstrapVersion]=useState(0);
 const pendingTraces=useRef(new Map<string,{codes:Set<string>;size:number}>());
 // Client identifier for benchmark telemetry only; not an authentication token.
 // crypto.randomUUID is unavailable on plain-HTTP LAN origins in some browsers.
 const browserId=useRef(
  typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'
   ? crypto.randomUUID()
   : `lan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
 );
 useEffect(()=>{
  if(mode!=='http'||document.visibilityState!=='visible')return;
  const ready=[...pendingTraces.current].filter(([id,v])=>v.codes.size===v.size&&[...v.codes].every(code=>readings[code]?.trace?.trace_id===id)).map(([id])=>id);
  if(!ready.length)return;
  let second=0;const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>{
   if(document.visibilityState!=='visible')return;
   for(const id of ready){pendingTraces.current.delete(id);void fetch('/api/benchmarks/rendered',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({trace_id:id,client_id:browserId.current})}).catch(()=>{});}
  });});
  return()=>{cancelAnimationFrame(first);if(second)cancelAnimationFrame(second)};
 },[readings,mode]);
 const randomEventId=useRef(Math.min(0,...events.map(e=>e.id).filter(Number.isFinite))-1);
 const setMode=useCallback((value:Mode)=>{setModeState(value);setDemo(false);setReplayTime(null);setReadings({});setHistory([]);generator.current={...initial};},[]);
 const ingest=useCallback((batch:Reading[])=>{
  const accepted=batch.filter(x=>POINTS.some(p=>p.code===x.point_code)&&(Number.isFinite(x.value)||(x.value===null&&x.quality==='missing'))&&Boolean(x.timestamp));
  if(!accepted.length)return;
  setReadings(prev=>{const next={...prev};for(const row of accepted){const old=next[row.point_code];if(!old||Date.parse(row.timestamp)>Date.parse(old.timestamp)||(row.timestamp===old.timestamp&&row.trace))next[row.point_code]=row;}return next;});
  setHistory(prev=>{
   // Normal live batches are strictly newer than the retained history.
   // Sort/deduplicate only this small batch; preserve the original merge
   // for bootstrap, replay, overlaps and out-of-order data.
   const lastTime=prev.length?Date.parse(prev[prev.length-1].timestamp):NaN;
   if(accepted.length<=128&&Number.isFinite(lastTime)&&accepted.every(r=>Date.parse(r.timestamp)>lastTime)){
    const incoming=new Map(accepted.map(r=>[r.point_code+'|'+r.timestamp,r]));
    const tail=[...incoming.values()].sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
    return prev.slice(Math.max(0,prev.length+tail.length-30000)).concat(tail);
   }
   const map=new Map(prev.map(r=>[r.point_code+'|'+r.timestamp,r]));
   for(const r of accepted)map.set(r.point_code+'|'+r.timestamp,r);
   return [...map.values()].sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)).slice(-30000);
  });
 },[]);
 useEffect(()=>{
  let active=true;
  const fetchData=async()=>{
   const revision=sourceRevision.current,alertsAtStart=alertRevision.current;
   try{const response=await fetch('/api/bootstrap',{cache:'no-store'});if(!response.ok)throw new Error('API unavailable');
    const payload:Bootstrap=await response.json();if(!active||revision!==sourceRevision.current)return;
    const session=payload.simulation?.replay_id??null;
    if(sourceSession.current!==undefined&&sourceSession.current!==session)return;
    sourceSession.current=session;
    const data=payload.data;
    setBackendConnected(true);setStorage(payload.storage||'unknown');setAssets(data?.Assets||[]);
    const dbState=fromDb(data);
    if(mode==='http'){
      ingest(dbState.history);
      ingest(dbState.readings);
    }
    const incoming:EventRecord[]=(data?.Anomaly_Results||[]).map(item=>({
      id:item.anomaly_id,title:item.point_code+' · recorded anomaly',level:/critical|high/i.test(item.severity||'')?'Critical':/medium|warning/i.test(item.severity||'')?'Warning':'Info',
      description:item.description||'Recorded anomaly',source:item.asset_id,zone:'Whole building',time:item.timestamp,
      acknowledged:/acknowledged|closed/i.test(item.anomaly_status||''),synthetic:false
    }));
    setEvents(old=>{
     const remote=[...(data?.Alerts||[]),...incoming];
     if(alertRevision.current!==alertsAtStart)return [...new Map([...remote,...old].map(e=>[e.id,e])).values()].sort((a,b)=>b.id-a.id);
     return [...remote,...old.filter(e=>e.id<0)];
    });
   }catch{if(active)setBackendConnected(false)}
  };
  void fetchData();return()=>{active=false};
 },[ingest,mode,bootstrapVersion]);
 // Persistent alert history is independent of the simulator replay ID.
 useEffect(()=>{
  if(mode!=='http')return;
  let active=true,inFlight=false;
  const refresh=async()=>{
   if(!active||inFlight)return;
   inFlight=true;
   const revision=alertRevision.current;
   try{
    const response=await fetch('/api/alerts',{cache:'no-store'});
    if(!response.ok)return;
    const payload=await response.json() as {events?:EventRecord[]};
    if(!active||!Array.isArray(payload.events)||revision!==alertRevision.current)return;
    const remote=payload.events;
    if(!remote.every(e=>Number.isSafeInteger(e.id)&&e.id>0&&e.automatic===true))return;
    // Mark the snapshot as newer so an older bootstrap cannot erase it.
    alertRevision.current++;
    setEvents(old=>{
     const merged=new Map(old.filter(e=>!e.automatic).map(e=>[e.id,e]));
     for(const event of remote)merged.set(event.id,event);
     return [...merged.values()].sort((a,b)=>b.id-a.id);
    });
   }catch{/* Retain the last known events if the API is temporarily unavailable. */}
   finally{inFlight=false;}
  };
  void refresh();
  const timer=setInterval(()=>void refresh(),10000);
  return()=>{active=false;clearInterval(timer);};
 },[mode]);
 useEffect(()=>{
  let cancelled=false;
  const check=async()=>{try{const response=await fetch('/api/live-status',{cache:'no-store'});if(!response.ok)throw Error();const data=await response.json();if(!cancelled){setHttpCoverage(Number(data.received_points)||0);if(data.storage==='postgresql'||data.storage==='temporary_memory')setStorage(data.storage);const weather=data.producer?.simulation?.weather;
    const scene=effectiveWeatherScene(weather);
    if(weather)setWeather(scene)}}catch{if(!cancelled)setHttpCoverage(0)}};
  void check();const timer=setInterval(check,5000);return()=>{cancelled=true;clearInterval(timer)};
 },[]);
 useEffect(()=>{
  if(mode!=='http')return;
  const source=new EventSource('/api/events?format=batch');
  source.onopen=()=>setBootstrapVersion(v=>v+1);
  source.onerror=()=>setBackendConnected(false);
  source.addEventListener('resync',()=>setBootstrapVersion(v=>v+1));
  const reset=(session:string|null)=>{
   sourceSession.current=session;sourceRevision.current++;seenEvents.current.clear();pendingTraces.current.clear();setReadings({});setHistory([]);setReplayTime(null);setBootstrapVersion(v=>v+1);
  };
  source.addEventListener('source-reset',event=>{try{reset(JSON.parse((event as MessageEvent).data).replay_id??null)}catch{}});
  source.addEventListener('alert',event=>{try{const item=JSON.parse((event as MessageEvent).data) as EventRecord;if(!Number.isSafeInteger(item.id)||!POINTS.some(p=>p.code===item.point_code))return;alertRevision.current++;setEvents(old=>[item,...old.filter(e=>e.id!==item.id)].sort((a,b)=>b.id-a.id).slice(0,600));}catch{}});
  source.addEventListener('sensor-batch',event=>{
   try{
    const data=JSON.parse((event as MessageEvent).data);
    if(!Array.isArray(data.readings)||data.readings.length!==18||new Set(data.readings.map((r:Reading)=>r.point_code)).size!==18||!data.readings.every((r:Reading)=>POINTS.some(p=>p.code===r.point_code)&&(Number.isFinite(r.value)||(r.value===null&&r.quality==='missing'))&&Number.isFinite(Date.parse(r.timestamp))))return;
    if(sourceSession.current!==data.replay_id)reset(data.replay_id??null);
    if(seenEvents.current.has(data.event_id))return;
    seenEvents.current.add(data.event_id);if(seenEvents.current.size>256)seenEvents.current.delete(seenEvents.current.values().next().value!);
    const batch:Reading[]=data.readings.map((r:Reading)=>({...r,source:'http' as const,received_at_utc:data.producer?.received_at_utc}));
    for(const row of batch)if(row.trace?.trace_id){const trace=pendingTraces.current.get(row.trace.trace_id)||{codes:new Set<string>(),size:Number(row.trace.batch_size)};trace.codes.add(row.point_code);pendingTraces.current.set(row.trace.trace_id,trace);}
    if(pendingTraces.current.size>2000)pendingTraces.current.delete(pendingTraces.current.keys().next().value!);
    ingest(batch);setBackendConnected(true);
   }catch{/* reject malformed batches without substituting readings */}
  });
  return()=>source.close();
 },[mode,ingest]);
 useEffect(()=>{
  if(mode!=='random'||!running)return;
  const step=()=>{
   generator.current=nextValues(generator.current);
   const timestamp=nowIso();
   const points=POINTS.map(point=>({point_code:point.code,value:generator.current[point.code],timestamp,quality:'simulated',source:'random' as const}));
   ingest(points);
  };
  step();const timer=setInterval(step,intervalMs);return()=>clearInterval(timer);
 },[mode,running,intervalMs,ingest]);
 useEffect(()=>{storeEvents(events)},[events]);
 const acknowledge=useCallback(async(id:number)=>{
  if(demo&&[-10001,-10002].includes(id)){setDemoAcknowledged(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);return;}
  const item=events.find(e=>e.id===id);if(!item)return;
  if(item.automatic||!item.synthetic){
   const response=await fetch(`/api/anomalies/${id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:item.acknowledged?'Review':'Acknowledged'})});
   if(!response.ok)throw new Error(`Unable to update anomaly (${response.status})`);
   const saved=await response.json();setEvents(prev=>prev.map(e=>e.id===id?saved:e));return;
  }
  setEvents(prev=>prev.map(e=>e.id===id?{...e,acknowledged:!e.acknowledged}:e));
 },[events,demo]);
 const addTestEvent=useCallback((code?:string)=>{
  const point=POINTS.find(p=>p.code===code)||POINTS[0];
  const event: EventRecord = {
    id: randomEventId.current--,
    point_code:point.code,
    reading_snapshot:readings[point.code]?{value:readings[point.code].value,timestamp:readings[point.code].timestamp,quality:readings[point.code].quality}:undefined,
    title: `${point.code} · simulated threshold alert`,
    level: 'Warning',
    description: `Synthetic test alert for ${point.label}. No fault diagnosis is implied.`,
    source: point.assetId,
    zone: point.floor,
    time: readings[point.code]?.timestamp||nowIso(),
    acknowledged: false,
    synthetic: true
  };
  setEvents(prev => [event, ...prev].slice(0, 100));
 },[readings]);
 const resetSimulator=useCallback(()=>{generator.current={...initial};const timestamp=nowIso();const batch=POINTS.map(p=>({point_code:p.code,value:initial[p.code],timestamp,quality:'simulated',source:'random' as const}));setReadings(Object.fromEntries(batch.map(row=>[row.point_code,row])));setHistory(batch);setEvents(prev=>prev.filter(e=>!e.synthetic));},[]);
 const liveHistory:Reading[]=useMemo(()=>demo?demoHistory(POINTS,demoOrigin.current+demoStep*900000) as Reading[]:history,[demo,demoStep,history]);
 const liveReadings=useMemo(()=>demo?readingsAt(liveHistory,Infinity) as Record<string,Reading>:readings,[demo,liveHistory,readings]);
 const baseReadings=useMemo(()=>replayTime===null?liveReadings:readingsAt(liveHistory,replayTime) as Record<string,Reading>,[liveReadings,liveHistory,replayTime]);
 const shownReadings=useMemo(()=>scenario?scenarioReadings(baseReadings,POINTS,selectedRoom,scenarioConfig,horizon) as Record<string,Reading>:baseReadings,[baseReadings,scenario,selectedRoom,scenarioConfig,horizon]);
 const shownHistory=useMemo(()=>replayTime===null?liveHistory:liveHistory.filter(r=>Date.parse(r.timestamp)<=replayTime),[liveHistory,replayTime]);
 const demoEnd=demoOrigin.current;
 const displayEvents:EventRecord[]=demo?[-10001,-10002].map((id,i)=>({id,title:i?'Cooling schedule review · demo':'Review meeting CO₂ · demo',level:i?'Info':'Warning',description:i?'Illustrative review event for demonstration.':'Synthetic review marker; inspect timeline readings. No verified maintenance fault.',source:i?'L02-OPEN':'L03-MEET',zone:i?'Level_02':'Level_03',time:new Date(demoEnd-(i?8:4)*3600000).toISOString(),acknowledged:demoAcknowledged.includes(id),synthetic:true})):events;
 const displayMaintenance=demo?[{maintenance_id:-1,asset_id:'L03-MEET',event_date:new Date(demoEnd-86400000).toISOString(),event_type:'Demo record',maintenance_status:'Illustration',description:'Synthetic ventilation review for the guided demonstration; no physical work recorded.'}]:maintenance;
 const value=useMemo(()=>({weather,setWeather,weatherMotion,setWeatherMotion,mode,setMode,running,setRunning,intervalMs,setIntervalMs,readings:shownReadings,history:shownHistory,liveHistory,liveReadings,replayTime,setReplayTime,demo,setDemo,scenario,setScenario,scenarioConfig,setScenarioConfig,horizon,setHorizon,selectedRoom,setSelectedRoom,assistantOpen,setAssistantOpen,events:displayEvents,acknowledge,addTestEvent,assets,maintenance:displayMaintenance,backendConnected,storage,httpCoverage,resetSimulator}),
  [weather,weatherMotion,mode,running,intervalMs,shownReadings,shownHistory,liveHistory,liveReadings,replayTime,demo,scenario,scenarioConfig,horizon,selectedRoom,assistantOpen,displayEvents,displayMaintenance,events,acknowledge,addTestEvent,assets,maintenance,backendConnected,storage,httpCoverage,resetSimulator]);
 return <TwinContext.Provider value={value}>{children}</TwinContext.Provider>;
}
export function useTwin(){const context=useContext(TwinContext);if(!context)throw Error('TwinProvider is missing');return context;}
export function historyFor(history:Reading[],codes:string[],limit=80){return history.filter(r=>codes.includes(r.point_code)).slice(-limit);}


