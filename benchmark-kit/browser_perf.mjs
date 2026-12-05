#!/usr/bin/env node
// Optional REAL Chrome test using locally installed Playwright: npm install --no-save playwright
// Uses graphical Chrome (WebGL 2) where available; records reload+viewer readiness and animation-frame smoothness.
import fs from 'node:fs';import path from 'node:path';
import {chromium} from 'playwright';
function arg(name,fall){let i=process.argv.indexOf('--'+name);return i<0?fall:process.argv[i+1];}
const base=String(arg('base','http://127.0.0.1:5173')).replace(/\/$/,'');
const out=path.resolve(arg('out','results/browser.json'));
const reloads=Number(arg('reloads',5));
const duration=Number(arg('duration',60));
const headless=arg('headless','false')==='true';
if(!Number.isInteger(reloads)||reloads<1||!Number.isFinite(duration)||duration<15)throw Error('reloads>=1 and duration>=15 required');
const q=(v,p)=>{const a=v.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?a[Math.max(0,Math.ceil(a.length*p)-1)]:null;};
const b=await chromium.launch({channel:'chrome',headless});
const ctx=await b.newContext({viewport:{width:1440,height:900}});
const page=await ctx.newPage();
const errors=[];page.on('pageerror',err=>errors.push(String(err)));
page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
async function measureReload(){
 const at=Date.now();if(trials.length===0)await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});else await page.reload({waitUntil:'domcontentloaded',timeout:45000});
 const domReady=Date.now()-at;
 let viewerReady=null,viewerError=null,webgl2=false;
 try{
  await page.locator('canvas.xeokit-canvas').waitFor({state:'attached',timeout:20000});
  webgl2=await page.evaluate(()=>!!document.querySelector('canvas.xeokit-canvas')?.getContext('webgl2'));
  await page.waitForFunction(()=>!document.querySelector('.viewer-loading'),null,{timeout:45000});
  viewerReady=Date.now()-at;
 }catch(e){viewerError=String(e).slice(0,250);}
 const nav=await page.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0];return n?{dom_content_loaded_ms:n.domContentLoadedEventEnd,load_ms:n.loadEventEnd,transfer_bytes:n.transferSize,decoded_bytes:n.decodedBodySize}:null;});
 return {dom_ready_ms:domReady,viewer_ready_ms:viewerReady,viewer_error:viewerError,webgl2,nav};
}
console.log(`Browser test ${base} (${reloads} reloads, ${duration}s frame monitoring)`);
const trials=[];
for(let i=0;i<reloads;i++){const trial=await measureReload();trials.push(trial);console.log('Reload',i+1,trial);}
// The viewer is in view at initial page load. Avoid mouse animation; measure sustained 1 Hz update effect.
if(arg('reset-latency','false')==='true'){
 const r=await fetch('http://127.0.0.1:3001/api/benchmarks/reset',{method:'POST'});
 console.log('Latency reset',r.status);
}
const framesJob=page.evaluate(ms=>new Promise(resolve=>{
 const values=[];let prior=performance.now();const began=prior;
 function tick(now){values.push(now-prior);prior=now;if(now-began<ms)requestAnimationFrame(tick);else resolve({values,visibility:document.visibilityState,elapsed_ms:now-began});}
 requestAnimationFrame(tick);
}),duration*1000);
await new Promise(r=>setTimeout(r,Math.round(duration*500)));
const interactions=[];
for(const [name,selector] of [['next_sensor','button[aria-label="Next sensor"]'],['xray_mode','.bim-render-modes button:nth-child(2)'],['heatmap_mode','.bim-render-modes button:nth-child(3)']]){
 const at=Date.now();try{await page.locator(selector).click({timeout:10000});interactions.push({name,ok:true,click_resolved_ms:Date.now()-at});}catch(e){interactions.push({name,ok:false,error:String(e).slice(0,250)});}
}
const frames=await framesJob;
const intervals=frames.values.filter(x=>x>0&&Number.isFinite(x));
const benchmark=await fetch('http://127.0.0.1:3001/api/benchmarks/latency').then(r=>r.ok?r.json():null).catch(()=>null);
const result={metadata:{url:base,headless,tool:'Playwright Chrome',measurement:'One real browser, not 1000 GPU-rendered browsers',date_utc:new Date().toISOString(),duration_seconds:duration},reloads:trials,viewer_ready_p95_ms:q(trials.map(x=>x.viewer_ready_ms),.95),dom_ready_p95_ms:q(trials.map(x=>x.dom_ready_ms),.95),interactions,frame_intervals:{count:intervals.length,median_ms:q(intervals,.5),p95_ms:q(intervals,.95),p99_ms:q(intervals,.99),max_ms:q(intervals,1),over_50ms:intervals.filter(x=>x>50).length,over_100ms:intervals.filter(x=>x>100).length,estimated_frames_per_second:intervals.length/(frames.elapsed_ms/1000),visibility:frames.visibility},page_errors:errors.slice(0,200),latency_benchmark:benchmark,limitations:['rAF cadence is a browser-main-thread responsiveness indicator, not independently verified xeokit GPU frame completion.','Reload timings are for one browser; compare baseline and under SSE load with matching settings.']};
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(result,null,2));
if(benchmark)fs.writeFileSync(path.join(path.dirname(out),'latency.json'),JSON.stringify(benchmark,null,2));
console.log('Saved',out);await b.close();
