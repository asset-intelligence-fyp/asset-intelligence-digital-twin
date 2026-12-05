// Viewer-only sensor anchor. All coordinates use the original BIM's metre/Y-up world space.
export const MODEL_ID='FYP_WholeBuilding_18Sensors';
export function wallAnchor(position,normal,eye,wallGuid,floor){
 if(!position||!normal||!eye||position.length!==3||normal.length!==3||!Array.from(position).every(Number.isFinite)||!Array.from(normal).every(Number.isFinite))return null;
 const length=Math.hypot(...normal);if(length<1e-7||Math.abs(normal[1]/length)>.25)return null;
 const h=Math.hypot(normal[0],normal[2]);let n=[normal[0]/h,0,normal[2]/h];
 // Mount on the side facing the editor camera, never inside the wall.
 if(n.reduce((s,v,i)=>s+v*(eye[i]-position[i]),0)<0)n=n.map(v=>-v);
 return {model_id:MODEL_ID,wall_guid:wallGuid,floor,position:Array.from(position),normal:n};
}
export function sensorTransform(anchor){
 const n=anchor.normal,p=anchor.position;
 return {position:p.map((v,i)=>v+n[i]*.065),rotation:[0,Math.atan2(n[0],n[2])*180/Math.PI,0]};
}
export function validatePlacement(value,level,limits){
 if(value===null||value===undefined)return null;
 const bad=()=>{throw Error('Invalid wall placement for the selected building and floor.');};
 if(!level||value.model_id!==MODEL_ID||value.floor!==level.id||typeof value.wall_guid!=='string'||!/^[0-9A-Za-z_$]{22}$/.test(value.wall_guid))return bad();
 const p=value.position,n=value.normal;
 if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||!Array.isArray(n)||n.length!==3||!n.every(Number.isFinite))return bad();
 if(Math.abs(n[1])>.001||Math.abs(Math.hypot(...n)-1)>.01||p[1]<level.elevation-.1||p[1]>level.ceiling+.1)return bad();
 if(p[0]<limits[0]||p[0]>limits[2]||p[2]<limits[1]||p[2]>limits[3])return bad();
 return {model_id:MODEL_ID,wall_guid:value.wall_guid,floor:level.id,position:p.map(v=>Math.round(v*1e5)/1e5),normal:[n[0]/Math.hypot(n[0],n[2]),0,n[2]/Math.hypot(n[0],n[2])]};
}
