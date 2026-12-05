import {clipToFacade} from './heatmapFootprint.js';

const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
export function worldHull(points){
 const p=[...points].filter(v=>Number.isFinite(v.x)&&Number.isFinite(v.z)).sort((a,b)=>a.x-b.x||a.z-b.z);
 const u=p.filter((v,i)=>!i||Math.hypot(v.x-p[i-1].x,v.z-p[i-1].z)>1e-6);
 if(u.length<3)return [];
 const lower=[],upper=[];
 for(const v of u){while(lower.length>=2&&cross(lower.at(-2),lower.at(-1),v)<=1e-9)lower.pop();lower.push(v)}
 for(const v of [...u].reverse()){while(upper.length>=2&&cross(upper.at(-2),upper.at(-1),v)<=1e-9)upper.pop();upper.push(v)}
 return lower.slice(0,-1).concat(upper.slice(0,-1));
}
// xeokit 2.6.114 exposes getGeometryData on SceneModelEntity. Verify its
// positions agree with the entity's world AABB before using the geometry.
export function readWorldGeometry(entity){
 if(!entity||typeof entity.getGeometryData!=='function')return null;
 try{
  const data=entity.getGeometryData(),p=data?.positions,i=data?.indices,b=entity.aabb;
  if(!p?.length||p.length%3||!i?.length||i.length%3||!b||b.length!==6||!Array.from(b).every(Number.isFinite))return null;
  if(!Array.from(i).every(k=>Number.isInteger(k)&&k>=0&&k<p.length/3))return null;
  const actual=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let k=0;k<p.length;k++){
   const axis=k%3,v=p[k];if(!Number.isFinite(v))return null;
   actual[axis]=Math.min(actual[axis],v);actual[axis+3]=Math.max(actual[axis+3],v);
  }
  // Reject local/RTC coordinates and partial geometry, rather than shift or
  // rotate them on a guess. Small quantization differences are expected.
  const tolerance=Math.max(.08,Math.hypot(b[3]-b[0],b[4]-b[1],b[5]-b[2])*.003);
  if(actual.some((v,k)=>Math.abs(v-b[k])>tolerance))return null;
  return {positions:p,indices:i};
 }catch{return null}
}
const empty=()=>({positions:[],normals:[],indices:[],cellCount:0,source:'xkt-room-fallback'});
function horizontalTop(data,elevation){
 const faces=[];const {positions:p,indices}=data;
 for(let i=0;i<indices.length;i+=3){
  const tri=Array.from(indices.slice(i,i+3),k=>({x:p[k*3],y:p[k*3+1],z:p[k*3+2]}));
  const ys=tri.map(v=>v.y),y=(ys[0]+ys[1]+ys[2])/3;
  if(Math.max(...ys)-Math.min(...ys)>.035||y<elevation-.65||y>elevation+.45||Math.abs(cross(...tri))<1e-7)continue;
  faces.push({tri,y});
 }
 if(!faces.length)return [];
 // Select the upper horizontal face of a slab, not its coincident bottom.
 const top=Math.max(...faces.map(f=>f.y));
 return faces.filter(f=>top-f.y<.045).map(f=>f.tri);
}
export function buildExactSlabGrid(slabs,facades,elevation,{inset=.10,maxEdge=1.35}={}){
 const out=empty();if(!Number.isFinite(elevation))return out;
 const facadePoints=[];
 for(const data of facades)for(let i=0;i<data.positions.length;i+=3){
  const p=data.positions;facadePoints.push({x:p[i],z:p[i+2]});
 }
 const hull=worldHull(facadePoints);
 // If wall geometry is unavailable, do not invent an axis-aligned plane.
 if(hull.length<3)return out;
 const seen=new Set(),y=elevation+.10;
 function emit(a,b,c,depth=0){
  if(Math.abs(cross(a,b,c))<1e-8)return;
  const edges=[[a,b,c],[b,c,a],[c,a,b]].map(([u,v,w])=>({u,v,w,d:Math.hypot(u.x-v.x,u.z-v.z)})).sort((a,b)=>b.d-a.d);
  const {u,v,w,d}=edges[0];
  if(d>maxEdge&&depth<16){const m={x:(u.x+v.x)/2,z:(u.z+v.z)/2};emit(u,m,w,depth+1);emit(m,v,w,depth+1);return}
  const key=[a,b,c].map(p=>`${p.x.toFixed(5)},${p.z.toFixed(5)}`).sort().join('|');
  if(seen.has(key))return;seen.add(key);
  // Upward winding in X/Z coordinates.
  if(cross(a,b,c)>0)[b,c]=[c,b];
  const start=out.positions.length/3;
  for(const p of [a,b,c]){out.positions.push(p.x,y,p.z);out.normals.push(0,1,0)}
  out.indices.push(start,start+1,start+2);
 }
 for(const slab of slabs)for(const face of horizontalTop(slab,elevation)){
  // Intersect actual slab triangles with the hull of actual facade vertices.
  // No AABB polygon is used: rotated edges and actual slab holes remain.
  const poly=clipToFacade(face,hull,inset);
  for(let i=1;i<poly.length-1;i++)emit(poly[0],poly[i],poly[i+1]);
 }
 out.cellCount=out.indices.length/3;
 if(out.cellCount)out.source='xkt-world-slab-triangles';
 return out;
}
export function exactStoreyGrid(scene,slabIds,facadeIds,elevation,cache=new Map()){
 const read=id=>{if(!cache.has(id))cache.set(id,readWorldGeometry(scene.objects[id]));return cache.get(id)};
 const slabs=slabIds.filter(id=>{const b=scene.objects[id]?.aabb;return b&&b[1]<=elevation+.45&&b[4]>=elevation-.65}).map(read).filter(Boolean);
 const facades=facadeIds.map(read).filter(Boolean);
 return buildExactSlabGrid(slabs,facades,elevation);
}
