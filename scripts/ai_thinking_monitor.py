#!/usr/bin/env python3
"""TwinLabs optional local Qwen thinking relay. Standard library only."""
import argparse
import collections
import datetime
import http.client
import json
import pathlib
import re
import shutil
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEFAULT_URL = 'http://127.0.0.1:11435'
HTML = '''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TwinLabs · Qwen thinking</title><style>
:root{color-scheme:dark}body{margin:0;background:#10171f;color:#a6d6cc;font:15px/1.7 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}main{max-width:1000px;margin:0 auto;padding:36px 30px 70px}h1{font:inherit;margin:0 0 24px;opacity:.72}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}::selection{background:#355653;color:#fff}
</style><main><h1>Qwen / live thinking output</h1><pre id="trace">Waiting for an AI request…</pre></main><script>
const trace=document.getElementById('trace');let last='';async function poll(){try{const r=await fetch('/monitor/state',{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json();const text=data.length?data.map(x=>`${x.model} · ${x.source} · ${x.state}\\n${x.thinking|| (x.state==='generating'?'Waiting for thinking tokens…': 'No thinking text emitted by this call.')}\\n`).join('\\n'): 'Waiting for an AI request…';if(text!==last){const follow=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-90;trace.textContent=text;last=text;if(follow)window.scrollTo(0,document.documentElement.scrollHeight)}}catch{trace.textContent='Monitor disconnected. Reconnect to the local relay.';last=''}finally{setTimeout(poll,300)}}poll();
</script></html>'''

class Trace:
    def __init__(self):
        self.rows=collections.deque(maxlen=16);self.lock=threading.Lock();self.seq=0
    def begin(self,model,source):
        with self.lock:
            self.seq+=1
            row={'id':self.seq,'model':str(model)[:120],'source':source,'state':'generating','thinking':''}
            self.rows.append(row);return row
    def token(self,row,part):
        if isinstance(part,str) and part:
            with self.lock:row['thinking']=(row['thinking']+part)[-80000:]
    def finish(self,row,status):
        with self.lock:row['state']=status
    def snapshot(self):
        with self.lock:return [dict(x) for x in self.rows]

class Relay(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,port,upstream=11434,thinking=True,min_predict=4096):
        self.trace=Trace();self.upstream=upstream;self.thinking=thinking;self.min_predict=min_predict
        super().__init__(('127.0.0.1',port),Handler)

