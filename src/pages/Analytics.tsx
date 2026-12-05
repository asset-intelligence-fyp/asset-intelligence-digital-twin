import { useEffect, useMemo, useState } from 'react';
import { OperationalForecast } from './OperationalForecast';
import { BrainCircuit, Database, ShieldCheck, Sparkles, ClipboardCheck, History, Info, Thermometer, Wind, Droplets, Zap } from 'lucide-react';
import { POINTS, useTwin, type Reading } from '../services/twin';

const metrics = {
  temperature: { label: 'Temperature', prefix: 'TEMP', unit: '°C', digits: 2, icon: Thermometer, target: 'Monthly mean of daily peak temperature (°C)', inputs: 'Outdoor temperature · Occupancy · HVAC operation' },
  co2: { label: 'CO₂', prefix: 'CO2', unit: 'ppm', digits: 0, icon: Wind, target: 'Monthly mean of daily peak CO₂ (ppm)', inputs: 'Occupancy · Recent CO₂ history · Ventilation · Operating schedule' },
  humidity: { label: 'Humidity', prefix: 'RH', unit: '%RH', digits: 2, icon: Droplets, target: 'Monthly mean of daily average humidity (%RH)', inputs: 'Outdoor humidity · Rainfall · HVAC operation' },
  energy: { label: 'Energy', prefix: 'PWR', unit: 'kW', digits: 2, icon: Zap, target: 'Monthly mean of daily energy use (kWh/day)', inputs: 'Floor power history · Occupancy · HVAC · Workday calendar' },
} as const;
type Metric = keyof typeof metrics;
type Room = string;
const timeLabel = (stamp: number) => new Date(stamp).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuching', hour: '2-digit', minute: '2-digit' });
const dateLabel = (stamp: number) => new Date(stamp).toLocaleString('en-GB', { timeZone: 'Asia/Kuching', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function ObservedChart({ rows, unit, digits, label }: { rows: Reading[]; unit: string; digits: number; label: string }) {
  const points = rows.map(r => ({ t: Date.parse(r.timestamp), v: r.value })).filter(r => Number.isFinite(r.t));
  const numeric = points.filter((r): r is { t: number; v: number } => typeof r.v === 'number' && Number.isFinite(r.v));
  if (!numeric.length) return <div className="af-empty" role="status">Collecting simulated sensor history…</div>;
  const lo = Math.min(...numeric.map(r => r.v)), hi = Math.max(...numeric.map(r => r.v));
  const pad = Math.max((hi - lo) * .15, unit === 'ppm' ? 20 : unit === 'kW' ? .1 : .5);
  const low = Math.max(0, lo - pad), high = Math.max(low + pad, hi + pad);
  const first = points[0].t, last = points[points.length - 1].t;
  const left = 80, right = 890, top = 20, bottom = 300;
  const x = (t: number) => last === first ? (left + right) / 2 : left + (t - first) / (last - first) * (right - left);
  const y = (v: number) => bottom - (v - low) / (high - low) * (bottom - top);
  // Break lines at missing values and discontinuities rather than inventing observations.
  const intervals = points.slice(1).map((r, i) => r.t - points[i].t).filter(n => n > 0).sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)] ?? 300000;
  const segments: {t:number;v:number}[][] = [];
  let segment: {t:number;v:number}[] = [];
  for (const p of points) {
    if (p.v === null || !Number.isFinite(p.v) || (segment.length && p.t - segment[segment.length - 1].t > median * 3)) {
      if (segment.length) segments.push(segment);
      segment = [];
    }
    if (typeof p.v === 'number' && Number.isFinite(p.v)) segment.push({t:p.t,v:p.v});
  }
  if (segment.length) segments.push(segment);
  const tickCount = first === last ? 1 : 5;
  return <div className="af-plot">
    <svg viewBox="0 0 920 344" role="img" aria-label={`${label}: observed simulated readings only; no forecast generated`}>
      {[0,1,2,3,4].map(i => { const v = high - (high - low) * i / 4; const yy = y(v); return <g key={i}><line x1={left} x2={right} y1={yy} y2={yy} stroke="currentColor" opacity=".13" strokeDasharray="4 5"/><text x={left-10} y={yy+4} textAnchor="end" fontSize="12" fill="currentColor" opacity=".72">{v.toFixed(digits)} {unit}</text></g>; })}
      {segments.map((s,i) => <g key={i}>{s.length > 1 && <polyline points={s.map(p=>`${x(p.t)},${y(p.v)}`).join(' ')} fill="none" stroke="#568bc8" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>}{s.filter((_,j)=>s.length<=20||j===s.length-1).map(p=><circle key={p.t} cx={x(p.t)} cy={y(p.v)} r="3.4" fill="#568bc8"><title>{dateLabel(p.t)} MYT · {p.v.toFixed(digits)} {unit}</title></circle>)}</g>)}
      {Array.from({length:tickCount},(_,i)=>first+(last-first)*i/Math.max(1,tickCount-1)).map(t=><text key={t} x={x(t)} y="325" textAnchor="middle" fontSize="12" fill="currentColor" opacity=".72">{timeLabel(t)}</text>)}
    </svg>
    <div className="af-chart-caption">{dateLabel(first)} – {dateLabel(last)} MYT · {numeric.length} available readings</div>
  </div>;
}

