import {Viewer,XKTLoaderPlugin} from '@xeokit/xeokit-sdk';
import navigation from '../../shared/modelNavigation.json';

// Welcome-only showcase: same BIM geometry as the operational viewer.
// Marker colours are illustrative, never a report of current sensor health.
export function createWelcomeViewer(canvas,{onReady,onError}) {
 const viewer=new Viewer({canvasId:canvas.id,transparent:true,antialias:true});
 const scene=viewer.scene;
 viewer.camera.perspective.fov=35;
 viewer.cameraControl.active=false;
 Object.assign(scene.edgeMaterial,{edgeColor:[.24,.33,.43],edgeAlpha:.55,edgeWidth:1});
 Object.assign(scene.xrayMaterial,{fill:true,fillColor:[.08,.36,.48],fillAlpha:.23,edges:true,edgeColor:[.40,.79,.89],edgeAlpha:.78,edgeWidth:1,glowThrough:false});
 const overlay=document.createElement('div');
 overlay.className='tl-showcase-sensors';overlay.setAttribute('aria-hidden','true');
 canvas.parentElement.appendChild(overlay);
 const labels=document.createElement('div');labels.className='tl-showcase-model-labels';labels.setAttribute('aria-hidden','true');
 labels.innerHTML='<span>Physical building · BIM</span><span>Digital twin · X-ray</span>';
 canvas.parentElement.appendChild(labels);
 const markers=navigation.sensors.filter(s=>Array.isArray(s.position)&&s.position.length===3&&s.position.every(Number.isFinite)).map((sensor,index)=>{
  const dot=document.createElement('span');
  // Illustrative status mix, not a live anomaly classification.
  dot.className='tl-showcase-sensor '+([5,12,16].includes(index)?'tl-showcase-red':'tl-showcase-green');
  dot.style.setProperty('--tl-pulse-delay',`${-(index%9)*.29}s`);
  overlay.appendChild(dot);return {dot,position:sensor.position};
 });
 // TwinLabs gentle showcase loop v2
 // A 27-second cycle, no full revolution or camera snap. The camera
 // sways continuously through a small arc; separation and dolly use
 // quintic easing so their first and second derivatives vanish at joins.
 const HOLD=1.5, SPLIT=5, SHOWCASE=15, MERGE=5.5;
 const CYCLE=HOLD+SPLIT+SHOWCASE+MERGE;
 const START_ANGLE=Math.PI*.23, SWAY=14*Math.PI/180;
 const clamp=p=>Math.max(0,Math.min(1,p));
 const smooth=p=>{p=clamp(p);return p*p*p*(10+p*(-15+6*p));};
 const lerp=(a,b,p)=>a+(b-a)*p;
 function loopState(time){
  const t=((time%CYCLE)+CYCLE)%CYCLE;
  const angle=START_ANGLE+SWAY*Math.sin(2*Math.PI*t/CYCLE);
  if(t<HOLD)return {split:0,angle,zoom:1.10};
  if(t<HOLD+SPLIT){
   const p=smooth((t-HOLD)/SPLIT);
   return {split:p,angle,zoom:lerp(1.10,1.12,p)};
  }
  if(t<HOLD+SPLIT+SHOWCASE){
   const p=smooth((t-HOLD-SPLIT)/SHOWCASE);
   return {split:1,angle,zoom:lerp(1.12,1.01,p)};
  }
  const p=smooth((t-HOLD-SPLIT-SHOWCASE)/MERGE);
  return {split:1-p,angle,zoom:lerp(1.01,1.10,p)};
 }
 // Use a stable framing envelope over the entire gentle orbit, cached
 // per canvas size. Avoid the old per-frame fit which visibly pumped
 // the zoom as different corners of the rotating building became widest.
 let framing=null;
 function framingFor(width,height){
  if(framing&&framing.width===width&&framing.height===height)return framing;
  const aspect=Math.max(.15,width/height),tanV=Math.tan(35*Math.PI/360),tanH=tanV*aspect;
  const elevation=.25,se=Math.sin(elevation),ce=Math.cos(elevation);
  const gap=Math.max(.2,Math.max(half[0],half[2])*.10);
  let single=1,pair=1;
  for(let i=0;i<=112;i++){
   const a=START_ANGLE-SWAY+2*SWAY*i/112,sa=Math.sin(a),ca=Math.cos(a);
   const shift=Math.abs(ca)*half[0]+Math.abs(sa)*half[2]+gap;
   for(const x of [-half[0],half[0]])for(const y of [-half[1],half[1]])for(const z of [-half[2],half[2]]){
    const depth=x*ce*sa+y*se+z*ce*ca;
    const horizontal=x*ca-z*sa;
    const vertical=-x*se*sa+y*ce-z*se*ca;
    const common=Math.max(depth+Math.abs(vertical)/(tanV*.87),depth+.2);
    single=Math.max(single,common,depth+Math.abs(horizontal)/(tanH*.94));
    pair=Math.max(pair,common,depth+(Math.abs(horizontal)+shift)/(tanH*.94));
   }
  }
  framing={width,height,single:single*1.015,pair:pair*1.015};return framing;
 }
 let dead=false,ready=false,playing=false,elapsed=0,last=0,center=null,half=null;
 let resize=null,tick=null,sourceIds=[],twinIds=[],shown=false,source,twin;
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(reduced)elapsed=HOLD+SPLIT+SHOWCASE/2; // static separated view for reduced motion
 function fit(){
  if(dead||!ready||!center)return;
  const width=canvas.clientWidth,height=canvas.clientHeight;
  if(!width||!height)return;
  const {split:p,angle,zoom}=loopState(elapsed);
  const elevation=.25,sa=Math.sin(angle),ca=Math.cos(angle),se=Math.sin(elevation),ce=Math.cos(elevation);
  const right=[ca,0,-sa];
  // Translate along camera-right as it orbits, so the two models cannot
  // swap sides or pass behind each other. Both retain their original geometry.
  const projectedHalf=Math.abs(ca)*half[0]+Math.abs(sa)*half[2];
  const gap=Math.max(.2,Math.max(half[0],half[2])*.10);
  const shift=(projectedHalf+gap)*p;
  const offset=right.map(x=>x*shift);
  source.position=offset.map(x=>-x);twin.position=offset;
  const visible=p>.002;
  if(visible!==shown){scene.setObjectsVisible(twinIds,visible);shown=visible;}
  const frame=framingFor(width,height);
  // Interpolated conservative envelopes stay safe throughout separation.
  // Apply a gradual camera dolly during the separated showcase.
  const distance=lerp(frame.single,frame.pair,p)*zoom;
  viewer.camera.eye=[center[0]+distance*ce*sa,center[1]+distance*se,center[2]+distance*ce*ca];
  viewer.camera.look=center;viewer.camera.up=[0,1,0];
  // Project the IFC-registered locations on the digital copy into CSS pixels.
  // DOM pulses are unaffected by WebGL materials, shading, and transparency.
  const alpha=Math.max(0,Math.min(1,(p-.32)/.6));
  overlay.style.opacity=String(alpha);labels.style.opacity=String(Math.max(0,(p-.7)/.3));
  for(const {dot,position} of markers){
   const world=position.map((x,i)=>x+offset[i]);
   const pos=viewer.camera.projectWorldPos(world);
   if(!pos||!Number.isFinite(pos[0])||!Number.isFinite(pos[1])||pos[0]<0||pos[0]>width||pos[1]<0||pos[1]>height){dot.style.visibility='hidden';continue;}
   dot.style.visibility='visible';dot.style.left=`${pos[0]}px`;dot.style.top=`${pos[1]}px`;
  }
 }
 function cleanup(){if(dead)return;dead=true;resize?.disconnect();if(tick!==null)scene.off(tick);overlay.remove();labels.remove();viewer.destroy();}
 try{
  const loader=new XKTLoaderPlugin(viewer);loader.globalizeObjectIds=true;
  const src='/models/FYP_WholeBuilding_18Sensors.xkt';
  source=loader.load({id:'welcome_physical',src,edges:true,globalizeObjectIds:true});
  twin=loader.load({id:'welcome_digital',src,edges:true,globalizeObjectIds:true});
  let loaded=0;
  function finishLoad(){
   if(dead||++loaded!==2)return;
   try{
    sourceIds=Object.keys(source.objects);twinIds=Object.keys(twin.objects);
    const b=Array.from(scene.getAABB(sourceIds));
    if(b.length!==6||!b.every(Number.isFinite)||!sourceIds.length||!twinIds.length)throw new Error('Building bounds are unavailable.');
    center=[(b[0]+b[3])/2,(b[1]+b[4])/2,(b[2]+b[5])/2];
    half=[(b[3]-b[0])/2,(b[4]-b[1])/2,(b[5]-b[2])/2];
    scene.setObjectsColorized(sourceIds,[.88,.92,.98]);
    scene.setObjectsXRayed(twinIds,true);
    scene.setObjectsVisible(twinIds,false);shown=false;
    ready=true;fit();onReady();
   }catch(e){if(!dead)onError(String(e));}
  }
  source.on('loaded',finishLoad);twin.on('loaded',finishLoad);
  source.on('error',e=>{if(!dead)onError(String(e));});twin.on('error',e=>{if(!dead)onError(String(e));});
  tick=scene.on('tick',()=>{
   const now=performance.now(),dt=last?Math.min(.08,(now-last)/1000):0;last=now;
   if(!ready)return;
   if(playing&&!document.hidden){elapsed=(elapsed+dt)%CYCLE;fit();}
  });
  resize=new ResizeObserver(fit);resize.observe(canvas);
 }catch(e){cleanup();throw e;}
 return {setPlaying(value){playing=Boolean(value);last=0;overlay.classList.toggle('tl-showcase-paused',!playing);if(ready)fit();},destroy:cleanup};
}
