import {maintenanceClick} from '../../shared/maintenanceFocusMath.js';
import {AnnotationsPlugin} from '@xeokit/xeokit-sdk';
import {escapeAnnotation,retainedBySection} from '../../shared/sectionMaintenanceMath.js';
import './maintenanceAnnotations.css';
export function createMaintenanceLayer(viewer,container,onFocus=()=>{}){
 const plugin=new AnnotationsPlugin(viewer,{id:'twinlabs-maintenance',container,markerHTML:'<button type="button" class="tl-work-pin tl-work-pin-{{pinState}}" title="Click for note · Double-click to focus room" aria-label="Open maintenance note; double-click to focus room">M</button>',labelHTML:'<div class="tl-work-label"><strong>{{title}}</strong><small>{{status}}</small><p>{{description}}</p><small>{{location}} · {{date}}</small></div>'});
 const entries=new Map();let floor='all',enabled=true,section=null,selected=null;
 function visibility(){for(const [id,e] of entries){const visible=enabled&&(floor==='all'||floor===e.row.floor_level)&&retainedBySection(e.row.annotation_position,section);e.annotation.setMarkerShown(visible);e.annotation.setLabelShown(visible&&selected===id);}}
 let lastClick=null;
 plugin.on('markerClicked',annotation=>{
  const entry=entries.get(annotation.id);if(!entry)return;
  const click=maintenanceClick(lastClick,annotation.id,performance.now());lastClick=click.previous;
  if(click.double){selected=annotation.id;visibility();onFocus(entry.row);return}
  selected=selected===annotation.id?null:annotation.id;visibility();
 });
 function update(rows,show){
  enabled=show===true;
  const valid=(Array.isArray(rows)?rows:[]).filter(r=>Number.isSafeInteger(r.maintenance_id)&&r.maintenance_id>0&&Array.isArray(r.annotation_position)&&r.annotation_position.length===3&&r.annotation_position.every(Number.isFinite));
  const ids=new Set(valid.map(r=>'maintenance-'+r.maintenance_id));
  for(const id of [...entries.keys()])if(!ids.has(id)){plugin.destroyAnnotation(id);entries.delete(id);if(selected===id)selected=null;}
  for(const row of valid){const id='maintenance-'+row.maintenance_id,signature=JSON.stringify(row);let entry=entries.get(id);if(entry?.signature===signature)continue;
   if(entry)plugin.destroyAnnotation(id);
   const annotation=plugin.createAnnotation({id,worldPos:row.annotation_position,occludable:false,markerShown:false,labelShown:false,values:{pinState:row.maintenance_status==='Completed'?'completed':row.maintenance_status==='Cancelled'?'cancelled':'open',title:escapeAnnotation(row.event_type),status:escapeAnnotation(row.maintenance_status),description:escapeAnnotation(row.description),location:escapeAnnotation(row.location_name||row.asset_id),date:escapeAnnotation(new Date(row.event_date).toLocaleString())}});
   entries.set(id,{row,signature,annotation});
  }
  visibility();
 }
 return {update,scope(value,plane){floor=value;section=plane;visibility()},destroy(){plugin.destroy();entries.clear()}};
}
