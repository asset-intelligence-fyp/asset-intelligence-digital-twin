import {createMaintenanceLayer} from './maintenanceLayer.js';
import {sectionSpec} from '../../shared/sectionMaintenanceMath.js';
import {createPlacedSensorLayer} from './placedSensorLayer.js';
import {createExteriorLayer} from './exteriorLayer.js';
import {createSiteLandscapeLayer} from './siteLandscapeLayer.js';
import {createFloorGuidesLayer} from './floorGuidesLayer.js';
import {Viewer,XKTLoaderPlugin,NavCubePlugin,SectionPlane} from '@xeokit/xeokit-sdk';
import {FLOOR_CLIP_DIRECTIONS} from './renderSettings.js';
import {createRoomFocusLayer} from './roomFocusLayer.js';
import footprints from '../../shared/roomFootprints.json';
import {createHeatmapLayer} from './heatmapLayer.js';
import {createOccupantLayer} from './occupantLayer.js';
import points from '../../shared/sensorRegistry.json';
import {createNavigationController} from './navigationController.js';
export function createBuildingViewer({canvas,navCanvas,navigation,onSelect,onLoad,onError,onState,onPins,onMaintenanceFocus=(_floor)=>{}}){
 const viewer=new Viewer({canvasId:canvas.id,transparent:true,readableGeometryEnabled:true});
 viewer.camera.perspective.fov=35;
 viewer.cameraControl.navMode='orbit';viewer.cameraControl.doublePickFlyTo=false;viewer.cameraControl.smartPivot=false;viewer.cameraControl.zoomOnMouseWheel=false;
 Object.assign(viewer.scene.edgeMaterial,{edgeColor:[.23,.36,.48],edgeAlpha:.9,edgeWidth:1});
 viewer.cameraFlight.easing=true;
 Object.assign(viewer.scene.selectedMaterial,{fill:true,fillColor:[.15,.85,.95],fillAlpha:1,edges:true,edgeColor:[.45,.90,1],edgeAlpha:1,glowThrough:true});
 const planes={lower:new SectionPlane(viewer.scene,{id:'floor_lower',dir:FLOOR_CLIP_DIRECTIONS.lower,active:false}),upper:new SectionPlane(viewer.scene,{id:'floor_upper',dir:FLOOR_CLIP_DIRECTIONS.upper,active:false})};
 const occupants=createOccupantLayer(viewer.scene,navigation,footprints,points);
 const occupantTick=viewer.scene.on('tick',()=>occupants.tick(performance.now()));
 const exterior=createExteriorLayer(viewer.scene);
 const landscape=createSiteLandscapeLayer(viewer.scene);
 const guides=createFloorGuidesLayer(viewer.scene,navigation);
 const weatherTick=viewer.scene.on('tick',()=>exterior.tick(performance.now()));
 const placedSensors=createPlacedSensorLayer(viewer.scene);
 const maintenanceLayer=createMaintenanceLayer(viewer,canvas.parentElement,row=>{
  if(!control.focusMaintenance(row))return;
  sectionConfig={...sectionConfig,enabled:false};syncSection(row.floor_level);
  onMaintenanceFocus(row.floor_level);
 });
 const sectionPlane=new SectionPlane(viewer.scene,{id:'interactive_section',active:false,pos:[0,0,0],dir:[-1,0,0]});
 let modelBounds=null,sectionConfig={enabled:false,axis:'x',percent:50,reverse:false};
 function syncSection(floor){
  const b=modelBounds&&[...modelBounds],level=navigation.levels.find(l=>l.id===floor);
  if(b&&level){b[1]=Math.max(b[1],level.elevation);b[4]=Math.min(b[4],level.ceiling)}
  const cut=sectionConfig.enabled?sectionSpec(b,sectionConfig.axis,sectionConfig.percent,sectionConfig.reverse):null;
  if(cut){sectionPlane.pos=cut.pos;sectionPlane.dir=cut.dir}sectionPlane.active=!!cut;
  maintenanceLayer.scope(floor,cut);
 }
 const control=createNavigationController(viewer,{navigation,planes,points,heatmap:createHeatmapLayer(viewer.scene,navigation,points),roomFocus:createRoomFocusLayer(viewer.scene,footprints),onState:state=>{syncSection(state.floor);placedSensors.scope(state.floor);const site=state.ready&&state.mode==='solid'&&state.floor==='all';landscape.setVisible(site);exterior.setSiteActive(site);onState(state)},onPins,floorGuides:guides,reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches});
 new NavCubePlugin(viewer,{canvasId:navCanvas.id,visible:true,cameraFly:true,cameraFlyDuration:.28});
 const model=new XKTLoaderPlugin(viewer).load({id:'fyp_whole_building',src:'/models/FYP_WholeBuilding_18Sensors.xkt',edges:true});
 model.on('loaded',()=>{
  // The three optional presentation layers are not part of scene.objects,
  // preserving the XKT model, object-count contract and IFC picking.
  const bounds=viewer.scene.getAABB(Object.keys(viewer.scene.objects));
  modelBounds=Array.from(bounds);
  occupants.setBounds(bounds);
  control.load();
  placedSensors.start();
  exterior.init(bounds);
  // Scene bounds begin at the foundation; the visible site belongs beside
  // the Level 01 entrance rather than four metres below it.
  const entryElevation=navigation.levels.find(level=>level.id==='Level_01')?.elevation;
  landscape.init(bounds,entryElevation);
  guides.init(bounds);
  const state=control.snapshot(),site=state.mode==='solid'&&state.floor==='all';
  landscape.setVisible(site);
  exterior.setSiteActive(site);
  guides.update(state.mode,state.floor,state.floorGuides);
  onLoad();
 });model.on('error',e=>onError(String(e)));
 viewer.cameraControl.on('picked',e=>{if(e.entity){const guid=e.entity.id.split(/[.#]/).pop();if(navigation.sensors.some(p=>p.guid===guid))onSelect(guid)}});
 return {...control,setSection:(config)=>{sectionConfig={...config};syncSection(control.snapshot().floor)},setMaintenanceAnnotations:(rows,show)=>maintenanceLayer.update(rows,show),setOccupants:(headcounts,enabled,animate,floor,mode='sensor')=>occupants.update({headcounts,enabled,animate,floor,mode}),setWeather:(weather,showExterior,motion)=>exterior.set(weather,showExterior,motion),destroy(){viewer.scene.off(weatherTick);viewer.scene.off(occupantTick);occupants.destroy();landscape.destroy();guides.destroy();exterior.destroy();maintenanceLayer.destroy();placedSensors.destroy();control.destroy();viewer.destroy()}};
}
