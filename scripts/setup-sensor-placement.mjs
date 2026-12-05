import dotenv from 'dotenv';import pg from 'pg';dotenv.config();
if(process.env.TWIN_STORAGE==='memory'||process.env.TWIN_DB_SCHEMA!=='digital_twin')throw Error('Configure the existing digital_twin PostgreSQL database first.');
const pool=new pg.Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{host:process.env.PGHOST||'localhost',port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE||'digital_twin_18',...(process.env.PGUSER?{user:process.env.PGUSER}:{}),...(process.env.PGPASSWORD?{password:process.env.PGPASSWORD}:{})});
try{await pool.query('ALTER TABLE digital_twin.sensor_registry ADD COLUMN IF NOT EXISTS viewer_placement JSONB');console.log('Sensor placement column ready. Existing records preserved.')}finally{await pool.end()}
