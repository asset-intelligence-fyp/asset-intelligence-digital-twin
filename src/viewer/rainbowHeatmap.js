import {buildHeatmapBands} from './heatmapBands.js';
import {buildRoomHeatRegions} from './roomHeatmapRegions.js';
import {interpolateWholeFloor} from './heatmapField.js';
const clamp=v=>Math.max(0,Math.min(1,v));
// Display-only radial influence in metres, not a physical humidity/heat model.
// Max rather than averaging prevents healthy sensors from cancelling an alarm.
export function rainbowScore(x,z,samples){
 if(!samples.length)return null;
 let score=.025;
 for(const s of samples){
  const peak=s.abnormal===true?1:clamp(s.score);
  const d=Math.max(0,Math.hypot(x-s.x,z-s.z)-.85);
  const sigma=s.abnormal===true?3.4:2.8;
  score=Math.max(score,peak*Math.exp(-.5*(d/sigma)**2));
 }
 return clamp(score);
}
export function buildRainbowBands(grid,inputs,footprints,elevation,metric,count=48){
 if(!inputs.length)return [];
 // Preserve the existing intensity interpretation of light and binary occupancy.
 const condition=!['light','occupancy'].includes(metric);
 const field=condition?rainbowScore:interpolateWholeFloor;
 if(grid?.indices?.length)return buildHeatmapBands(grid,inputs,count,field);
 // No guessed whole-floor sheet if XKT geometry was unavailable.
 return buildRoomHeatRegions(inputs,footprints,grid,elevation,metric).flatMap(r=>{
  const local=r.key.startsWith('room:')?inputs.filter(s=>footprints.sensors?.[s.guid]?.roomGuid===r.key.slice(5)):inputs.filter(s=>r.key==='vicinity:'+s.code);
  return buildHeatmapBands(r.grid,local,count,field);
 });
}
// Saturated colours, using the existing green-to-red condition semantics.
export function rainbowMaterialColours(count=48){
 const stops=[[0,[.035,.76,.30]],[.25,[.32,.90,.12]],[.50,[1,.85,.035]],[.75,[1,.35,.025]],[1,[1,.025,.065]]];
 return Array.from({length:count},(_,i)=>{
  const t=(i+.5)/count;
  for(let j=1;j<stops.length;j++){
   const [hi,b]=stops[j],[lo,a]=stops[j-1];
   if(t<=hi)return a.map((v,k)=>v+(b[k]-v)*(t-lo)/(hi-lo));
  }
  return stops.at(-1)[1];
 });
}
