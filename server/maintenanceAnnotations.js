import fs from 'node:fs';
import {anchorPosition} from '../shared/sectionMaintenanceMath.js';
const navigation=JSON.parse(fs.readFileSync(new URL('../shared/modelNavigation.json',import.meta.url),'utf8'));
const builtIn=new Map(navigation.sensors.map(s=>[s.code,s]));
export function annotationRow(row){
 let position=null,anchor_type=null;
 // Explicit saved wall attachment takes precedence over a sensor's anchor.
 if(row.building_code==='SNOWDON'){
  if(row.viewer_anchor?.floor===row.floor_level){position=anchorPosition(row.viewer_anchor);if(position)anchor_type='wall';}
  if(!position&&row.sensor_placement?.floor===row.floor_level){position=anchorPosition(row.sensor_placement);if(position)anchor_type='sensor';}
  const sensor=builtIn.get(row.point_code);
  if(!position&&sensor?.floor===row.floor_level){position=anchorPosition(sensor);if(position)anchor_type='sensor';}
 }
 return {maintenance_id:Number(row.maintenance_id),asset_id:row.location_code,location_name:row.display_name,floor_level:row.floor_level,point_code:row.point_code,event_type:row.event_type,event_date:row.event_date,maintenance_status:row.maintenance_status,description:row.description,annotation_position:position,anchor_type};
}
export async function readMaintenance(pool){
 const result=await pool.query(`SELECT m.maintenance_id,m.location_code,m.point_code,m.event_type,m.event_date,m.description,m.maintenance_status,m.viewer_anchor,l.display_name,l.floor_level,l.building_code,s.viewer_placement AS sensor_placement FROM digital_twin.maintenance_events m JOIN digital_twin.monitoring_locations l USING(location_code) LEFT JOIN digital_twin.sensor_registry s ON s.point_code=m.point_code ORDER BY m.event_date DESC,m.maintenance_id DESC LIMIT 250`);
 return result.rows.map(annotationRow);
}
