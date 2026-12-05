import {Viewer,XKTLoaderPlugin} from '@xeokit/xeokit-sdk';
import {storeyFor,frameBounds,frameSensor} from './navigationMath.js';
import navigation from '../../shared/modelNavigation.json';
import {createSensorBlock} from './placedSensorLayer.js';
import {wallAnchor} from '../../shared/placementMath.js';
export function createWallPlacementViewer({canvas,floor,initialPlacement,onPlacement,onStatus,onReady}){
 const viewer=new Viewer({canvasId:canvas.id,transparent:true,readableGeometryEnabled:true});
 const scene=viewer.scene;viewer.camera.perspective.fov=35;viewer.cameraControl.navMode='orbit';viewer.cameraControl.doublePickFlyTo=false;
 const block=createSensorBlock(scene,{preview:true});let chosen=initialPlacement||null,locked=!!chosen,ready=false,closed=false,last=0,down=null,ids=[];
 const level=navigation.levels.find(l=>l.id===floor);
 // Use actual wall objects and the same storey hierarchy as the dashboard.
 const model=new XKTLoaderPlugin(viewer).load({id:'placement_building',src:'/models/FYP_WholeBuilding_18Sensors.xkt',edges:true});
 model.on('loaded',()=>{if(closed)return;
  ids=Object.keys(scene.objects);const metas=viewer.metaScene.metaObjects;
  const visible=ids.filter(id=>storeyFor(metas[id],metas)===floor&&!/IfcRoof|IfcCovering/.test(metas[id]?.type||''));
  scene.setObjectsVisible(ids,false);scene.setObjectsVisible(visible,true);
  const walls=visible.filter(id=>/IfcWall/.test(metas[id]?.type||''));
  if(!walls.length){onStatus('No IFC wall geometry found for this floor.');return}
  const bounds=Array.from(scene.getAABB(walls));const frame=frameBounds(bounds,canvas.clientWidth/Math.max(1,canvas.clientHeight),'orbit');
  if(frame){viewer.cameraFlight.jumpTo(frame);viewer.cameraControl.pivotPos=frame.look}
  ready=true;if(chosen)block.show(chosen);onReady();onStatus(chosen?'Saved wall location. Click Move to reposition.':'Move the mouse over a wall; click to place. Drag to orbit.');
 });model.on('error',e=>{if(!closed)onStatus('Model loading failed: '+String(e))});
 function pick(e){
  if(!ready||locked)return null;
  const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return null;
  const hit=scene.pick({canvasPos:[(e.clientX-r.left)*canvas.clientWidth/r.width,(e.clientY-r.top)*canvas.clientHeight/r.height],pickSurface:true,pickSurfaceNormal:true,pickSurfacePrecision:true});
  if(!hit?.entity||!hit.worldPos||!hit.worldNormal)return null;
  const id=hit.entity.id,meta=viewer.metaScene.metaObjects[id];
  if(!/IfcWall/.test(meta?.type||'')||storeyFor(meta,viewer.metaScene.metaObjects)!==floor)return null;
  const guid=id.split(/[.#]/).pop();if(!/^[0-9A-Za-z_$]{22}$/.test(guid))return null;
  const anchor=wallAnchor(hit.worldPos,hit.worldNormal,viewer.camera.eye,guid,floor);
  if(!anchor||!level||anchor.position[1]<level.elevation-.1||anchor.position[1]>level.ceiling+.1)return null;return anchor;
 }
 function move(e){if(locked||down||performance.now()-last<75)return;last=performance.now();const p=pick(e);block.show(p);canvas.style.cursor=p?'crosshair':'grab';onStatus(p?'Wall found — click to place.':'Move over a vertical IFC wall. Drag to orbit.')}
 function start(e){if(e.button===0)down=[e.clientX,e.clientY]}
 function end(e){const d=down;down=null;if(!d||e.button!==0||locked||Math.hypot(e.clientX-d[0],e.clientY-d[1])>5)return;const p=pick(e);if(!p){onStatus('Choose a visible vertical wall, not a floor or window.');return}chosen=p;locked=true;block.show(p);onPlacement(p);onStatus('Wall position selected. Save the sensor or click Move.');canvas.style.cursor='grab'}
 function leave(){down=null;if(!locked)block.show(null)}
 canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerdown',start);canvas.addEventListener('pointerup',end);canvas.addEventListener('pointerleave',leave);
 return {move(){locked=false;chosen=null;block.show(null);onPlacement(null);onStatus('Move over a wall and click a new position.')},focus(position){if(!ready||!position)return;const frame=frameSensor({position},canvas.clientWidth/Math.max(1,canvas.clientHeight),'orbit');if(frame){viewer.cameraFlight.flyTo(frame);viewer.cameraControl.pivotPos=frame.look}},destroy(){closed=true;canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerdown',start);canvas.removeEventListener('pointerup',end);canvas.removeEventListener('pointerleave',leave);block.destroy();viewer.destroy()}};
}
