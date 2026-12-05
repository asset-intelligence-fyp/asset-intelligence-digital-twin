import {buildHeatmapBands} from './heatmapBands.js';
import {subdivideFootprint,sensorVicinity} from './heatmapField.js';
import {clipToFacade} from './heatmapFootprint.js';

// Use exported IFC room triangles, not a building-wide interpolated sheet.
// Unlinked sensor locations have a small, explicitly illustrative vicinity.
export function buildRoomHeatRegions(samples,footprints,floorGrid,elevation,metric){
 const groups=new Map();
 for(const sample of samples){
  const guid=footprints.sensors?.[sample.guid]?.roomGuid;
  const room=guid&&footprints.rooms?.[guid];
  const linked=room&&Array.isArray(room.positions)&&room.positions.length>=9&&Array.isArray(room.indices)&&room.indices.length>=3;
  const key=linked?'room:'+guid:'vicinity:'+sample.code;
  if(!groups.has(key))groups.set(key,{room:linked?room:null,samples:[]});
  groups.get(key).samples.push(sample);
 }
 const regions=[];
 for(const [key,group] of groups){
  let grid;
  if(group.room){
   grid=subdivideFootprint(group.room.positions,group.room.indices,3,.14);
  }else{
   const s=group.samples[0];
   if(!Number.isFinite(elevation))continue;
   const radius=1.35, y=elevation+.17;
   // Clip the local vicinity to the existing facade-contained floor mesh.
   // If the floor approximation omits the known marker, show only a small
   // local vicinity; this is not a measured room boundary.
   const hull=Array.from({length:20},(_,i)=>({x:s.x+radius*Math.cos(i*Math.PI/10),z:s.z+radius*Math.sin(i*Math.PI/10)}));
   grid={positions:[],normals:[],indices:[]};
   const source=floorGrid;
   if(source?.indices?.length)for(let i=0;i<source.indices.length;i+=3){
    const tri=source.indices.slice(i,i+3).map(k=>({x:source.positions[k*3],z:source.positions[k*3+2]}));
    if(tri.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.z)))continue;
    const poly=clipToFacade(tri,hull,0);
    for(let j=1;j<poly.length-1;j++){
     const a=poly[0],b=poly[j],c=poly[j+1];
     if(Math.abs((b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z))<1e-7)continue;
     const n=grid.positions.length/3;
     for(const p of [a,b,c]){grid.positions.push(p.x,y,p.z);grid.normals.push(0,1,0)}
     grid.indices.push(n,n+1,n+2);
    }
   }
   if(!grid.indices.length)grid=sensorVicinity([s.x,y,s.z],radius,24,2);
  }
  if(!grid.indices.length)continue;
  // Overall condition is a categorical room status, NOT an average of
  // incompatible measurements. A red reading/event must not be washed out.
  // Selected metrics retain local gradients unless an abnormal observation
  // is present; then the affected region is marked as a threshold concern.
  const worst=group.samples.reduce((a,b)=>a.score>=b.score?a:b);
  const alarm=group.samples.some(s=>s.abnormal===true);
  const inputs=(metric==='status'||alarm)?[{...worst,score:alarm?1:worst.score}]:group.samples;
  regions.push({key,grid,inputs,alarm});
 }
 return regions;
}

// Restore the facade-contained estimated floor field and add a distinct alert overlay.
// A floor estimate is not a measurement at every location. Keep the exact room
// footprint for abnormal sensors so that healthy neighbours cannot dilute it.
function raiseGrid(grid,dy){
 return {...grid,positions:grid.positions.map((v,i)=>i%3===1?v+dy:v)};
}
export function buildSensorHotspotBands(inputs,elevation,bandCount=32){
 const hotspots=[];
 for(const sample of inputs){
  // Show classic heatmap concentration mainly where there is genuine concern.
  const severe=sample.abnormal===true||sample.score>=.72;
  const warning=!severe&&sample.score>=.42;
  if(!severe&&!warning)continue;
  const radius=severe?2.35:1.75;
  const strength=severe?1:Math.min(1,Math.max(sample.score,.68));
  const grid=raiseGrid(sensorVicinity([sample.x,elevation+.10,sample.z],radius,28,4),severe?.08:.05);
  const bands=buildHeatmapBands(grid,[{...sample,score:strength}],bandCount)
   // Keep only the stronger inner bands so the hotspot looks concentrated.
   .filter(b=>b.index>=(severe?18:14))
   .map(b=>({...b,hotspot:true}));
  hotspots.push(...bands);
 }
 return hotspots;
}
export function buildFloorAndAlertBands(grid,inputs,footprints,elevation,metric,bandCount=32,base=buildHeatmapBands(grid,inputs,bandCount)){
 const local=buildRoomHeatRegions(inputs,footprints,grid,elevation,metric);
 const hotspots=buildSensorHotspotBands(inputs,elevation,bandCount);
 if(!base.length){
  const rooms=local.flatMap(r=>buildHeatmapBands(r.grid,r.inputs,bandCount));
  return [...rooms,...hotspots];
 }
 const highlights=local.filter(r=>r.alarm).flatMap(r=>{
  // A small vertical offset prevents coincident surfaces from z-fighting.
  const raised=raiseGrid(r.grid,.16);
  return buildHeatmapBands(raised,[{...r.inputs[0],score:1}],bandCount).map(b=>({...b,alarm:true}));
 });
 return [...base,...hotspots,...highlights];
}
