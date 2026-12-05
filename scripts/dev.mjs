import {spawn} from 'node:child_process';
import dotenv from 'dotenv';
dotenv.config();
if(!process.env.TWIN_STORAGE&&!process.env.DATABASE_URL&&!process.env.PGDATABASE)process.env.TWIN_STORAGE='memory';
const python=process.env.PYTHON||(process.platform==='win32'?'py':'python3');
const pythonArgs=!process.env.PYTHON&&process.platform==='win32'?['-3']:[];
const bridge=spawn(python,[...pythonArgs,'llm_service/bridge.py'],{stdio:'inherit'});
const e8aBridge=process.env.E8A_MONITOR_ENABLED==='false'?null:
 spawn(python,[...pythonArgs,'llm_service/e8a_bridge.py'],{stdio:'inherit'});
const api=spawn(process.execPath,['server/sensorServer.js'],{stdio:'inherit'});
const web=spawn(process.execPath,['node_modules/vite/bin/vite.js',...process.argv.slice(2)],{stdio:'inherit'});
const children=[bridge,...(e8aBridge?[e8aBridge]:[]),api,web];

const autostart =
 (process.env.SIMULATOR_MODE!=='replay'||process.env.DATASET_PATH)
 && process.env.SIMULATOR_AUTOSTART!=='false';

const continuousHybrid =
 (process.env.SIMULATOR_MODE||'hybrid')==='hybrid'
 && Number(process.env.SIM_TICKS||0)===0;

let simulator=null;
let restartTimer=null;
let restartDelay=2000;
let stopping=false;

function startSimulator(){
 if(stopping||!autostart)return;
 const started=Date.now();
 simulator=spawn(process.execPath,['scripts/run-simulator.mjs'],{stdio:'inherit'});
 simulator.on('error',error=>{
  console.error('[Simulator] Process error:',error.message);
 });
 simulator.once('close',(code,signal)=>{
  simulator=null;
  if(stopping)return;
  console.error('[Simulator] Exited:',code,signal||'');
  if(!continuousHybrid)return;
  if(Date.now()-started>=60000)restartDelay=2000;
  console.log('[Simulator] Automatic restart scheduled in '+restartDelay/1000+' seconds');
  restartTimer=setTimeout(startSimulator,restartDelay);
  restartDelay=Math.min(30000,restartDelay*2);
 });
}

function stop(code=0){
 if(stopping)return;
 stopping=true;
 clearTimeout(restartTimer);
 for(const child of [...children,simulator].filter(Boolean)){
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
 }
 process.exitCode=code;
}

for(const child of children){
 child.on('exit',code=>stop(code||0));
 child.on('error',e=>{console.error(e.message);stop(1)});
}

for(const signal of ['SIGINT','SIGTERM']){
 process.on(signal,()=>stop());
}

if(autostart)startSimulator();
else console.log('Simulator autostart disabled.');
