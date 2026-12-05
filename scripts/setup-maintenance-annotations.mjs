import dotenv from 'dotenv';import pg from 'pg';import {readMaintenance} from '../server/maintenanceAnnotations.js';dotenv.config();
if(process.env.TWIN_STORAGE==='memory'||process.env.TWIN_DB_SCHEMA!=='digital_twin')throw Error('Configure the existing digital_twin PostgreSQL database first.');
const pool=new pg.Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{host:process.env.PGHOST||'localhost',port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE||'digital_twin_18',...(process.env.PGUSER?{user:process.env.PGUSER}:{}),...(process.env.PGPASSWORD?{password:process.env.PGPASSWORD}:{})});
let c;try{c=await pool.connect();await c.query('BEGIN');
 const cols=await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='digital_twin' AND table_name='maintenance_events'");
 const names=new Set(cols.rows.map(r=>r.column_name));const missing=['maintenance_id','location_code','event_type','event_date','description','maintenance_status'].filter(k=>!names.has(k));
 if(missing.length)throw Error('Existing maintenance schema is missing required columns: '+missing.join(', ')+'. Do not reset the database; inspect the earlier migration.');
 await c.query(`ALTER TABLE digital_twin.maintenance_events ADD COLUMN IF NOT EXISTS point_code TEXT REFERENCES digital_twin.sensor_registry(point_code);
 ALTER TABLE digital_twin.maintenance_events ADD COLUMN IF NOT EXISTS performed_by TEXT;
 ALTER TABLE digital_twin.maintenance_events ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
 ALTER TABLE digital_twin.maintenance_events ALTER COLUMN created_at SET DEFAULT now();
 ALTER TABLE digital_twin.maintenance_events ADD COLUMN IF NOT EXISTS viewer_anchor JSONB;`);
 const result=await c.query('SELECT count(*)::int AS records FROM digital_twin.maintenance_events');
 const preview=await readMaintenance(c);
 await c.query('COMMIT');console.log('Maintenance annotation schema ready. Existing records:',result.rows[0].records,'; retrievable:',preview.length);
 console.log('No historical records were deleted.');
}catch(e){if(c)await c.query('ROLLBACK').catch(()=>{});console.error(e.message);process.exitCode=1;}finally{c?.release();await pool.end()}
