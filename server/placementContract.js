import fs from 'node:fs';import {validatePlacement} from '../shared/placementMath.js';
const navigation=JSON.parse(fs.readFileSync(new URL('../shared/modelNavigation.json',import.meta.url),'utf8'));
const xs=navigation.sensors.map(s=>s.position[0]),zs=navigation.sensors.map(s=>s.position[2]);
const limits=[Math.min(...xs)-100,Math.min(...zs)-100,Math.max(...xs)+100,Math.max(...zs)+100];
export function placementFor(value,loc){
 if(value==null)return null;
 if(loc.building_code!=='SNOWDON'){const e=Error('Only the loaded BIM building supports placement.');e.code='22P02';throw e}
 try{return validatePlacement(value,navigation.levels.find(l=>l.id===loc.floor_level),limits)}catch(e){e.code='22P02';throw e}
}
