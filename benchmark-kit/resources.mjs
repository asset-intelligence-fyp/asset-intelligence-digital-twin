#!/usr/bin/env node
// Mac process snapshot sampling. ps %CPU can exceed 100 for multicore processes. RSS in KiB.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';import path from 'node:path';
function arg(name,fall){let i=process.argv.indexOf('--'+name);return i<0?fall:process.argv[i+1];}
const out=path.resolve(arg('out','results/resources.csv'));
const seconds=Number(arg('seconds',125));
const every=Number(arg('every',2));
if(!Number.isFinite(seconds)||seconds<=0||!Number.isFinite(every)||every<=0)throw Error('invalid duration');
fs.mkdirSync(path.dirname(out),{recursive:true});
const fd=fs.openSync(out,'w');fs.writeSync(fd,'utc,category,pid,cpu_percent,rss_mb,command\n');
const rules=[['api',/node .*server\/sensorServer\.js/],['vite',/node.*vite/],['simulator',/python.*tools\.hybrid_simulator\.run/],['llm_bridge',/python.*llm_service\/bridge\.py/],['ollama',/ollama/],['chrome',/(Google Chrome|Chromium|chrome)/],['load_generator',/node .*sse_users\.mjs|\/k6 /]];
const until=Date.now()+seconds*1000;
console.log(`Recording process resource snapshots for ${seconds} s -> ${out}`);
while(Date.now()<until){
 const utc=new Date().toISOString();
 try {
  const ps=execFileSync('ps',['-axo','pid=,%cpu=,rss=,command='],{encoding:'utf8',maxBuffer:20_000_000});
  for(const line of ps.split('\n')){
   const match=line.trim().match(/^(\d+)\s+([\d.]+)\s+(\d+)\s+(.+)$/);if(!match)continue;
   const [,pid,cpu,rss,command]=match;
   for(const [category,pattern] of rules){if(pattern.test(command)){
    const escaped=command.replaceAll('"','""');fs.writeSync(fd,`${utc},${category},${pid},${cpu},${(Number(rss)/1024).toFixed(2)},"${escaped}"\n`);
    break;
   }}
  }
 }catch(e){console.error('ps failed:',String(e));}
 await new Promise(r=>setTimeout(r,every*1000));
}
fs.closeSync(fd);console.log('Resource log saved.');
