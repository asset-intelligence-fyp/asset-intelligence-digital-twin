// E8-A-only retention of actual observed values from each source-time 5-minute bucket.
// The dashboard raw stream, SSE, alerts, and database rows remain untouched.
// No interpolation, invented samples or ground-truth labels.
const BAD_QUALITY=new Set(['missing','invalid','bad','fault','error']);

export function createE8AFiveMinuteHistory({retentionDays=7}={}){
 if(!Number.isFinite(retentionDays)||retentionDays<1||retentionDays>90)
  throw Error('E8-A rollup retentionDays must be 1..90');
 let runId=undefined,lastPruneBucket=null,latestBucket=-Infinity;
 const entries=new Map();
 const lifetimeMs=retentionDays*86400000;

 const observe=(rows,replayId)=>{
  if(runId!==replayId){
   runId=replayId;entries.clear();lastPruneBucket=null;latestBucket=-Infinity;
  }
  for(const row of rows||[]){
   if(!row||typeof row.point_code!=='string'||!row.point_code)continue;
   const sourceTimestamp=row.timestamp instanceof Date?row.timestamp.toISOString():row.timestamp;
   if(typeof sourceTimestamp!=='string')continue;
   const moment=Date.parse(sourceTimestamp);
   const value=row.value;
   if(!Number.isFinite(moment)||typeof value!=='number'||!Number.isFinite(value)||
      BAD_QUALITY.has(String(row.quality||'').toLowerCase()))continue;
   const bucket=Math.floor(moment/300000)*300000;
   const key=row.point_code+'|'+bucket;
   const previous=entries.get(key);
   if(!previous||previous.millis<=moment)
    entries.set(key,{point_code:row.point_code,timestamp:sourceTimestamp,
      value,quality:row.quality||'simulated',millis:moment,bucket});
   latestBucket=Math.max(latestBucket,bucket);
  }
  // Evict by the SIMULATED source clock, never wall-clock time. A replay of
  // 2026 data during 2027 must not be classified as stale on arrival.
  if(latestBucket!==lastPruneBucket&&Number.isFinite(latestBucket)){
   lastPruneBucket=latestBucket;
   const before=latestBucket-lifetimeMs;
   for(const [key,row] of entries)if(row.bucket<before)entries.delete(key);
  }
 };
 const read=(codes=null,replayId=runId)=>{
  if(replayId!==runId)return [];
  const allowed=codes===null?null:new Set(codes);
  return [...entries.values()].filter(row=>!allowed||allowed.has(row.point_code))
   .sort((a,b)=>a.millis-b.millis||a.point_code.localeCompare(b.point_code))
   .map(({point_code,timestamp,value,quality})=>({point_code,timestamp,value,quality}));
 };
 const state=()=>({replay_id:runId,rows:entries.size,
  oldest_bucket:entries.size?new Date(Math.min(...Array.from(entries.values(),r=>r.bucket))).toISOString():null,
  newest_bucket:Number.isFinite(latestBucket)?new Date(latestBucket).toISOString():null});
 return {observe,read,state};
}
