/** Building Assistant retrieval only. No canned answers or model routing. */
import fs from 'node:fs';
import {registry} from './sensorContract.js';
import {pointsForScope,requestedFloors,resolveSpatialScope} from './spatialScope.js';
import {EXTERNAL_SCOPE,isExternalQuestion} from './externalWeather.js';
const definitions=JSON.parse(fs.readFileSync(new URL('../shared/sensorDefinitions.json',import.meta.url),'utf8'));
const aliases=[
 ['L02-OPEN',/\b(?:open[\s-]+office|office)\b/i],
 ['L03-MEET',/\b(?:meeting[\s-]+room|meeting|conference[\s-]+room)\b/i],
 ['L04-WC',/\b(?:wash[\s-]*room|rest[\s-]*room|bath[\s-]*room|toilet|WC)\b/i],
 ['L04-CLEAN',/\b(?:cleaning[\s-]+room|cleaner(?:'s)?[\s-]+room|janitor(?:'s)?[\s-]+room)\b/i],
 ['L05-ELEC',/\b(?:electrical[\s-]+room|power[\s-]+monitoring|power[\s-]+meter)\b/i],
];
const assets=new Set(registry.map(p=>p.assetId));
const whole=q=>/\b(?:whole|entire|all)\s+(?:building|floors|rooms|locations)\b|\bbuilding[\s-]wide\b/i.test(q);
function namedRooms(q){return aliases.filter(([a,re])=>assets.has(a)&&(re.test(q)||new RegExp('(?<![\\w-])'+a+'(?![\\w-])','i').test(q))).map(([a])=>a);}
function namedPoints(q){const words=new Set(q.toUpperCase().match(/[A-Z0-9]+(?:-[A-Z0-9]+)+/g)||[]);return registry.filter(p=>words.has(p.code.toUpperCase())||words.has(String(p.ifcSensorId).toUpperCase()));}
export function explicitlyScoped(q){return whole(q)||namedRooms(q).length>0||namedPoints(q).length>0||requestedFloors(q).length>0||isExternalQuestion(q);}
export function resolveAssistantScope(selected='building',question=''){
 const q=String(question), selectedPoints=pointsForScope(selected);
 if(!selectedPoints.length&&selected!==EXTERNAL_SCOPE)throw Error('Unknown evidence scope');
 const floors=requestedFloors(q), rooms=namedRooms(q), sensors=namedPoints(q);
 // Validate explicit floors even when a room or sensor is named.
 if(floors.length)resolveSpatialScope('building',q);
 if(whole(q)&&!floors.length&&!sensors.length)return 'building';
 const roomPoints=registry.filter(p=>rooms.includes(p.assetId));
 const conflict=()=>{throw Error('Question conflicts with the selected location or floor. Choose Whole building or a matching location.');};
 const allowed=p=>selected==='building'||selected===EXTERNAL_SCOPE||selectedPoints.some(s=>s.code===p.code);
 if(sensors.length===1){const p=sensors[0];if(!allowed(p)||(floors.length&&!floors.includes(p.floor))||(rooms.length&&!rooms.includes(p.assetId)))conflict();return p.code;}
 // Keep explicit multi-sensor comparisons scoped to the requested sensor IDs.
 if(sensors.length>1){if(sensors.some(p=>!allowed(p)||(floors.length&&!floors.includes(p.floor))))conflict();return 'points:'+sensors.map(p=>p.code).sort().join(',');}
 if(rooms.length){
  if(selectedPoints.length===1&&(selected===selectedPoints[0].code||selected===selectedPoints[0].ifcSensorId)&&rooms.length===1&&roomPoints.some(p=>p.code===selectedPoints[0].code)){if(floors.length&&!floors.includes(selectedPoints[0].floor))conflict();return selectedPoints[0].code;}
  if(roomPoints.some(p=>!allowed(p)||(floors.length&&!floors.includes(p.floor))))conflict();
  // Explicitly requested additional floors must not disappear silently.
  if(floors.some(f=>!roomPoints.some(p=>p.floor===f)))throw Error('For a mixed room/floor comparison select the floors or name each room explicitly.');
  return rooms.length===1?rooms[0]:'rooms:'+rooms.sort().join(',');
 }
 return resolveSpatialScope(selected,q);
}
export function resolveAssistantWindow(question,selected=60){
 const q=String(question);
 const hits=[...q.matchAll(/\b(?:last|past|previous|preceding)\s+(?:(\d+(?:\.\d+)?)\s*)?(?:simulated\s+)?(minutes?|mins?|hours?|hrs?|days?)\b/gi)];
 if(!hits.length)return selected;
 const windows=hits.map(m=>{const n=m[1]===undefined?1:Number(m[1]);return n*(/^h/i.test(m[2])?60:/^d/i.test(m[2])?1440:1);});
 if(windows.some(n=>!Number.isInteger(n)||n<1||n>240)||new Set(windows).size!==1||/\b(?:last|past|previous|preceding)\s+\d+(?:\.\d+)?\s*(?:hours?|hrs?)\s+and\s+\d+\s*min/i.test(q))throw Error('Use one recent history duration from 1 to 240 minutes, for example last 90 minutes.');
 return windows[0];
}
export function roundedChange(first,last,count){return count>1?Number((Number(last.toFixed(2))-Number(first.toFixed(2))).toFixed(2)):null;}
export function changeText(delta,unit){return delta===null?'Only one valid observation; no trend can be established.':`Net change ${delta>0?'+':''}${delta} ${unit==='%RH'?'percentage points (%RH)':unit}.`;}
export function ruleEvidence(points){
 const types=[...new Set(points.map(p=>p.sensorType))];
 const texts=types.map(type=>{const d=definitions[type]||{},unit=points.find(p=>p.sensorType===type)?.unit||'';const limits=[['low','low limit'],['high','high limit'],['criticalHigh','critical-high limit']].filter(([key])=>Number.isFinite(d[key])).map(([key,label])=>`${label} ${d[key]} ${unit}`);return `${type}: ${d.meaning||type}; ${limits.length?limits.join(', '):'no configured alert limits'}`;});
 return {id:'configured-monitoring-limits',category:'system',text:'Configured demonstration sensor limits (not universal comfort standards and not observed min/max). '+texts.join('. ')+'. Recorded alerts determine alert status; a limit is not itself an alert.'};
}
// Spread limited general summaries across locations rather than always choosing Level 02.
export function balancedTrends(trends,limit){
 const groups=new Map();for(const f of trends){const key=f.location_code||f.point_code||f.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}
 const out=[];while(out.length<limit&&[...groups.values()].some(g=>g.length)){for(const g of groups.values()){if(g.length&&out.length<limit)out.push(g.shift());}}return out;
}
const round=n=>Number.isFinite(n)?Number(n.toFixed(2)):null;
/** Keep the original text-only Qwen interface; remove repeated timestamps and registry detail
 * from ordinary questions. Every supplied record retains an evidence reference. */
export function compactModelFacts(facts,context={}){
 const q=String(context.question||'');
 const inventory=/\b(?:which|what|where|list|show|how many|count|inventory|registered|located|contains?)\b/i.test(q)&&/\b(?:sensors?|channels?|floor|floors|location|room|power meter|inventory|registered)\b/i.test(q);
 const hasReadings=facts.some(f=>f.id.startsWith('latest:')&&!f.missing);
 return facts.filter(f=>f.id!=='registered-channels'||inventory||!hasReadings).map(f=>{
  let text=f.text;
  // Preserve actual units, missing-state wording and the timestamp of each latest observation.
  if(f.id.startsWith('history:')&&!f.incident&&Number.isFinite(f.first_value)&&Number.isFinite(f.last_value)){
   const prefix=f.text.split(': ')[0];
   text=`${prefix}: first ${round(f.first_value)} ${f.unit}, last ${round(f.last_value)} ${f.unit}; ${changeText(f.change_value??null,f.unit)} Observed min ${round(f.min_value)}, max ${round(f.max_value)}, mean ${round(f.mean_value)} ${f.unit}; ${f.valid_count} valid, ${f.missing_count} missing. ${f.history_span||''}`;
  }
  return {...f,text};
 });
}
