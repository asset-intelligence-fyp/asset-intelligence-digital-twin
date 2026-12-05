import {CloudRain,MapPin} from 'lucide-react';
import inventory from '../../shared/confirmedSensorInventory.json';
import {useSimulationSource} from './WeatherStation';
import './externalRainSensor.css';

const rain = inventory.external_rain;
export function matchesExternalRain(query:string){
 const text = `${rain.rain_sensor_id} ${rain.location_code} external outdoor weather station rainfall rain sensor precipitation`.toLowerCase();
 return query.trim().toLowerCase().split(/\s+/).every(term=>text.includes(term));
}
export function ExternalRainSensor({onHistory}:{onHistory?:()=>void} = {}){
 const source=useSimulationSource();
 const w=source?.simulation?.weather;
 const value=w?.rainfall_mm_per_h;
 const available=typeof value==='number'&&Number.isFinite(value)&&value>=0;
 const timestamp=w?.timestamp;
 const updated=available&&timestamp&&Number.isFinite(Date.parse(timestamp))?new Date(timestamp).toLocaleString('en-GB',{timeZone:'Asia/Kuching'}):null;
 return <section className="surface external-rain-sensor" aria-label="External rainfall sensor">
  <div className="external-rain-heading"><CloudRain size={22} aria-hidden="true"/><div><small>EXTERNAL WEATHER STATION</small><h2>{rain.rain_sensor_id}</h2><p>Rainfall · <MapPin size={13} aria-hidden="true"/> {rain.location_code} · Outside building</p></div></div>
  <div className="external-rain-reading"><small>Latest simulated rainfall</small><strong>{available?value.toFixed(2):'Unavailable'} {available&&<span>{rain.unit}</span>}</strong><small>{updated?`Observation: ${updated} MYT`:'No accepted weather observation available'}</small></div>
  <div className="external-rain-meta"><span>External · No floor · No IFC marker</span><small>Virtual weather context; separate from 18 BIM-linked channels.</small>{onHistory&&<button type="button" className="small-outline" onClick={onHistory}>View stored rainfall history</button>}</div>
 </section>;
}
