import {ExternalRainSensor,matchesExternalRain} from '../components/ExternalRainSensor';
import definitions from '../../shared/sensorDefinitions.json';
import { useState } from 'react';
import { Search } from 'lucide-react';
import { POINTS, ASSETS, readingLabel,displayTime,useTwin } from '../services/twin';
import {TelemetryChart} from '../components/TelemetryChart';
import {roomTitle,sensorTitle} from '../viewer/sensorPresentation.js';
import {Sparkline} from '../components/ValueMotion';
import {Eyebrow} from '../components/UI';
export function Sensors({initialCode}:{initialCode?:string}){
 const {readings,mode,history}=useTwin();
 const [search,setSearch]=useState('');const [asset,setAsset]=useState<string>('all');
 const [selected,setSelected]=useState<string>(initialCode||POINTS[0].code);
 const filtered=POINTS.filter(p=>(asset==='all'||p.assetId===asset||p.floor===asset)&&`${sensorTitle(p)} ${p.code} ${p.assetId} ${p.label} ${p.ifcSensorId} ${p.floor} ${p.floor.replaceAll('_',' ')}`.toLowerCase().includes(search.toLowerCase()));
 const definitionsByType:Record<string,{meaning:string;range:number[];low?:number;high?:number}>=definitions;
 const point=POINTS.find(p=>p.code===selected)||POINTS[0];
 return <div className="assets-page"><div className="page-heading assets-heading"><div><Eyebrow>LIVE SENSOR DATA</Eyebrow><h1>Sensor monitoring</h1><p>18 BIM-linked channels + 1 external rainfall channel · {mode==='random'?'synthetic random values':'HTTP simulator stream'}</p></div><div className="asset-tools"><label className="searchbox"><Search size={18}/><input aria-label="Search sensors" placeholder="Search sensors" value={search} onChange={e=>setSearch(e.target.value)}/></label><select className="twin-select" aria-label="Filter by asset" value={asset} onChange={e=>setAsset(e.target.value)}><option value="all">All locations</option><option value="external">External weather station</option>{[...new Set(POINTS.map(p=>p.floor))].sort().map(f=><option key={f} value={f}>{f.replaceAll('_',' ')}</option>)}{ASSETS.map(a=><option key={a} value={a}>{roomTitle(POINTS.find(p=>p.assetId===a)!)}</option>)}</select></div></div>
 {(asset==='all'||asset==='external')&&matchesExternalRain(search)&&<ExternalRainSensor/>}
 {asset!=='external'&&<div className="assets-grid"><section className="surface register-list"><div className="twin-sensors-header"><span>SENSOR</span><span>ASSET</span><span>CURRENT VALUE</span><span>UPDATED</span></div>{filtered.map(p=><button className={`twin-monitor-row ${p.code===selected?'row-selected':''}`} key={p.code} onClick={()=>setSelected(p.code)}><div><strong>{p.label}</strong><small>{p.ifcSensorId}</small></div><span>{roomTitle(p)}</span><code>{readingLabel(p.code,readings[p.code])}<Sparkline rows={history.filter(r=>r.point_code===p.code).slice(-30)}/></code><span>{displayTime(readings[p.code]?.timestamp)}</span></button>)}</section>
 <aside className="surface asset-detail"><div className="asset-detail-header"><div><Eyebrow>SENSOR DETAILS</Eyebrow><h2>{point.label}</h2><p>{roomTitle(point)} · {point.floor.replaceAll('_',' ')}</p></div></div><div className="asset-detail-body"><div className="twin-sensor-detail-value">{readingLabel(point.code,readings[point.code])}</div><p className="twin-small">Last received: {displayTime(readings[point.code]?.timestamp)}</p><p className="twin-small">Source: {mode==='random'?'Random simulation':'HTTP'}</p><p className="twin-small">IFC location: {point.assetId} · {point.floor}</p><p className="twin-small">Legacy historical room ID: {point.simulatorRoomId}</p><p className="twin-small">Mapping: demonstration alias; floor arrangements differ.</p><p className="twin-small">BIM marker: {point.guid||'Not assigned'}</p><p className="twin-small">Meaning: {definitionsByType[point.sensorType].meaning}</p><p className="twin-small">Demonstration alert bounds: {definitionsByType[point.sensorType].low??"No lower alarm"} / {definitionsByType[point.sensorType].high??"No upper alarm"} {point.unit}. These are prototype rules, not certified limits.</p><TelemetryChart codes={[point.code]} title={point.label}/></div></aside></div>}</div>;
}