type Method = 'original' | 'structured' | 'analogue' | 'agentic';
const methodNames:Record<Method,string>={original:'Original prompt',structured:'Structured history',analogue:'Analogue RAG',agentic:'Agentic RAG'};
type Model = 'qwen3:1.7b' | 'qwen3:4b';
type Values = Record<Metric, number>;
type ResearchCase = {case_id:string;room_id:string;forecast_start:string;forecast_end_exclusive:string;observed_start:string;observed_end:string;history_days:number;weeks:{start:string;end:string;days:number;sensor_means:Values}[];reference:Values;calendar:{days:number;planned_workdays:number;public_holidays:number;future_actual_values_available:boolean}};
type Forecast = {status:'valid';case_id:string;model:Model;forecast_start:string;forecast_end_exclusive:string;generated_at:string;predictions:Values;interpretation:string;assumptions:string[];latency_ms:number;method:Method;tool_calls:number;llm_calls:number;evidence_ids:string[];citation_verified?:boolean;tool_trace:{id:string;tool:string;metric:string;window_days:number;reason:string;source:string}[]};
type Validation = {scope:string;valid_cases:number;scheduled_cases:number;by_metric:Record<Metric,{llm:{mae:number|null;rmse:number|null;n:number};last_31d:{mae:number|null}}>};
const storageKey='twinlabs-research-forecast-history-v2';
const getJson=async (url:string, init?:RequestInit)=>{const response=await fetch(url,init);const data=await response.json().catch(()=>({error:`HTTP ${response.status}: forecast API did not return JSON. Restart the website backend.`}));if(!response.ok)throw Error(data.error||`HTTP ${response.status}`);return data;};
const forecastUnit=(metric:Metric)=>metric==='energy'?'kWh/day':metrics[metric].unit;
const checkText:Record<Metric,string>={temperature:'Review cooling schedule, temperature trends and anticipated outdoor conditions.',co2:'Review occupancy patterns and ventilation performance; verify the CO₂ sensor if readings are inconsistent.',humidity:'Review outdoor humidity, rainfall context and HVAC dehumidification.',energy:'Review operating schedules and floor-level power demand.'};
function readForecasts():Forecast[]{try{const items=JSON.parse(localStorage.getItem(storageKey)||'[]');return Array.isArray(items)?items.filter((x:Forecast)=>x?.status==='valid'&&typeof x.generated_at==='string'&&['qwen3:1.7b','qwen3:4b'].includes(x.model)&&Object.keys(metrics).every(k=>Number.isFinite(x.predictions?.[k as Metric]))).slice(0,30):[];}catch{return [];}}
function ResearchChart({research,metric,forecast}:{research:ResearchCase;metric:Metric;forecast?:Forecast}){
 const vals=research.weeks.map(w=>w.sensor_means[metric]);const target=forecast?.predictions[metric];
 const all=typeof target==='number'?[...vals,target]:vals;
 const min=Math.min(...all),max=Math.max(...all),pad=Math.max((max-min)*.15,Math.abs(max)*.025,.1);
 const low=min-pad,high=max+pad,unit=forecastUnit(metric),digits=metrics[metric].digits;
 const left=90, right=670, fx=850, top=25, bottom=268;
 const x=(i:number)=>left+(right-left)*i/Math.max(1,vals.length-1),y=(v:number)=>bottom-(v-low)/(high-low)*(bottom-top);
 return <div className="af-plot"><svg viewBox="0 0 920 324" role="img" aria-label="Observed weekly means and separate January monthly forecast point">
 {[0,1,2,3,4].map(i=>{const v=high-(high-low)*i/4;return <g key={i}><line x1={left} x2={890} y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".13" strokeDasharray="4 5"/><text x={left-10} y={y(v)+4} textAnchor="end" fontSize="12" fill="currentColor">{v.toFixed(digits)}</text></g>})}
 <rect x="730" y={top} width="160" height={bottom-top} rx="5" fill="#4b987a" opacity=".07"/><line x1="730" x2="730" y1={top} y2={bottom} stroke="currentColor" opacity=".35" strokeDasharray="4 4"/>
 <polyline points={vals.map((v,i)=>`${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#568bc8" strokeWidth="2.4" strokeLinejoin="round"/>
 {vals.map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="#568bc8"><title>{research.weeks[i].start} to {research.weeks[i].end}: {v.toFixed(digits)} {unit}</title></circle>)}
 {research.weeks.map((w,i)=>i%3===0||i===vals.length-1?<text key={w.start} x={x(i)} y="289" textAnchor="middle" fontSize="11" fill="currentColor">{w.start.slice(5)}</text>:null)}
 {typeof target==='number'?<g><circle cx={fx} cy={y(target)} r="6" fill="#4b987a"/><text x={fx} y={Math.max(15,y(target)-13)} textAnchor="middle" fontSize="12" fill="currentColor">{target.toFixed(digits)}</text></g>:<text x="810" y="150" textAnchor="middle" fontSize="12" fill="currentColor">Not generated</text>}
 <text x="810" y="289" textAnchor="middle" fontSize="11" fill="currentColor">Jan 2026</text><text x="380" y="311" textAnchor="middle" fontSize="11" fill="currentColor">Historical weekly means · 2025</text><text x="810" y="311" textAnchor="middle" fontSize="11" fill="currentColor">Monthly forecast</text>
 </svg><div className="af-chart-caption">Weekly averages of the same daily metric; one separate monthly forecast, not a daily or hourly trajectory.</div></div>;
}
export function Analytics(){
 const [mode,setMode]=useState<'operational'|'research'>('operational');
 return <div className="af-page"><style>{css}</style><div className="af-tabs" role="group" aria-label="Forecast workspace" style={{gridTemplateColumns:'1fr 1fr',marginBottom:12}}><button type="button" aria-pressed={mode==='operational'} onClick={()=>setMode('operational')}>Operational forecast</button><button type="button" aria-pressed={mode==='research'} onClick={()=>setMode('research')}>Research benchmark</button></div><div hidden={mode!=='operational'}><OperationalForecast/></div><div hidden={mode!=='research'}><ResearchAnalytics/></div></div>;
}
function ResearchAnalytics(){
 const {readings,history,demo,replayTime}=useTwin();
 const [metric,setMetric]=useState<Metric>('temperature');const [room,setRoom]=useState<Room>(POINTS.find(p=>p.sensorType==='temperature')!.assetId);const [limit,setLimit]=useState(60);
 const [cases,setCases]=useState<ResearchCase[]>([]);const [caseId,setCaseId]=useState('');const [model,setModel]=useState<Model>('qwen3:4b');const [method,setMethod]=useState<Method>('agentic');
 const [forecasts,setForecasts]=useState<Forecast[]>(readForecasts);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [loadError,setLoadError]=useState('');const [validation,setValidation]=useState<Validation|null>(null);
 useEffect(()=>{let active=true;getJson('/api/research-forecast/cases').then(data=>{if(active){setCases(data.cases);setCaseId(data.cases[0]?.case_id||'');}}).catch(e=>{if(active)setLoadError(String(e.message||e));});return()=>{active=false;};},[]);
 useEffect(()=>{let active=true;setValidation(null);getJson(`/api/research-forecast/validation?model=${encodeURIComponent(model)}`).then(v=>{if(active)setValidation(v);}).catch(()=>{});return()=>{active=false;};},[model]);
 const research=cases.find(c=>c.case_id===caseId);const result=forecasts.find(f=>f.case_id===caseId&&f.model===model&&f.method===method);const m=metrics[metric];const Icon=m.icon;const unit=forecastUnit(metric);
 const liveTargets=POINTS.filter(p=>p.sensorType===(metric==='energy'?'power':metric));
 const target=liveTargets.find(p=>p.assetId===room)||liveTargets[0];
 const code=target?.code||'';
 const rows=useMemo(()=>history.filter(r=>r.point_code===code&&Number.isFinite(Date.parse(r.timestamp))).sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)).slice(-limit),[history,code,limit]);
 const current=readings[code];const mode=demo?'Demonstration data':replayTime!==null?'Replay view':'Simulated telemetry';
 const run=async()=>{if(!research||busy)return;setBusy(true);setError('');try{const f:Forecast=await getJson('/api/research-forecast/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({case_id:research.case_id,model,method})});if(f.status!=='valid'||f.case_id!==research.case_id||f.model!==model||f.method!==method||!Object.keys(metrics).every(k=>Number.isFinite(f.predictions?.[k as Metric])))throw Error('Invalid forecast response');setForecasts(old=>{const next=[f,...old].slice(0,30);try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{}return next;});}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
 const v=validation?.by_metric[metric];const fmt=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?n.toFixed(m.digits):'—';
 return <div className="analytics-page af-page"><style>{css}</style><section className="surface af-shell" aria-label="AI Forecasting">
 <header className="af-heading"><div><h1>AI Forecasting</h1><p>Predictive building intelligence · Frozen Qwen3 research</p></div><BrainCircuit size={25}/></header>
 <div className="af-notice"><Info size={15}/><span>Historical research mode: genuine local LLM inference on a prepared synthetic 90-day case. Forecast target: January 2026. This is not a prediction for the current simulator session.</span></div>
 <div className="af-section-head"><h2>Forecast Explorer</h2><span className="af-tag">Research · {methodNames[method]}</span></div>
 <div className="af-tabs" role="group" aria-label="Forecast metric">{(Object.keys(metrics) as Metric[]).map(k=><button type="button" key={k} aria-pressed={metric===k} onClick={()=>setMetric(k)}>{metrics[k].label}</button>)}</div>
 <div className="af-controls"><label>Historical case<select disabled={busy||!cases.length} value={caseId} onChange={e=>{setCaseId(e.target.value);setError('');}}>{!cases.length&&<option value="">Unavailable</option>}{cases.map(c=><option key={c.case_id} value={c.case_id}>{c.case_id} · {c.room_id} (legacy research zone)</option>)}</select></label><label>LLM model<select disabled={busy} value={model} onChange={e=>{setModel(e.target.value as Model);setError('');}}><option value="qwen3:4b">Qwen3 4B</option><option value="qwen3:1.7b">Qwen3 1.7B</option></select></label><label>Forecast method<select disabled={busy} value={method} onChange={e=>{setMethod(e.target.value as Method);setError('');}}>{(Object.keys(methodNames) as Method[]).map(k=><option key={k} value={k}>{methodNames[k]}</option>)}</select></label></div><p>Forecast target: January 2026 · monthly aggregate</p>
 {loadError&&<p role="alert">{loadError}</p>}
 <div className="af-run"><button className="dark-button" disabled={busy||!research} onClick={()=>void run()}>{busy?'Generating four metric forecasts…':`Generate ${methodNames[method]} forecast`}</button><small>Agentic mode allows up to three retrieval steps before final inference. No hidden test outcomes are supplied.</small></div>{error&&<div className="af-forecast-placeholder" role="alert">{error}</div>}
 <section className="af-panel"><div className="af-section-head"><div><h2>{m.label} Forecast</h2><p>{metric==='energy'?'Floor-level energy':research?.room_id?research.room_id+' (legacy research zone)':'Historical case'} · {m.target}</p></div><span className="af-unit">Unit: {unit}</span></div>
 <div className="af-values"><div><span>Last 31 historical days · mean</span><strong>{research?`${fmt(research.reference[metric])} ${unit}`:'Unavailable'}</strong><small>Same daily metric as the target</small></div><div><span>January monthly projection</span><strong>{result?`${fmt(result.predictions[metric])} ${unit}`:'Not generated'}</strong><small>{result?`${result.model} · issued ${dateLabel(Date.parse(result.generated_at))} MYT`:m.target}</small></div></div>
 <div className="af-legend"><span><i className="af-dot observed"/>Historical case</span><span><i className="af-dot projected"/>Monthly projection</span></div>
 {research?<ResearchChart research={research} metric={metric} forecast={result}/>:<div className="af-empty">No prepared case available.</div>}
 <div className="af-evidence"><div><Database size={16}/><div><h3>Forecast evidence</h3><p>{research?`${research.history_days} historical days (${research.observed_start} – ${research.observed_end}); occupancy, AC, rain, historical summaries and known future calendar/climate normals (${research.calendar.planned_workdays} planned workdays).`:'Historical case not loaded.'}</p></div></div><div><ShieldCheck size={16}/><div><h3>Archived benchmark validation · original prompt only</h3><p>{v&&validation?`${validation.valid_cases}/${validation.scheduled_cases} valid cases · MAE ${fmt(v.llm.mae)} ${unit} · RMSE ${fmt(v.llm.rmse)} ${unit} · last-31-day baseline MAE ${fmt(v.last_31d.mae)} ${unit}.`:'Archived evaluation unavailable.'} These are previous Method A synthetic backtest scores, not validation of Agentic RAG, this new inference or the live building.</p></div></div></div></section>
 <div className="af-insights-title"><div><h2>AI Forecast Insights</h2><p>Interpretation returned by the model for all four metrics</p></div><Sparkles size={20}/></div><section className="af-panel af-insight"><Icon size={20}/><div><h3>Model interpretation · {research?.case_id||'Research case'}</h3><p>{result?.interpretation||'Generate a forecast to see the actual model explanation.'}</p>{result&&<><small>Model assumptions (not independently verified): {result.assumptions.join(' · ')||'None reported'}</small><p>{methodNames[result.method]} · {result.llm_calls} LLM calls · {result.tool_calls} retrieval calls. Inference time: {(result.latency_ms/1000).toFixed(1)} s. No confirmed diagnosis or statistical confidence interval.</p></>}</div></section>
 {result&&result.method!=='original'&&<section className="af-panel"><h3>Retrieval and evidence trace</h3><p>Model-cited evidence IDs: {result.evidence_ids?.join(' · ')||'None verified'}. ID checks do not prove the interpretation is correct.</p>{result.tool_trace?.length?result.tool_trace.map(t=><div key={t.id}><strong>{t.id} · {t.tool.replace(/_/g,' ')}</strong><p>{t.metric} · {t.window_days} days · {t.source==='llm_selected'?'LLM selected':'Mandatory retrieval fallback'}</p><small>{t.reason}</small></div>):<p>Fixed evidence retrieval; no agent-selected tool calls.</p>}</section>}
 <div className="af-bottom"><section className="af-panel"><h3><ClipboardCheck size={16}/> Manager action</h3><p>{result?checkText[metric]:'Generate a forecast before reviewing suggested checks.'}</p>{result&&<small>Predefined operator checks, not an LLM diagnosis.</small>}</section><section className="af-panel"><h3><History size={16}/> Forecast history</h3><p>Latest saved runs for this case, model and method · browser-local only</p>{forecasts.filter(f=>f.case_id===caseId&&f.model===model&&f.method===method).slice(0,5).map((f,i)=><div key={f.generated_at+i}><strong>{fmt(f.predictions[metric])} {unit}</strong><small> · {dateLabel(Date.parse(f.generated_at))} MYT</small></div>)}{!result&&<small>No saved run yet.</small>}</section></div>
 <details className="af-panel"><summary>Live sensor readings · separate from research forecast</summary><p>{mode}. Not an input to the historical benchmark; operational forecasting is available in the separate Operational forecast workspace.</p><div className="af-controls"><label>Location<select value={target?.assetId||''} onChange={e=>setRoom(e.target.value as Room)} disabled={metric==='energy'}>{liveTargets.map(p=><option key={p.code} value={p.assetId}>{p.floor.replaceAll('_',' ')} · {p.locationLabel} · {p.ifcSensorId}</option>)}</select></label><label>Observed history<select value={limit} onChange={e=>setLimit(Number(e.target.value))}><option value={30}>Last 30 samples</option><option value={60}>Last 60 samples</option><option value={120}>Last 120 samples</option></select></label><div className="af-horizon"><span>Latest reading</span><strong>{typeof current?.value==='number'?`${fmt(current.value)} ${m.unit}`:'Unavailable'}</strong></div></div><ObservedChart rows={rows} unit={m.unit} digits={m.digits} label={m.label}/></details>
 </section></div>;
}
const css = `
.af-page .af-run{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.af-page .af-run button{padding:10px 15px;border-radius:9px}.af-page details summary{cursor:pointer;font-weight:600}.af-page details[open] summary{margin-bottom:12px}.af-page{max-width:1180px;margin:0 auto;color:var(--ink)}
.af-page .af-shell{padding:clamp(16px,2.5vw,30px);border-radius:18px;display:grid;gap:18px;min-width:0}
.af-page .af-heading,.af-page .af-section-head,.af-page .af-insights-title{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.af-page h1{font-size:23px;line-height:1.3;font-weight:650;letter-spacing:-.45px}
.af-page h2{font-size:17px;line-height:1.4;font-weight:650}.af-page h3{font-size:13px;font-weight:600;line-height:1.5}
.af-page p,.af-page small,.af-page .af-unit{color:var(--muted);font-size:12px;line-height:1.65}.af-page .af-heading p,.af-page .af-section-head p,.af-page .af-insights-title p{margin-top:4px}
.af-page .af-heading>svg,.af-page .af-insights-title>svg{color:var(--muted)}
.af-page .af-notice{display:flex;align-items:flex-start;gap:9px;color:var(--muted);font-size:12px;line-height:1.7;padding:8px 0}.af-page .af-notice svg{margin-top:3px}
.af-page .af-tag{font-size:10px;color:var(--muted);border:1px solid var(--border);border-radius:20px;padding:3px 9px;white-space:nowrap}
.af-page .af-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;border-bottom:1px solid var(--border);padding:0 0 10px}
.af-page .af-tabs button{font-size:13px;border:1px solid transparent;border-radius:18px;background:transparent;color:var(--muted);padding:8px 4px;white-space:nowrap}
.af-page .af-tabs button[aria-pressed=true]{background:color-mix(in srgb,var(--ink) 9%,var(--surface));color:var(--ink);border-color:var(--border);font-weight:600}
.af-page .af-tabs button:hover{color:var(--ink)}
.af-page .af-controls{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;align-items:start}.af-page .af-controls label,.af-page .af-horizon{font-size:11px;color:var(--muted);display:grid;gap:5px;min-width:0}.af-page .af-controls select{font:inherit;font-size:12px;min-height:36px;border:1px solid var(--border);border-radius:8px;color:var(--ink);background:var(--surface);padding:7px 9px;width:100%;min-width:0}.af-page .af-controls select:disabled{opacity:.6;cursor:not-allowed}.af-page .af-horizon strong{min-height:36px;display:flex;align-items:center;color:var(--ink);font-size:13px}
.af-page .af-panel{border:1px solid var(--border);border-radius:13px;padding:clamp(12px,2vw,20px);min-width:0;display:grid;gap:15px}
.af-page .af-values{display:grid;grid-template-columns:1fr 1fr;gap:12px}.af-page .af-values>div{border:1px solid var(--border);border-radius:10px;padding:12px;display:grid;gap:4px;min-width:0}.af-page .af-values span{font-size:11px;color:var(--muted)}.af-page .af-values strong{font-size:clamp(15px,2vw,22px);font-weight:600;font-variant-numeric:tabular-nums}
.af-page .af-legend{display:flex;gap:18px;flex-wrap:wrap;font-size:12px;color:var(--muted)}.af-page .af-legend span,.af-page .af-forecast-placeholder span{display:flex;align-items:center;gap:7px}.af-page .af-dot{width:9px;height:9px;border-radius:50%;display:inline-block;flex:none}.af-page .af-dot.observed{background:#568bc8}.af-page .af-dot.projected{background:#4b987a}
.af-page .af-plot{min-width:0;color:var(--muted)}.af-page .af-plot svg{width:100%;display:block;height:auto;min-height:160px}.af-page .af-chart-caption{text-align:center;font-size:11px;line-height:1.5;color:var(--muted)}.af-page .af-empty{display:grid;place-items:center;text-align:center;min-height:240px;color:var(--muted);font-size:13px}
.af-page .af-forecast-placeholder{border:1px dashed var(--border);border-radius:10px;padding:13px;display:grid;gap:5px;font-size:13px}.af-page .af-forecast-placeholder span{font-weight:550}
.af-page .af-evidence{border-top:1px solid var(--border);padding-top:15px;display:grid;gap:12px}.af-page .af-evidence>div,.af-page .af-insight{display:flex;align-items:flex-start;gap:10px}.af-page .af-evidence svg,.af-page .af-insight>svg{color:var(--muted);margin-top:2px}.af-page .af-insight h3{font-size:15px}.af-page .af-insight p{margin:5px 0}.af-page .af-insights-title{border-top:1px solid var(--border);padding-top:18px}.af-page .af-bottom{display:grid;grid-template-columns:1fr 1fr;gap:12px}.af-page .af-bottom .af-panel{gap:6px}.af-page .af-bottom h3{display:flex;align-items:center;gap:7px}
@media(max-width:720px){.af-page .af-controls{grid-template-columns:1fr 1fr}.af-page .af-horizon{grid-column:1/-1}.af-page .af-bottom{grid-template-columns:1fr}.af-page .af-unit{display:none}.af-page .af-tag{white-space:normal;text-align:center}.af-page .af-values{gap:7px}.af-page .af-values>div{padding:9px}}
`;
