// Dry-run by default; apply only with --apply. No readings or IDs are deleted.
import pg from 'pg';
import dotenv from 'dotenv';
import {registry} from '../server/sensorContract.js';
dotenv.config();
const apply=process.argv.includes('--apply');
const schemaArg=process.argv.indexOf('--schema');
const schema=schemaArg>=0?process.argv[schemaArg+1]:'digital_twin';
if(!['digital_twin','twin18'].includes(schema))throw Error('Choose digital_twin or twin18');
const pool=new pg.Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{host:process.env.PGHOST||'localhost',port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE||'digital_twin_18',...(process.env.PGUSER?{user:process.env.PGUSER}:{}),...(process.env.PGPASSWORD?{password:process.env.PGPASSWORD}:{})});
let c;
try{
 c=await pool.connect();
 await c.query('BEGIN');
 await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,['twinlabs-spatial-registry:'+schema]);
 const exists=await c.query('SELECT to_regclass($1) AS name',[schema+'.sensor_registry']);
 if(!exists.rows[0]?.name)throw Error('Sensor registry not found; run the existing schema setup first.');
 const before=await c.query(`SELECT point_code,location_code,floor_level,measurement_type,unit FROM ${schema}.sensor_registry WHERE point_code=ANY($1::text[]) ORDER BY point_code FOR UPDATE`,[registry.map(p=>p.code)]);
 const counts=await c.query(`SELECT count(*)::text AS n FROM ${schema}.sensor_readings`);
 const byCode=new Map(before.rows.map(r=>[r.point_code,r]));
 for(const p of registry){
  const r=byCode.get(p.code);
  if(r&&(r.measurement_type!==p.sensorType||r.unit!==p.unit))throw Error('Existing measurement type/unit differs for '+p.code+'; review before migration.');
 }
 if(schema==='digital_twin'){
  await c.query(`INSERT INTO ${schema}.buildings(building_code,building_name,building_type) VALUES('SNOWDON','FYP whole building','Office') ON CONFLICT(building_code) DO NOTHING`);
  for(const floor of new Set(registry.map(p=>p.floor)))await c.query(`INSERT INTO ${schema}.building_floors(building_code,floor_level) VALUES('SNOWDON',$1) ON CONFLICT DO NOTHING`,[floor]);
  for(const p of new Map(registry.map(p=>[p.assetId,p])).values()){
   const loc=await c.query(`SELECT floor_level,building_code FROM ${schema}.monitoring_locations WHERE location_code=$1 FOR UPDATE`,[p.assetId]);
   if(loc.rowCount&&loc.rows[0].building_code!=='SNOWDON')throw Error('Conflicting building for location '+p.assetId);
   if(loc.rowCount&&loc.rows[0].floor_level!==p.floor){
    const custom=await c.query(`SELECT point_code FROM ${schema}.sensor_registry WHERE location_code=$1 AND NOT(point_code=ANY($2::text[]))`,[p.assetId,registry.map(x=>x.code)]);
    if(custom.rowCount)throw Error('Custom sensors at '+p.assetId+' require manual placement review before changing that location floor.');
   }
   await c.query(`INSERT INTO ${schema}.monitoring_locations(location_code,display_name,floor_level,building_code) VALUES($1,$2,$3,'SNOWDON') ON CONFLICT(location_code) DO UPDATE SET display_name=EXCLUDED.display_name,floor_level=EXCLUDED.floor_level`,[p.assetId,p.locationLabel,p.floor]);
  }
 }
 for(const p of registry){
  await c.query(`INSERT INTO ${schema}.sensor_registry(point_code,simulator_room_id,ifc_sensor_id,ifc_global_id,location_code,floor_level,measurement_type,unit,mapping_status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(point_code) DO UPDATE SET simulator_room_id=EXCLUDED.simulator_room_id,ifc_sensor_id=EXCLUDED.ifc_sensor_id,ifc_global_id=EXCLUDED.ifc_global_id,location_code=EXCLUDED.location_code,floor_level=EXCLUDED.floor_level,mapping_status=EXCLUDED.mapping_status`,[p.code,p.simulatorRoomId,p.ifcSensorId,p.guid,p.assetId,p.floor,p.sensorType,p.unit,p.mappingStatus]);
 }
 const after=await c.query(`SELECT point_code,location_code,floor_level,ifc_sensor_id FROM ${schema}.sensor_registry WHERE point_code=ANY($1::text[]) ORDER BY point_code`,[registry.map(p=>p.code)]);
 if(after.rowCount!==registry.length||after.rows.some(r=>{const p=registry.find(x=>x.code===r.point_code);return r.location_code!==p.assetId||r.floor_level!==p.floor||r.ifc_sensor_id!==p.ifcSensorId}))throw Error('Post-migration mapping check failed');
 const end=await c.query(`SELECT count(*)::text AS n FROM ${schema}.sensor_readings`);
 if(counts.rows[0].n!==end.rows[0].n)throw Error('Readings changed during migration. Pause the simulator and retry.');
 console.table(after.rows.map(r=>({legacy_id:r.point_code,old_floor:byCode.get(r.point_code)?.floor_level||'(new)',mapped_floor:r.floor_level,location:r.location_code,ifc_sensor:r.ifc_sensor_id})));
 await c.query(apply?'COMMIT':'ROLLBACK');
 console.log(`${apply?'COMMITTED':'DRY RUN ROLLED BACK'} — ${after.rowCount} built-in channels; ${end.rows[0].n} reading rows preserved. Custom sensors and historical point codes unchanged.`);
}catch(e){if(c)await c.query('ROLLBACK').catch(()=>{});console.error('Mapping repair aborted:',e.message);process.exitCode=1;}finally{c?.release();await pool.end();}
