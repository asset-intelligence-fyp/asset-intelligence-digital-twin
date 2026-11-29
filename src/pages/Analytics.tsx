import { useMemo, useState } from 'react';
import { BrainCircuit, Database, ShieldCheck, Sparkles, ClipboardCheck, History, Info, Thermometer, Wind, Droplets, Zap } from 'lucide-react';
import { useTwin, type Reading } from '../services/twin';

const metrics = {
  temperature: { label: 'Temperature', prefix: 'TEMP', unit: '°C', digits: 2, icon: Thermometer, target: 'Monthly mean of daily peak temperature (°C)', inputs: 'Outdoor temperature · Occupancy · HVAC operation' },
  co2: { label: 'CO₂', prefix: 'CO2', unit: 'ppm', digits: 0, icon: Wind, target: 'Monthly mean of daily peak CO₂ (ppm)', inputs: 'Occupancy · Recent CO₂ history · Ventilation · Operating schedule' },
  humidity: { label: 'Humidity', prefix: 'RH', unit: '%RH', digits: 2, icon: Droplets, target: 'Monthly mean of daily average humidity (%RH)', inputs: 'Outdoor humidity · Rainfall · HVAC operation' },
  energy: { label: 'Energy', prefix: 'PWR', unit: 'kW', digits: 2, icon: Zap, target: 'Monthly mean of daily energy use (kWh/day)', inputs: 'Floor power history · Occupancy · HVAC · Workday calendar' },
} as const;
type Metric = keyof typeof metrics;
type Room = 'OPEN' | 'MEET';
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

export function Analytics() {
  const { readings, history, demo, replayTime } = useTwin();
  const [metric, setMetric] = useState<Metric>('temperature');
  const [room, setRoom] = useState<Room>('OPEN');
  const [limit, setLimit] = useState(60);
  const m = metrics[metric];
  const code = metric === 'energy' ? 'PWR-L03-PWR-POINT-01' : `${m.prefix}-L03-${room}-01`;
  const location = metric === 'energy' ? 'Floor-level power meter' : room === 'OPEN' ? 'Open office' : 'Meeting room';
  const current = readings[code];
  const rows = useMemo(() => history.filter(r=>r.point_code===code && Number.isFinite(Date.parse(r.timestamp))).sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)).slice(-limit),[history, code, limit]);
  const Icon = m.icon;
  const mode = demo ? 'Demonstration data' : replayTime !== null ? 'Replay view' : 'Simulated sensor data';
  return <div className="analytics-page af-page">
    <style>{css}</style>
    <section className="surface af-shell" aria-label="AI Forecasting">
      <header className="af-heading"><div><h1>AI Forecasting</h1><p>Predictive building intelligence · Qwen3 research integration</p></div><BrainCircuit size={25}/></header>
      <div className="af-notice"><Info size={15}/><span>Forecasting interface is ready for integration. The observed chart uses {mode.toLowerCase()}; no future values are generated yet.</span></div>
      <div className="af-section-head"><h2>Forecast Explorer</h2><span className="af-tag">Integration preview</span></div>
      <div className="af-tabs" role="group" aria-label="Forecast metric">{(Object.keys(metrics) as Metric[]).map(k=><button type="button" key={k} aria-pressed={metric===k} onClick={()=>setMetric(k)}>{metrics[k].label}</button>)}</div>
      <div className="af-controls"><label>Location<select value={room} onChange={e=>setRoom(e.target.value as Room)} disabled={metric==='energy'}><option value="OPEN">Open office</option><option value="MEET">Meeting room</option></select>{metric==='energy'&&<small>Energy uses one floor-level meter.</small>}</label><label>Observed history<select value={limit} onChange={e=>setLimit(Number(e.target.value))}><option value={30}>Last 30 samples</option><option value={60}>Last 60 samples</option><option value={120}>Last 120 samples</option></select></label><div className="af-horizon"><span>Planned forecast horizon</span><strong>One month</strong></div></div>
      <section className="af-panel">
        <div className="af-section-head"><div><h2>{m.label} Forecast</h2><p>{location} · {metric==='energy'?'Observed power and monthly energy outlook':'Observed sensor history and monthly outlook'}</p></div><span className="af-unit">Unit: {m.unit}</span></div>
        <div className="af-values"><div><span>Latest observed {metric==='energy'?'power':'reading'}</span><strong>{typeof current?.value==='number'&&Number.isFinite(current.value)?`${current.value.toFixed(m.digits)} ${m.unit}`:'Unavailable'}</strong><small>{current?dateLabel(Date.parse(current.timestamp))+' MYT':'No reading yet'}</small></div><div><span>Next-month projection</span><strong>Not generated</strong><small>{m.target}</small></div></div>
        <div className="af-legend"><span><i className="af-dot observed"/>Observed</span><span><i className="af-dot projected"/>Forecast (pending)</span></div>
        <ObservedChart rows={rows} unit={m.unit} digits={m.digits} label={m.label}/>
        <div className="af-forecast-placeholder"><span><i className="af-dot projected"/> No forecast available</span><p>After the forecasting backend is connected, this section will display the actual monthly aggregate. A daily or hourly forecast line requires a separate model output and validation.</p></div>
        <div className="af-evidence"><div><Database size={16}/><div><h3>Planned forecast inputs</h3><p>{m.inputs}</p></div></div><div><ShieldCheck size={16}/><div><h3>Forecast validation</h3><p>Not yet evaluated through this website. The final integration will show the model, generation time, reference history coverage, MAE/RMSE and comparison with baseline forecasts for the same target.</p></div></div></div>
      </section>
      <div className="af-insights-title"><div><h2>AI Forecast Insights</h2><p>Interpretations derived from genuine forecast evidence</p></div><Sparkles size={20}/></div>
      <section className="af-panel af-insight"><Icon size={20}/><div><h3>{m.label} Forecast · Key finding</h3><p>No LLM forecast has been generated. An interpretation will be shown here once the selected metric has a valid prediction and supporting evidence.</p><small>No automated diagnosis or forecast is claimed.</small></div></section>
      <div className="af-bottom"><section className="af-panel"><h3><ClipboardCheck size={16}/> Manager action</h3><p>Forecast-specific recommended checks will appear after the evidence has been evaluated.</p></section><section className="af-panel"><h3><History size={16}/> Forecast history</h3><p>No forecasts are recorded by this page yet. Future predictions should be stored with their issue date and compared with subsequent observations.</p></section></div>
    </section>
  </div>;
}

const css = `
.af-page{max-width:1180px;margin:0 auto;color:var(--ink)}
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
