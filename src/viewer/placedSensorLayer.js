import {Mesh,ReadableGeometry,PhongMaterial,buildBoxGeometry} from '@xeokit/xeokit-sdk';
import {sensorTransform} from '../../shared/placementMath.js';
export function createSensorBlock(scene,{preview=false}={}){
 // Half extents; a compact 28 x 28 x 10 cm wall-mount enclosure.
 const geometry=new ReadableGeometry(scene,buildBoxGeometry({xSize:.14,ySize:.14,zSize:.05}));
 const material=new PhongMaterial(scene,{diffuse:preview?[.18,.85,.64]:[.73,.79,.83],emissive:preview?[.10,.38,.28]:[.14,.17,.19],ambient:[.5,.5,.5],specular:[.1,.1,.1],backfaces:true});
 const mesh=new Mesh(scene,{geometry,material,visible:false,pickable:false,collidable:false,clippable:true,isObject:false});
 return {mesh,show(anchor){if(!anchor){mesh.visible=false;return}const t=sensorTransform(anchor);mesh.position=t.position;mesh.rotation=t.rotation;mesh.visible=true},destroy(){mesh.destroy();geometry.destroy();material.destroy()}};
}
// Dashboard display only. Do not add these objects to scene.objects or the fixed 18-channel contract.
export function createPlacedSensorLayer(scene){
 const entries=new Map();let floor='all',ready=false,closed=false,busy=false,timer;
 function visibility(){for(const {block,row} of entries.values())block.mesh.visible=ready&&(floor==='all'||floor===row.floor_level)}
 async function refresh(){
  if(closed||busy)return;busy=true;
  try{const response=await fetch('/api/sensor-placements',{cache:'no-store'});if(!response.ok)return;const data=await response.json();if(closed||!Array.isArray(data.rows))return;
   const rows=data.rows.filter(r=>r.viewer_placement?.model_id==='FYP_WholeBuilding_18Sensors');const codes=new Set(rows.map(r=>r.point_code));
   for(const [code,entry] of entries)if(!codes.has(code)){entry.block.destroy();entries.delete(code)}
   for(const row of rows){let e=entries.get(row.point_code);if(!e){e={block:createSensorBlock(scene),row};entries.set(row.point_code,e)}e.row=row;e.block.show(row.viewer_placement)}visibility();
  }catch{/* Optional visual layer must not interrupt built-in monitoring. */}finally{busy=false}
 }
 return {start(){if(closed||ready)return;ready=true;void refresh();timer=setInterval(refresh,10000)},scope(value){floor=value;visibility()},destroy(){closed=true;clearInterval(timer);for(const e of entries.values())e.block.destroy();entries.clear()}};
}
