import {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {ArrowLeft,ArrowRight,Box,Eye,Home,Layers,LocateFixed,Scan,Map,Plus,Minus,Palette,UsersRound,SlidersHorizontal,MoreHorizontal} from 'lucide-react';
import {POINTS,useTwin} from '../services/twin';
import sensorDefinitions from '../../shared/sensorDefinitions.json';
import {sensorHealth} from './sensorHealth.js';
import {useSimulationSource} from '../components/WeatherStation';
import {observedScenario} from '../services/simulationControlView.js';
import navigation from '../../shared/modelNavigation.json';
import {createBuildingViewer} from './wholeBuildingViewer.js';
import {ValueMotion} from '../components/ValueMotion';
import {XRAY_DEFAULT,XRAY_MIN,XRAY_MAX} from './renderSettings.js';
import {bindViewerGestures} from './viewerGestures.js';
import {METRICS,sensorDisplay,roomTitle,sensorTitle} from './sensorPresentation.js';
import {STATUS_METRICS} from './heatmapField.js';
import {sensorActivity,ACTIVITY_LABELS} from './sensorActivity.js';
import {TOUR_LEVELS,TOUR_TOTAL} from './occupantTour.js';
import './sensorActivity.css';
type Pin={code:string;guid:string;index:number;anchorX:number;anchorY:number;x:number;y:number;width:number;selected:boolean};
type ViewState={ready:boolean;floor:string;mode:string;view:string;selectedGuid:string|null;moving:boolean;cutaway:boolean;opacity:number;roomOutline:boolean;roomBoundary:string;hasRoomBoundary:boolean;floorGuides:boolean;metric:string;foundMarkers:number;objectsOnFloor:number};
const initial:ViewState={ready:false,floor:'all',mode:'solid',view:'orbit',selectedGuid:null,moving:false,cutaway:false,opacity:XRAY_DEFAULT,roomOutline:true,roomBoundary:'',hasRoomBoundary:false,floorGuides:true,metric:'status',foundMarkers:0,objectsOnFloor:0};
const floorLabel=(id:string)=>navigation.levels.find(l=>l.id===id)?.label||'Whole building';
export function XeokitViewer({selectedCode,focusRequest=0,onSensorSelect,onFloorChange}:{selectedCode?:string;focusRequest?:number;onSensorSelect:(code:string)=>void;onFloorChange?:(floor:string)=>void}){
 const uid=useId().replace(/:/g,'');const canvas=useRef<HTMLCanvasElement>(null),nav=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null);
 const controller=useRef<ReturnType<typeof createBuildingViewer>|null>(null),callback=useRef(onSensorSelect);callback.current=onSensorSelect;
 const {readings,events,weather,weatherMotion,replayTime,demo,maintenance}=useTwin();
 const simulationSource=useSimulationSource();
 const maintenanceFloorCallback=useRef(onFloorChange);maintenanceFloorCallback.current=onFloorChange;
 const [section,setSection]=useState({enabled:false,axis:'x',percent:50,reverse:false});
 const [showMaintenance,setShowMaintenance]=useState(true);
 // Preserve the original ui-fixes occupant display: the BIM normally shows
 // available simulated people. Busy Building adds walking automatically.
 const [showPeople,setShowPeople]=useState(true),[walkPeople,setWalkPeople]=useState(false);
 const busyBuilding=observedScenario('busy',simulationSource);
 const [peopleMode,setPeopleMode]=useState<'sensor'|'tour'>('sensor');
 const switchPopulation=(next:'sensor'|'tour')=>{
  setPeopleMode(next);setShowPeople(true);
  if(next==='tour'){
   // A whole-building X-ray is the best default for seeing multiple floors.
   // This affects only display, never simulator controls or readings.
   controller.current?.home();controller.current?.setMode('xray');
   setShowLabels(false);
  }
 };
 const [activityTime,setActivityTime]=useState(Date.now),[sensorMotion,setSensorMotion]=useState(true);
 useEffect(()=>{const timer=setInterval(()=>setActivityTime(Date.now()),1000);return()=>clearInterval(timer)},[]);
 const activity=(code:string)=>sensorActivity(readings[code],{now:Math.max(activityTime,Date.now()),historical:replayTime!==null||demo});
 const health=(code:string)=>{const point=POINTS.find(p=>p.code===code);return point?sensorHealth(point,readings[code],replayTime!==null||demo?[]:events,sensorDefinitions,activity(code)):'unavailable'};
 const [view,setView]=useState<ViewState>(initial),[pins,setPins]=useState<Pin[]>([]),[error,setError]=useState(''),[showLabels,setShowLabels]=useState(true);
 // Use the observed generator state, not the UI's queued preset command.
 // Once Busy Building is confirmed, restore the sensor-linked figures and
 // animate them. Switching away stops auto walking; the original manual
 // People / Walking / Tour controls continue to work under BIM Options.
 useEffect(()=>{
  if(busyBuilding){
   setPeopleMode('sensor');
   setShowPeople(true);
   setWalkPeople(true);
   // The solid whole-building facade can conceal occupants. On entering
   // the scenario, reveal the interior, without moving a selected floor.
   if(view.ready&&view.floor==='all'&&view.mode==='solid')controller.current?.setMode('xray');
  }else{
   setWalkPeople(false);
  }
 },[busyBuilding,view.ready]);

 useEffect(()=>{
  if(!canvas.current||!nav.current)return;
  if(!canvas.current.getContext('webgl2')){setError('3D viewing needs WebGL 2. Enable browser graphics acceleration. Sensor readings remain available.');return;}
  let active=true;
  try{
   const c=createBuildingViewer({canvas:canvas.current,navCanvas:nav.current,navigation,onSelect:(guid:string)=>{const p=POINTS.find(p=>p.guid===guid);if(p)callback.current(p.code)},onLoad:()=>{},onError:(e:string)=>{if(active)setError(e)},onState:(state:ViewState)=>{if(active)setView(state)},onPins:(value:Pin[])=>{if(active)setPins(value)},onMaintenanceFocus:(floor:string)=>{if(active){setSection(s=>({...s,enabled:false}));maintenanceFloorCallback.current?.(floor)}}});
   controller.current=c;return()=>{active=false;controller.current=null;c.destroy()};
  }catch(e){setError(e instanceof Error?e.message:String(e));}
 },[]);
 useEffect(()=>{
  if(!view.ready||focusRequest===0)return;const p=POINTS.find(p=>p.code===selectedCode);
  if(p){if(controller.current?.focusSensor(p.guid))setError('');else setError('This sensor marker was not found in the model.');}
 },[selectedCode,focusRequest,view.ready]);
 useEffect(()=>{if(view.ready)controller.current?.setHeatmap(view.metric,readings,replayTime!==null||demo?[]:events)},[view.ready,view.metric,readings,events,replayTime,demo]);
 useEffect(()=>{if(view.ready)controller.current?.setOccupants(simulationSource?.simulation?.simulated_headcounts||{},showPeople,walkPeople,view.floor,peopleMode)},[view.ready,view.floor,simulationSource?.simulation?.simulated_headcounts,showPeople,walkPeople,peopleMode]);
 useEffect(()=>{
  if(!view.ready||!stage.current)return;
  return bindViewerGestures(stage.current,{onWheel:(event:any)=>controller.current?.wheel(event),onPinch:(factor:number)=>controller.current?.zoom(factor),onInteract:()=>controller.current?.interact()});
 },[view.ready]);
 useEffect(()=>{if(view.ready)controller.current?.setWeather(weather,view.floor==='all',weatherMotion)},[weather,weatherMotion,view.ready,view.floor]);
 useEffect(()=>{if(view.ready)controller.current?.setSection(section)},[view.ready,section]);
 useEffect(()=>{if(view.ready)controller.current?.setMaintenanceAnnotations(maintenance,showMaintenance&&!demo&&replayTime===null)},[view.ready,maintenance,showMaintenance,demo,replayTime]);
 const workInScope=maintenance.filter(m=>view.floor==='all'||!m.floor_level||m.floor_level===view.floor);
 const summaries=[...new globalThis.Map(POINTS.filter(p=>p.sensorType==='occupancy').map(p=>[p.simulatorRoomId,p.locationLabel] as const)).entries()].map(([room,label])=>({room,label,count:simulationSource?.simulation?.simulated_headcounts?.[room]??null}));
 const metric=view.metric;
 const selected=POINTS.find(p=>p.guid===view.selectedGuid),selectedDisplay=selected?sensorDisplay(selected,readings[selected.code]):null;
 const scoped=POINTS.filter(p=>view.floor==='all'||p.floor===view.floor),colourPoints=scoped.filter(p=>(metric==='status'?STATUS_METRICS.has(p.sensorType):p.sensorType===metric)&&Number.isFinite(readings[p.code]?.value));
 const chooseFloor=(floor:string)=>{if(controller.current?.showFloor(floor))onFloorChange?.(floor)};
 const home=()=>{controller.current?.home();onFloorChange?.('all')};
 const step=(direction:number)=>{if(!scoped.length)return;const index=scoped.findIndex(p=>p.guid===view.selectedGuid),next=index<0?(direction>0?0:scoped.length-1):(index+direction+scoped.length)%scoped.length;onSensorSelect(scoped[next].code)};
 const metricInfo=METRICS[metric as keyof typeof METRICS];
 return <div className="xeokit-wrapper viewer-panel" aria-label="FYP whole building IFC model"><div ref={stage} className={`viewer-stage twinlabs-legacy-stage navigation-stage clarity-stage scene-${weather}`} data-weather={weather} tabIndex={0} aria-label="Interactive building viewer" onPointerDown={e=>{if(e.target===canvas.current)stage.current?.focus({preventScroll:true})}}>
  <canvas ref={canvas} id={'bim_'+uid} className="xeokit-canvas"/><canvas ref={nav} id={'nav_'+uid} className="twinlabs-cube"/>
  <div className="bim-view-controls">
   <label className="bim-floor-select"><Layers size={14}/><select aria-label="Choose floor" disabled={!view.ready} value={view.floor} onChange={e=>chooseFloor(e.target.value)}><option value="all">Whole building</option>{navigation.levels.map(f=>{const empty=view.ready&&controller.current?.floorObjectCount(f.id)===0;return <option key={f.id} value={f.id} disabled={empty}>{f.label}{empty?' · no model objects':''}</option>})}</select></label>
   <div className="bim-render-modes" aria-label="Building display"><button aria-pressed={view.mode==='solid'} disabled={!view.ready} onClick={()=>controller.current?.setMode('solid')}><Box size={13}/>Building</button><button aria-pressed={view.mode==='xray'} disabled={!view.ready} onClick={()=>controller.current?.setMode('xray')}><Eye size={13}/>X-ray</button><button aria-pressed={view.mode==='heatmap'} disabled={!view.ready} onClick={()=>controller.current?.setMode('heatmap')}><Palette size={13}/>Heatmap</button></div>
   <details className="bim-view-more"><summary aria-label="More BIM display options"><SlidersHorizontal size={14}/> Options</summary>
    <div className="bim-view-more-panel">
    <div className="tl-section-controls"><strong>Interactive section</strong><label><input type="checkbox" disabled={!view.ready} checked={section.enabled} onChange={e=>setSection(s=>({...s,enabled:e.target.checked}))}/> Section cut</label>{section.enabled&&<><label>Direction<select aria-label="Section direction" value={section.axis} onChange={e=>setSection(s=>({...s,axis:e.target.value}))}><option value="x">Vertical · X axis</option><option value="z">Vertical · Z axis</option><option value="y">Horizontal · height</option></select></label><label>Position <output>{section.percent}%</output></label><input aria-label="Section cut position" type="range" min="0" max="100" step="1" value={section.percent} onChange={e=>setSection(s=>({...s,percent:Number(e.target.value)}))}/><label><input type="checkbox" checked={section.reverse} onChange={e=>setSection(s=>({...s,reverse:e.target.checked}))}/> Reverse side</label><button type="button" onClick={()=>setSection({enabled:false,axis:'x',percent:50,reverse:false})}>Reset section</button><small>Sensor labels are hidden while slicing; the BIM geometry and sensor readings are unchanged.</small></>}</div>
    <div className="tl-maintenance-controls"><strong>Maintenance annotations</strong><label><input type="checkbox" checked={showMaintenance} disabled={!view.ready||demo||replayTime!==null} onChange={e=>setShowMaintenance(e.target.checked)}/> Show maintenance pins</label>{showMaintenance&&<><small>Click an M marker to read its note. Double-click to focus its room or saved wall location. Amber = open work; grey = completed or cancelled. Pins show through walls on the selected floor, but still follow section cuts.</small><div className="tl-work-records">{workInScope.length?workInScope.slice(0,20).map(m=><div key={m.maintenance_id} className="tl-work-record"><strong>{m.event_type}</strong><small>{m.maintenance_status} · {m.location_name||m.asset_id}</small><p>{m.description}</p><small>{m.annotation_position?'Spatially linked':'No spatial anchor'} · {new Date(m.event_date).toLocaleString()}</small></div>):<small>No maintenance records for this floor.</small>}</div></>}</div>
    <button type="button" className="bim-tour-shortcut" aria-pressed={peopleMode==='tour'} title="Show clearly labelled, visual-only character figures on five floors. Does not modify occupancy sensors." onClick={()=>switchPopulation(peopleMode==='tour'?'sensor':'tour')}><UsersRound size={14}/>{peopleMode==='tour'?'Return to sensor occupancy':'Tour all floors'}</button>
     {view.ready&&<div className="bim-secondary-controls"><label><input type="checkbox" checked={view.cutaway} onChange={e=>controller.current?.setCutaway(e.target.checked)}/>{view.floor==='all'?'Hide roof':'Open ceilings'}</label><label><input type="checkbox" checked={showLabels} onChange={e=>setShowLabels(e.target.checked)}/>Sensor markers</label><label className="sensor-motion-toggle"><input type="checkbox" checked={sensorMotion} onChange={e=>setSensorMotion(e.target.checked)}/>Pulse sensors</label><span className="sensor-activity-key">Pulse = recent simulated data</span><label className="bim-population-mode">People display <select aria-label="People display mode" value={peopleMode} onChange={e=>switchPopulation(e.target.value as 'sensor'|'tour')}><option value="sensor">Simulator occupancy</option><option value="tour">Building tour · visual only</option></select></label><label><input type="checkbox" checked={showPeople} onChange={e=>setShowPeople(e.target.checked)}/>People</label>{showPeople&&<label><input type="checkbox" checked={walkPeople} onChange={e=>setWalkPeople(e.target.checked)}/>Walking</label>}{view.mode!=='solid'&&<label className="bim-opacity">Wall shading<input type="range" aria-label="Wall shading" min={XRAY_MIN} max={XRAY_MAX} step="0.01" value={view.opacity} onChange={e=>controller.current?.setOpacity(Number(e.target.value))}/><output>{Math.round(view.opacity*100)}%</output></label>}{view.mode==='xray'&&<label><input type="checkbox" checked={view.floorGuides} onChange={e=>controller.current?.setFloorGuides(e.target.checked)}/>Floor guides</label>}{view.mode!=='solid'&&selected&&<label title={view.roomBoundary}><input type="checkbox" checked={view.roomOutline} disabled={!view.hasRoomBoundary} onChange={e=>controller.current?.setRoomOutline(e.target.checked)}/>IFC room outline</label>}</div>}
    </div>
   </details>
  </div>
  {view.mode==='heatmap' &&<div className="bim-colour-key"><label>Colour by<select aria-label="Colour sensors by" value={metric} onChange={e=>controller.current?.setHeatmap(e.target.value,readings)}>{Object.entries(METRICS).map(([id,m])=><option value={id} key={id}>{m.label}</option>)}</select></label><div className={`bim-colour-scale ${metric==='water_leakage'?'bim-colour-leak':metric==='occupancy'?'bim-colour-binary':''}`}/><span>{metricInfo.legend}</span><small>{colourPoints.length?`${colourPoints.length} sensors with available readings · ${view.floor==='all'?'all monitored floors':'selected floor'}`:'No available readings for this metric here'}</small><small>Colour follows the BIM floor geometry. Red is strongest near abnormal sensors and blends through orange and yellow to green. The gradient is an illustrative sensor-influence estimate, not a measured spatial distribution. Floors without data remain uncoloured; stored readings may be stale.</small></div>}
  {showLabels&&!section.enabled&&<div className={`bim-pin-layer ${sensorMotion?'':'sensor-motion-off'}`}><svg className="bim-pin-leaders" aria-hidden="true">{pins.map(p=>{const state=activity(p.code);return <g key={p.code} className={`${p.selected?'pin-target-selected':''} sensor-${state} health-${health(p.code)}`} style={{'--sensor-delay':`${-p.index*.17}s`} as CSSProperties}><line x1={p.anchorX} y1={p.anchorY} x2={p.x} y2={p.y}/><circle className="sensor-anchor-core" cx={p.anchorX} cy={p.anchorY} r={p.selected?12:5}/>{state==='receiving'&&<circle className="sensor-arrival-ring" cx={p.anchorX} cy={p.anchorY} r="10"/>}{p.selected&&<circle className="pin-target-outer" cx={p.anchorX} cy={p.anchorY} r="19"/>}</g>})}</svg>{pins.map(p=>{const point=POINTS.find(x=>x.code===p.code);if(!point)return null;const state=activity(p.code),description=ACTIVITY_LABELS[state],condition=health(p.code);return <button key={p.code} className={`bim-sensor-pin ${p.selected?'bim-sensor-pin-selected':''} sensor-${state} health-${condition}`} style={{left:p.x,top:p.y,'--sensor-delay':`${-p.index*.17}s`} as CSSProperties} aria-label={`Select sensor ${p.index}: ${sensorTitle(point)}. ${condition==='abnormal'?'Abnormal under demo rules':condition==='normal'?'Within demo thresholds':'Data unavailable'}. ${description}`} aria-pressed={p.selected} title={`${String(p.index).padStart(2,'0')} · ${sensorTitle(point)} · ${condition==='abnormal'?'Abnormal (demo rule)':condition==='normal'?'Within demo thresholds':'No current data'} · ${description}`} onClick={()=>onSensorSelect(p.code)}>{String(p.index).padStart(2,'0')}</button>})}</div>}

  {!view.ready&&<div className="viewer-loading"><div className="xeokit-feedback"><strong>{error?'3D viewer unavailable':'Loading the building'}</strong><p>{error||'Preparing rooms and sensor readings…'}</p></div></div>}
  {showPeople&&<div className={`bim-occupant-note ${peopleMode==='tour'?'bim-tour-note':''}`}>
   {peopleMode==='tour'?<>
    <strong>Building Tour · visual-only scene</strong>
    <span>{TOUR_TOTAL} illustrative characters across {TOUR_LEVELS.length} floors</span>
    {TOUR_LEVELS.map(level=><span key={level.floor}>{level.floor.replace('_',' ')} · {level.count} figures</span>)}
    <small>No occupancy sensors on extra floors. Figures do not affect CO₂, PIR, alerts or sensor history.</small>
   </>:<>
    <strong>Virtual occupancy · hybrid simulator</strong>
    {summaries.map(row=><span key={row.room}>{row.label}: {row.count===null?'—':row.count} simulated</span>)}
    <small>Up to 4 representative characters per monitored room · not tracking real people</small>
   </>}
  </div>}
  {view.mode==='xray'&&<div className="bim-level-panel" aria-label="Building floor layers">
   <strong>Building levels</strong>
   <div className="bim-level-pills">
    <button type="button" aria-pressed={view.floor==='all'} onClick={()=>chooseFloor('all')}>All</button>
    {navigation.levels.filter(l=>/^Level_0[1-5]$/.test(l.id)).map(l=><button type="button" key={l.id} aria-pressed={view.floor===l.id} onClick={()=>chooseFloor(l.id)}>{l.label}</button>)}
   </div>
   <small>Floor plates = IFC slabs · lines = height guides</small>
  </div>}
  {view.mode==='solid'&&view.floor==='all'&&<div className="bim-site-note"><strong>Architectural display</strong><span>IFC façade palette · conceptual landscaped surroundings</span></div>}
  <div className="scene-weather-status" role="status">{weather==='rain'?'Rain':weather==='cloudy'?'Cloudy':weather==='night'?'Night':'Clear'} · simulated{view.floor!=='all'?' · exterior effects hidden in room view':''}</div>
  <div className="bim-view-status" aria-live="polite"><span className={view.moving?'bim-moving':''}/>{view.moving?'Moving to ':''}{floorLabel(view.floor)}{view.ready&&<small>{new Set(scoped.map(p=>p.assetId)).size} monitored locations</small>}{selected&&view.mode!=='solid'&&<small className="bim-room-boundary-note">{view.hasRoomBoundary?(view.roomBoundary.startsWith('Geometric')?'IFC space outline · geometric match; room name unverified':'IFC room boundary available'):'Room boundary unavailable · showing sensor surroundings'}</small>}</div>
  <div className="bim-gesture-help">Drag to rotate · Ctrl/⌘ + scroll to zoom · scroll to move page</div>
  <div className="bim-navigation-dock"><div className="bim-camera-actions"><button title="Whole building" aria-label="Whole building view" disabled={!view.ready} onClick={home}><Home size={15}/><span>Reset</span></button><button title="Fit the model" aria-label="Fit current view" disabled={!view.ready} onClick={()=>controller.current?.fit()}><Scan size={15}/><span>Fit</span></button><details className="bim-camera-more"><summary aria-label="More camera controls" title="More camera controls"><MoreHorizontal size={17}/></summary><div className="bim-camera-more-panel"><button aria-label="3D orbit view" aria-pressed={view.view==='orbit'} disabled={!view.ready} onClick={()=>controller.current?.setView('orbit')}><Box size={15}/><span>3D</span></button><button aria-label="Top-down view" aria-pressed={view.view==='plan'} disabled={!view.ready} onClick={()=>controller.current?.setView('plan')}><Map size={15}/><span>{selected?'Room plan':'Top'}</span></button><button aria-label="Zoom in" disabled={!view.ready} onClick={()=>controller.current?.zoom(.8)}><Plus size={16}/></button><button aria-label="Zoom out" disabled={!view.ready} onClick={()=>controller.current?.zoom(1.25)}><Minus size={16}/></button></div></details></div>
   <div className="bim-sensor-switcher"><button aria-label="Previous sensor" disabled={!view.ready||!scoped.length} onClick={()=>step(-1)}><ArrowLeft size={14}/></button><select aria-label="Choose room and sensor" value={selected?.code||''} disabled={!view.ready} onChange={e=>e.target.value&&onSensorSelect(e.target.value)}><option value="">Choose a room or sensor</option>{navigation.levels.map(level=>{const points=POINTS.filter(p=>p.floor===level.id);return points.length?<optgroup key={level.id} label={level.label}>{points.map(p=><option key={p.code} value={p.code}>{sensorTitle(p)}</option>)}</optgroup>:null})}</select><button aria-label="Next sensor" disabled={!view.ready||!scoped.length} onClick={()=>step(1)}><ArrowRight size={14}/></button></div>
  </div>
  {selected&&selectedDisplay&&<div className="bim-focus-reading" aria-live="polite"><LocateFixed size={14}/><div><strong>{roomTitle(selected)} · {METRICS[selected.sensorType as keyof typeof METRICS]?.label||selected.label}</strong><span>{floorLabel(selected.floor)} · {selectedDisplay.status}</span></div><code style={{color:selectedDisplay.colour}}>{readings[selected.code]?.value!=null&&selected.unit!=='binary'?<><ValueMotion value={readings[selected.code].value!}/>{' '+selected.unit}</>:selectedDisplay.value}</code></div>}
  {error&&view.ready&&<div role="status" className="bim-inline-error">{error}</div>}
 </div></div>;
}
