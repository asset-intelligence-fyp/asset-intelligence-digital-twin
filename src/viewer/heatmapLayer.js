import {Mesh,ReadableGeometry,PhongMaterial} from '@xeokit/xeokit-sdk';
import definitions from '../../shared/sensorDefinitions.json';
import {heatmapSamples} from './heatmapField.js';
import footprints from '../../shared/roomFootprints.json';
import {buildRainbowBands,rainbowMaterialColours} from './rainbowHeatmap.js';

const BAND_COUNT=48;

/**
 * Reliable, floor-wide colour overlay made from small contiguous isobands.
 *
 * The previous two approaches (runtime vertex RGBA and PNG diffuse textures)
 * produced only white/grey plates on the target WebGL renderer. Each band
 * instead uses a plain xeokit PhongMaterial with a fixed diffuse/emissive RGB
 * colour. This is the same core rendering path as the other visible BIM
 * presentation objects, with no asynchronous texture decoding.
 *
 * The isobands are clipped to the per-storey IFC wall/glazing enclosure;
 * slab bounding boxes alone must never define the visible footprint.
 * No floor is drawn unless that floor has an eligible sensor reading. A
 * one-sensor floor is uniform; multiple sensors create a smooth 32-step
 * gradient along scalar-field contour boundaries, not square tiles.
 */
export function createHeatmapLayer(scene,navigation,points){
 const palette=rainbowMaterialColours(BAND_COUNT).map((rgb,index)=>{
  return new PhongMaterial(scene,{
  diffuse:rgb,
  ambient:rgb.map(v=>v*.28),
  emissive:rgb.map(v=>v*(.40+.48*index/(BAND_COUNT-1))),
  specular:[0,0,0],
  shininess:0,
  alpha:.45,
  alphaMode:'blend',
  backfaces:true
 });});
 const floors=new Map();
 let initialized=false;
 const clearFloor=region=>{
  for(const part of region.parts){
   part.mesh.destroy();
   part.geometry.destroy();
  }
  region.parts=[];
  region.signature='';
 };
 return {
  setFloorSurfaces(surfaces){
   if(initialized)return;
   initialized=true;
   for(const entry of surfaces){
    const grid=entry.exactGrid||{positions:[],normals:[],indices:[],source:"xkt-room-fallback"};
    floors.set(entry.floor,{grid,elevation:entry.elevation,source:entry.source,parts:[],signature:''});
   }
  },
  update({metric='status',readings={},events=[],floor='all',enabled=false}){
   if(!enabled){
    for(const region of floors.values())for(const part of region.parts)part.mesh.visible=false;
    return;
   }
   const samples=heatmapSamples(points,navigation.sensors,readings,metric,definitions,events);
   const byFloor=new Map();
   for(const sample of samples){
    if(!byFloor.has(sample.floor))byFloor.set(sample.floor,[]);
    byFloor.get(sample.floor).push(sample);
   }
   // In whole-building view, lower alpha allows the architecture and lower
   // storeys to show through. Single-floor view enhances selected floor.
   const alpha=floor==='all'?.40:.55;
   for(const [index,material] of palette.entries()){const t=index/(BAND_COUNT-1);material.alpha=alpha+((floor==='all'?.88:.95)-alpha)*t*t;}
   for(const [id,region] of floors){
    const visible=floor==='all'||floor===id;
    const inputs=byFloor.get(id)||[];
    if(!visible||!inputs.length){
     for(const part of region.parts)part.mesh.visible=false;
     continue;
    }
    const signature=metric+'|'+inputs.map(p=>p.code+':'+p.score.toFixed(5)+':'+Number(p.abnormal)).join(',');
    if(region.signature!==signature){
     clearFloor(region);
     const bands=buildRainbowBands(region.grid,inputs,footprints,region.elevation,metric,BAND_COUNT);
     for(const band of bands){
      const geometry=new ReadableGeometry(scene,{
       primitive:'triangles',positions:band.positions,
       normals:band.normals,indices:band.indices,compressGeometry:false
      });
      const mesh=new Mesh(scene,{
       geometry,material:palette[band.index],
       visible:true,pickable:false,collidable:false,clippable:false,
       isObject:false,occluder:false,edges:false
      });
      region.parts.push({mesh,geometry});
     }
     region.signature=signature;
    }else{
     for(const part of region.parts)part.mesh.visible=true;
    }
   }
  },
  destroy(){
   for(const region of floors.values())clearFloor(region);
   for(const material of palette)material.destroy();
   floors.clear();
  }
 };
}
