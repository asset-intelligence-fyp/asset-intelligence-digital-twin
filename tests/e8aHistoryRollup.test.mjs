import test from 'node:test';
import assert from 'node:assert/strict';
import {createE8AFiveMinuteHistory} from '../server/e8aHistoryRollup.js';

test('retains last real value per five-minute bucket even if raw history is truncated',()=>{
 const cache=createE8AFiveMinuteHistory();
 const start=Date.parse('2026-01-01T00:00:00Z');
 let raw=[];
 for(let i=0;i<3000;i++){
  const row={point_code:'TEMP-1',timestamp:new Date(start+i*5000).toISOString(),
    value:20+i*.001,quality:'simulated'};
  cache.observe([row],'run-a');
  raw.push(row);raw=raw.slice(-40);
 }
 const recent=cache.read(['TEMP-1'],'run-a');
 assert.equal(raw.length,40);
 assert.equal(recent.length,50);
 assert.equal(recent[0].value,20.059);
 assert.equal(recent.at(-1).value,22.999);
 assert.ok(recent.every((r,i)=>i===0||Date.parse(r.timestamp)>Date.parse(recent[i-1].timestamp)));
});
test('rejects missing/nonfinite values and accepts PostgreSQL Date timestamps',()=>{
 const cache=createE8AFiveMinuteHistory();
 cache.observe([
  {point_code:'RH-1',timestamp:new Date('2026-01-01T00:00:00Z'),value:60,quality:'simulated'},
  {point_code:'RH-1',timestamp:'2026-01-01T00:01:00Z',value:null,quality:'missing'},
  {point_code:'RH-1',timestamp:'2026-01-01T00:04:00Z',value:90,quality:'invalid'},
  {point_code:'RH-1',timestamp:'2026-01-01T00:04:59Z',value:61,quality:'simulated'},
 ],'run-a');
 assert.equal(cache.read(['RH-1'],'run-a').length,1);
 assert.equal(cache.read(['RH-1'],'run-a')[0].value,61);
});
test('new replay does not inherit an old source-clock reference',()=>{
 const cache=createE8AFiveMinuteHistory();
 cache.observe([{point_code:'TEMP-1',timestamp:'2026-01-01T00:00:00Z',value:20}],'run-a');
 cache.observe([{point_code:'TEMP-1',timestamp:'2026-02-01T00:00:00Z',value:25}],'run-b');
 assert.equal(cache.read(['TEMP-1'],'run-a').length,0);
 assert.equal(cache.read(['TEMP-1'],'run-b').length,1);
});
test('retention is based on source time and never fabricates missing buckets',()=>{
 const cache=createE8AFiveMinuteHistory({retentionDays:1});
 cache.observe([
  {point_code:'CO2-1',timestamp:'2026-01-01T00:00:00Z',value:400},
  {point_code:'CO2-1',timestamp:'2026-01-03T00:00:00Z',value:500},
 ],'run-a');
 const r=cache.read(['CO2-1']);
 assert.deepEqual(r.map(x=>x.value),[500]);
});
