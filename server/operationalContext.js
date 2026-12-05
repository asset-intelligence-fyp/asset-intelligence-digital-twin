// Synthetic operational context only, one record per accepted hybrid batch.
export function registerOperationalContext(app,{pool,schema,getReplay}){
 if(!['twin18','digital_twin'].includes(schema))throw Error('Unsupported schema');
 let memory=[];
 const table=`${schema}.simulation_context_history`;
 async function persist(client,replay,timestamp,sequence,context){
  if(client){await client.query(`INSERT INTO ${table}(replay_id,reading_timestamp,sequence,context) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(replay_id,reading_timestamp) DO UPDATE SET sequence=EXCLUDED.sequence,context=EXCLUDED.context`,[replay,timestamp,sequence,JSON.stringify(context)]);}
  else{memory=memory.filter(r=>r.replay_id===replay&&r.timestamp!==timestamp);memory.push({replay_id:replay,timestamp,sequence,context});memory=memory.slice(-18000);}
 }
 app.get('/api/simulation/context-history',async(req,res)=>{
  const origin=req.headers.origin;
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||origin&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))return res.sendStatus(403);
  const limit=Number(req.query.limit??120);
  if(!Number.isSafeInteger(limit)||limit<1||limit>2000)return res.status(400).json({error:'limit must be an integer from 1 to 2000'});
  try{
   const replay=await getReplay();
   const rows=!replay?[]:pool?(await pool.query(`SELECT replay_id,reading_timestamp AS timestamp,sequence,context FROM ${table} WHERE replay_id=$1 ORDER BY reading_timestamp DESC LIMIT $2`,[replay,limit])).rows.reverse():memory.filter(r=>r.replay_id===replay).slice(-limit).sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
   res.setHeader('Cache-Control','no-store');res.json({synthetic:true,storage:pool?'postgresql':'temporary_memory',replay_id:replay,count:rows.length,rows});
  }catch(e){console.error('Context history unavailable:',e.message);res.status(503).json({error:'Context history unavailable. Check database setup.'});}
 });
 return {persist};
}
