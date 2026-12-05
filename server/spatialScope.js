// Canonical BIM scope resolution. Legacy simulator IDs are NOT floor identifiers.
import {registry} from './sensorContract.js';
import {EXTERNAL_SCOPE,isExternalQuestion} from './externalWeather.js';
export const monitoredFloors=[...new Set(registry.map(p=>p.floor))].sort();
export const floorLabel=f=>String(f).replaceAll('_',' ');
export const pointLocation=p=>`${floorLabel(p.floor)} · ${p.locationLabel}`;
export const isFloorScope=scope=>monitoredFloors.includes(scope)||(typeof scope==='string'&&scope.startsWith('floors:'));
const normalizeFloor=n=>`Level_${String(Number(n)).padStart(2,'0')}`;
function scopeFloors(scope){return scope.startsWith('floors:')?scope.slice(7).split(','): [scope];}
export function pointMatchesScope(p,scope){
 if(typeof scope!=='string')return false;
 return scope==='building'||scope===p.assetId||scope===p.code||scope===p.ifcSensorId||(isFloorScope(scope)&&scopeFloors(scope).includes(p.floor))||(scope.startsWith('rooms:')&&scope.slice(6).split(',').includes(p.assetId))||(scope.startsWith('points:')&&scope.slice(7).split(',').includes(p.code));
}
export function pointsForScope(scope){
 if(typeof scope!=='string')throw Error('Unknown evidence scope');
 if(scope===EXTERNAL_SCOPE)return [];
 if(scope.startsWith('rooms:')&&scope.slice(6).split(',').some(a=>!registry.some(p=>p.assetId===a)))throw Error('Unknown monitored room');
 if(scope.startsWith('points:')&&scope.slice(7).split(',').some(a=>!registry.some(p=>p.code===a)))throw Error('Unknown monitored sensor');
 if(isFloorScope(scope)&&scopeFloors(scope).some(f=>!monitoredFloors.includes(f)))throw Error('Unknown monitored floor');
 return registry.filter(p=>pointMatchesScope(p,scope));
}
export function requestedFloors(question){
 const found=new Set();
 // A compact list such as “Levels 2 and 4” or “Level 02, Level 04”.
 for(const m of String(question).matchAll(/\b(?:levels?|floors?)\s*[_-]?\s*\d{1,2}\b(?:\s*(?:,|and\b|&|\/)\s*(?:(?:levels?|floors?)\s*[_-]?\s*)?\d{1,2}\b)*/gi)){
  for(const n of m[0].match(/\d{1,2}/g)||[])found.add(normalizeFloor(n));
 }
 // Standalone L04 is valid; do not misread TEMP-L03-WC-01 as a floor.
 for(const m of String(question).matchAll(/(?<![\w-])L(\d{2})(?![\w-])/gi))found.add(normalizeFloor(m[1]));
 return [...found].sort();
}
export function resolveSpatialScope(scope='building',question=''){
 scope=registry.find(p=>p.ifcSensorId===scope)?.code||scope;
 const original=pointsForScope(scope);
 if(!original.length&&scope!==EXTERNAL_SCOPE)throw Error('Unknown evidence scope');
 const requested=requestedFloors(question);
 const words=String(question).toUpperCase().match(/[A-Z0-9]+(?:-[A-Z0-9]+)+/g)||[];
 const named=registry.filter(p=>words.includes(p.ifcSensorId.toUpperCase())||words.includes(p.code.toUpperCase()));
 if(!requested.length&&named.length===1&&(scope==='building'||isFloorScope(scope))){if(!original.some(p=>p.code===named[0].code))throw Error('Sensor conflicts with selected floor');return named[0].code;}
 if(!requested.length)return isExternalQuestion(question)&&!(/\b(?:affect|influence|impact|indoor|washroom|toilet|cleaning|office|meeting)\b/i.test(question))?EXTERNAL_SCOPE:scope;
 const unsupported=requested.filter(f=>!monitoredFloors.includes(f));
 if(unsupported.length)throw Error(`No monitored sensor channels on ${unsupported.map(floorLabel).join(', ')}.`);
 if(scope!=='building'&&scope!==EXTERNAL_SCOPE&&!isFloorScope(scope)){
  const available=new Set(original.map(p=>p.floor));
  if(requested.some(f=>!available.has(f)))throw Error('Question conflicts with the selected room or sensor. Choose a floor or whole building scope.');
  return scope;
 }
 return requested.length===1?requested[0]:'floors:'+requested.join(',');
}