class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.0'
    def log_message(self,*args):pass
    def allowed(self):
        port=self.server.server_port
        return self.headers.get('Host') in {f'127.0.0.1:{port}',f'localhost:{port}'} and not self.headers.get('Origin')
    def reply(self,status,data,kind='application/json; charset=utf-8'):
        if not isinstance(data,bytes):data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer');self.end_headers();self.wfile.write(data)
    def do_GET(self):
        if not self.allowed():return self.reply(403,{'error':'Loopback requests only'})
        if self.path=='/':return self.reply(200,HTML.encode(),'text/html; charset=utf-8')
        if self.path=='/monitor/state':return self.reply(200,self.server.trace.snapshot())
        if self.path in ('/api/tags','/api/version','/api/ps'):return self.forward('GET',None)
        return self.reply(404,{'error':'Unknown route'})
    def do_POST(self):
        if not self.allowed():return self.reply(403,{'error':'Loopback requests only'})
        if self.path not in ('/api/chat','/api/generate','/api/show'):return self.reply(404,{'error':'Unknown route'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16*1024*1024:raise ValueError('Invalid request size')
            data=json.loads(self.rfile.read(size))
            if not isinstance(data,dict):raise ValueError('JSON object required')
        except (ValueError,UnicodeError) as exc:return self.reply(400,{'error':str(exc)})
        return self.forward('POST',data)
    def forward(self,method,data):
        conn=http.client.HTTPConnection('127.0.0.1',self.server.upstream,timeout=190)
        row=None;headers_sent=False
        try:
            monitored=self.path in ('/api/chat','/api/generate') and isinstance(data,dict) and str(data.get('model','')).lower().startswith('qwen3') and not data.get('tools')
            if monitored:
                source='Building assistant' if self.path=='/api/generate' else 'Forecast / model call'
                row=self.server.trace.begin(data.get('model'),source)
                originally_streaming=data.get('stream',True) is not False
                payload=dict(data);payload['stream']=True
                if self.server.thinking:
                    payload['think']=True
                    opts=dict(payload.get('options') or {})
                    n=opts.get('num_predict')
                    if isinstance(n,int) and 0<n<self.server.min_predict:opts['num_predict']=self.server.min_predict
                    payload['options']=opts
            else:payload=data
            conn.request(method,self.path,body=None if payload is None else json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
            upstream=conn.getresponse()
            if upstream.status!=200 or not monitored:
                if row:self.server.trace.finish(row,f'HTTP {upstream.status}')
                # Preserve non-monitored requests (including their original stream format).
                return self.reply(upstream.status,upstream.read(),upstream.getheader('Content-Type','application/json'))
            # Native Ollama newline-delimited JSON; preserve original caller's response shape.
            if originally_streaming:
                self.send_response(200);self.send_header('Content-Type','application/x-ndjson');self.send_header('Cache-Control','no-store');self.end_headers();headers_sent=True
            thinking=[];answer=[];last=None;error=None;message={};tool_calls=[]
            while True:
                raw=upstream.readline()
                if not raw:break
                if not raw.strip():continue
                item=json.loads(raw);last=item
                if item.get('error'):error=str(item['error']);break
                msg=item.get('message') or {}
                part=msg.get('thinking','') if self.path=='/api/chat' else item.get('thinking','')
                content=msg.get('content','') if self.path=='/api/chat' else item.get('response','')
                if isinstance(part,str):thinking.append(part);self.server.trace.token(row,part)
                if isinstance(content,str):answer.append(content)
                if isinstance(msg,dict):
                    message.update({k:v for k,v in msg.items() if k not in ('content','thinking','tool_calls')})
                    if msg.get('tool_calls'):tool_calls.extend(msg['tool_calls'])
                if originally_streaming:self.wfile.write(raw);self.wfile.flush()
                if item.get('done'):break
            if error or not last or not last.get('done'):
                self.server.trace.finish(row,'failed')
                if originally_streaming:self.wfile.write((json.dumps({'error':error or 'Incomplete Ollama stream'})+'\n').encode());return
                return self.reply(502,{'error':error or 'Incomplete Ollama stream'})
            status='finished' if thinking and any(thinking) else 'finished · no thinking emitted'
            if last.get('done_reason')=='length':status='token limit reached'
            self.server.trace.finish(row,status)
            if originally_streaming:return
            result=dict(last)
            if self.path=='/api/chat':
                result['message']={**message,'role':message.get('role','assistant'),'content':''.join(answer)}
                if any(thinking):result['message']['thinking']=''.join(thinking)
                if tool_calls:result['message']['tool_calls']=tool_calls
            else:
                result['response']=''.join(answer)
                if any(thinking):result['thinking']=''.join(thinking)
            return self.reply(200,result)
        except (BrokenPipeError,ConnectionResetError):
            if row:self.server.trace.finish(row,'connection closed')
        except Exception as exc:
            if row:self.server.trace.finish(row,'failed')
            if not headers_sent:
                try:self.reply(502,{'error':f'Ollama relay: {exc}'})
                except OSError:pass
        finally:conn.close()

def plan(root):
    # Only change explicit endpoint selection. No UI, prompts, validators, simulator or DB changes.
    rules=[('server/buildingAssistant.js',r"process\.env\.OLLAMA_URL\s*\|\|\s*['\"]http://127\.0\.0\.1:11434['\"]",'process.env.TWINLABS_MONITOR_URL||process.env.OLLAMA_URL||\'http://127.0.0.1:11434\''),('server/operationalForecast.js',r"process\.env\.OLLAMA_HOST\s*\|\|\s*['\"]http://127\.0\.0\.1:11434['\"]",'process.env.TWINLABS_MONITOR_URL||process.env.OLLAMA_HOST||\'http://127.0.0.1:11434\'')]
    updates={}
    for relative,pattern,replacement in rules:
        p=root/relative
        if not p.is_file():raise ValueError(f'Missing {relative}; no files changed.')
        old=p.read_text();marker='process.env.TWINLABS_MONITOR_URL||'
        if marker in old:
            # Ensure all occurrences have been updated; do not double-prefix.
            if re.search(pattern,old.replace(marker+replacement[len(marker):],'')):raise ValueError(f'Partial previous install in {relative}; no files changed.')
            continue
        new,n=re.subn(pattern,lambda _:replacement,old)
        if n not in ({1,2} if 'buildingAssistant' in relative else {1}):raise ValueError(f'Unexpected endpoint in {relative}: {n} matches; no files changed.')
        updates[p]=new
    p=root/'TwinLabs-Forecast/experiments/web_forecast.py'
    if p.is_file():
        old=p.read_text()
        if 'TWINLABS_MONITOR_URL' not in old:
            new,n=re.subn(r"(['\"])http://127\.0\.0\.1:11434\1",'os.environ.get("TWINLABS_MONITOR_URL", "http://127.0.0.1:11434")',old)
            if n not in (1,2):raise ValueError(f'Unexpected research endpoint: {n} matches; no files changed.')
            if not re.search(r'^import os\s*$',new,re.M):
                if new.count('import argparse\n')!=1:raise ValueError('Unexpected research imports; no files changed.')
                new=new.replace('import argparse\n','import argparse\nimport os\n',1)
            compile(new,str(p),'exec');updates[p]=new
    return updates

def install(check=False):
    root=pathlib.Path.cwd();updates=plan(root)
    if not (root/'package.json').is_file():raise ValueError('Run inside TwinLabs.')
    target=root/'scripts/ai_thinking_monitor.py';source=pathlib.Path(__file__).resolve()
    if target!=source and (not target.exists() or target.read_bytes()!=source.read_bytes()):updates[target]=source.read_text()
    if check:print('Preflight passed. No files changed.');return
    if not updates:print('Already installed.');return
    backup=root/'.git/twinlabs-local-backups'/('thinking-monitor-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
    if not (root/'.git').is_dir():raise ValueError('Expected a Git working directory. No files changed.')
    for p in updates:
        if p.exists():
            dest=backup/p.relative_to(root);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
    for p,content in updates.items():p.parent.mkdir(parents=True,exist_ok=True);p.write_text(content)
    print('Installed. Backups:',backup)
    print('Start relay: python3 scripts/ai_thinking_monitor.py --serve')
    print('Start site: TWINLABS_MONITOR_URL='+DEFAULT_URL+' caffeinate -dimsu npm run dev')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--serve',action='store_true');p.add_argument('--check',action='store_true');p.add_argument('--observe-only',action='store_true',help='Keep original think and token options');p.add_argument('--port',type=int,default=11435);p.add_argument('--upstream-port',type=int,default=11434);p.add_argument('--min-predict',type=int,default=4096);a=p.parse_args()
    try:
        if a.serve:
            if a.port==a.upstream_port:raise ValueError('Relay and upstream ports must differ')
            with Relay(a.port,a.upstream_port,not a.observe_only,a.min_predict) as server:
                print(f'Open http://127.0.0.1:{a.port}/ · '+('observe only' if a.observe_only else 'Qwen thinking enabled'),flush=True);server.serve_forever()
        else:install(a.check)
    except KeyboardInterrupt:pass
    except (OSError,ValueError) as exc:raise SystemExit(str(exc))
