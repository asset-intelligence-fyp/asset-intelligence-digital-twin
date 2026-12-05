// Local-only research bridge. No changes to telemetry, AI monitoring or database.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const experiment=path.join(root,'TwinLabs-Forecast','experiments');
const outputs=path.join(experiment,'outputs','jan2026');
const models=['qwen3:1.7b','qwen3:4b'];
const methods=['original','structured','analogue','agentic'];
const metrics=['temperature','humidity','co2','energy'];
function cases(){
 return fs.readFileSync(path.join(outputs,'requests.jsonl'),'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse).map(r=>{
  const p=r.prompt,c=p.context;
  if(r.case_id!==p.case_id||c.history_days!==90||c.observed_end>=p.as_of_date||c.known_future_calendar.future_actual_values_available!==false)throw Error('Invalid prepared case');
  return {case_id:r.case_id,room_id:p.room_id,forecast_start:p.forecast_start,forecast_end_exclusive:p.forecast_end_exclusive,observed_start:c.observed_start,observed_end:c.observed_end,history_days:c.history_days,weeks:c.historical_weekly_averages,reference:c.last_31d_means,calendar:c.known_future_calendar};
 });
}
export function registerResearchForecast(app){
 let running=false;
 const local=(req,res,next)=>{
  const origin=req.headers.origin;
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||origin&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))return res.sendStatus(403);
  res.setHeader('Cache-Control','no-store');next();
 };
 app.get('/api/research-forecast/cases',local,(_req,res)=>{
  try{res.json({cases:cases(),models,methods,method:'agentic'})}
  catch{res.status(503).json({error:'Prepared forecast cases are missing or invalid. Check TwinLabs-Forecast/experiments/outputs/jan2026/requests.jsonl.'})}
 });
 app.get('/api/research-forecast/validation',local,(req,res)=>{
  if(!models.includes(req.query.model))return res.status(400).json({error:'Unsupported model'});
  try{const slug=req.query.model.replace(':','_').replace('.','_');const s=JSON.parse(fs.readFileSync(path.join(outputs,`summary_${slug}.json`),'utf8'));
   if(s.model!==req.query.model)throw Error('Model mismatch');
   res.json({scope:s.scope,holdout:s.holdout,valid_cases:s.valid_cases,scheduled_cases:s.scheduled_cases,by_metric:Object.fromEntries(metrics.map(m=>[m,{llm:s.by_metric[m].llm,last_31d:s.by_metric[m].last_31d}]))});
  }catch{res.status(404).json({error:'Archived benchmark summary unavailable'})}
 });
 app.post('/api/research-forecast/generate',local,(req,res)=>{
  const {case_id,model,method='agentic'}=req.body||{};
  if(typeof case_id!=='string'||!/^CASE-\d{3}$/.test(case_id)||!models.includes(model)||!methods.includes(method))return res.status(400).json({error:'Select a valid research case and model'});
  try{if(!cases().some(c=>c.case_id===case_id))return res.status(400).json({error:'Research case not found'})}catch{return res.status(503).json({error:'Prepared cases unavailable'})}
  if(running)return res.status(429).json({error:'A forecast is already running. Try again after it completes.'});
  running=true;
  const python=process.env.PYTHON||(process.platform==='win32'?'py':'python3');
  const args=[...(process.platform==='win32'&&!process.env.PYTHON?['-3']:[]),path.join(experiment,'web_forecast.py'),case_id,model,method];
  execFile(python,args,{cwd:root,timeout:760000,maxBuffer:1024*1024},(error,stdout)=>{
   running=false;
   try{const data=JSON.parse(stdout);if(error||data.status!=='valid')return res.status(503).json({error:data.error||'Forecast inference failed. Check Ollama.'});
    if(data.case_id!==case_id||data.model!==model||data.method!==method||(method==='agentic'&&!(data.tool_calls>0))||!metrics.every(k=>Number.isFinite(data.predictions?.[k])))throw Error('Unexpected model output');
    res.json(data);
   }catch{res.status(503).json({error:'Forecast process failed or returned invalid output. Check Ollama, model availability and Python.'})}
  });
 });
}
