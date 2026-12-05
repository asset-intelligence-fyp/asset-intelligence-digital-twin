const validPoint=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const validBounds=b=>!!b&&b.length===6&&Array.from(b).every(Number.isFinite)&&[0,1,2].every(i=>b[i+3]>b[i]);
// Use a mapped room only when it is on the annotation's own floor and contains
// the actual anchor (small wall offset tolerated). Otherwise focus locally.
export function maintenanceFrameBounds(row,points,navSensors,level,roomBoundsFor=()=>null){
 const p=row?.annotation_position;
 if(!validPoint(p)||!level||row.floor_level!==level.id||!Number.isFinite(level.elevation)||!Number.isFinite(level.ceiling)||level.ceiling<=level.elevation)return null;
 const candidates=points.filter(s=>s.floor===row.floor_level&&(s.code===row.point_code||s.assetId===row.asset_id)).sort((a,b)=>Number(b.code===row.point_code)-Number(a.code===row.point_code));
 for(const sensor of candidates){
  const mapped=navSensors.find(s=>s.guid===sensor.guid&&s.floor===row.floor_level);
  if(!mapped)continue;
  const exact=roomBoundsFor(sensor.guid),b=validBounds(exact)?exact:mapped.roomAabb;
  if(!validBounds(b)||![0,1,2].every(i=>p[i]>=b[i]-.65&&p[i]<=b[i+3]+.65))continue;
  const lo=Math.max(level.elevation-.15,b[1]-.2),hi=Math.min(level.ceiling,b[4]+.2);
  if(hi>lo)return [b[0]-.5,lo,b[2]-.5,b[3]+.5,hi,b[5]+.5];
 }
 // Wall-only / unlinked notes still focus precisely on the saved position.
 const y=Math.max(level.elevation,Math.min(level.ceiling,p[1]));
 return [p[0]-3.5,Math.max(level.elevation-.15,y-1.8),p[2]-3.5,p[0]+3.5,Math.min(level.ceiling,y+1.8),p[2]+3.5];
}
export function maintenanceClick(previous,id,now,windowMs=450){
 const double=previous?.id===id&&Number.isFinite(now)&&now>=previous.time&&now-previous.time<=windowMs;
 return {double,previous:double?null:{id,time:now}};
}
