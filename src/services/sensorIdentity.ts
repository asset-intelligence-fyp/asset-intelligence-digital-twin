// Presentation only. Never use these labels as database keys or API identifiers.
import registry from '../../shared/sensorRegistry.json';
const byCode = new Map(registry.map(p=>[p.code,p]));
export function sensorDisplayId(code:unknown, ifc?:unknown):string {
 const raw=typeof code==='string'?code:'';
 const mapped=byCode.get(raw);
 if(mapped)return mapped.ifcSensorId;
 if(typeof ifc==='string'&&ifc&&!ifc.startsWith('manual:'))return ifc;
 return raw||'—';
}
export function sensorFloorLabel(code:unknown, floor?:unknown):string {
 const f=byCode.get(typeof code==='string'?code:'')?.floor||(typeof floor==='string'?floor:'');
 return f?f.replaceAll('_',' '):code==='RAIN-EXT-01'?'External':'—';
}
export function sensorNarrative(text:string):string {
 // Preserve actual legacy provenance when explicitly labelled by the source.
 if(/\blegacy\b/i.test(text))return text;
 return text.replace(/(?<![A-Za-z0-9_-])(?:TEMP|RH|CO2|PIR|LUX|LEAK|PWR)-L03-[A-Z0-9-]+-01(?![A-Za-z0-9_-])/g,code=>byCode.get(code)?.ifcSensorId||code);
}
