import pg from 'pg';import dotenv from 'dotenv';
dotenv.config();
const schema=process.env.TWIN_DB_SCHEMA==='digital_twin'?'digital_twin':'twin18';
const pool=new pg.Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{host:process.env.PGHOST||'localhost',port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE||'digital_twin_18',...(process.env.PGUSER?{user:process.env.PGUSER}:{}),...(process.env.PGPASSWORD?{password:process.env.PGPASSWORD}:{})});
try{
 const c=await pool.connect();try{await c.query('BEGIN');
 const check=await c.query('SELECT to_regclass($1) AS name',[`${schema}.sensor_readings`]);if(!check.rows[0]?.name)throw Error(`Existing ${schema}.sensor_readings table not found; no changes made.`);
 await c.query(`CREATE TABLE IF NOT EXISTS ${schema}.simulation_context_history (replay_id text NOT NULL,reading_timestamp timestamptz NOT NULL,sequence bigint NOT NULL,context jsonb NOT NULL,PRIMARY KEY(replay_id,reading_timestamp))`);
 await c.query('COMMIT');console.log(`Ready: ${schema}.simulation_context_history. Existing tables preserved.`);
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}finally{await pool.end()}
