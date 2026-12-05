#!/usr/bin/env python3
"""Build an evidence-only Markdown/CSV report. Missing test files remain explicitly missing."""
import argparse, json, csv, platform, sys
from datetime import datetime, timezone
from pathlib import Path

# Dependencies: Python standard library only.

def get(p):
 try:return json.loads(p.read_text())
 except (OSError,json.JSONDecodeError):return None

def fmt(n,unit=''):
 if n is None:return 'Not measured'
 if isinstance(n,bool):return 'Yes' if n else 'No'
 if isinstance(n,int):return f'{n:,}{unit}'
 if isinstance(n,float):return f'{n:.2f}{unit}'
 return str(n)

def mdrow(row):return '| '+' | '.join(str(c).replace('|','/') for c in row)+' |'
def extract_k6(obj, route):
 if not obj:return None
 metrics=obj.get('metrics',{})
 # k6 may provide the route-specific tagged series only if it is included in thresholds.
 m=metrics.get('http_req_duration{route:'+route+'}',{})
 values=m.get('values',{})
 return values.get('p(95)',values.get('p95'))

def stats_resource(p):
 if not p.exists():return {}
 d={}
 try:
  with p.open(newline='') as f:
   for r in csv.DictReader(f):
    k=r.get('category','unknown');vals=d.setdefault(k,{'cpu':[],'mem':[]})
    vals['cpu'].append(float(r['cpu_percent']));vals['mem'].append(float(r['rss_mb']))
 except (KeyError,ValueError,IOError):return {}
 return {k:{'cpu_max':max(v['cpu']), 'rss_peak_mb':max(v['mem'])} for k,v in d.items() if v['cpu']}

def make_svg_chart(root, detail):
    stages = [(int(st), sse.get('sse',{}).get('source_to_sse_ms',{}).get('p95') if sse else None,
               lat.get('p95_ms') if lat else None)
              for st,sse,_k6,_browser,lat,_res in detail if st.isdigit()]
    valid = [x for _,p,q in stages for x in (p,q) if isinstance(x,(int,float))]
    if not valid:return False
    W,H=960,460; left,right,top,bottom=90,40,50,85
    ymax=max(5500, max(valid)*1.15);ymax=((int(ymax)+999)//1000)*1000
    xmax=1000;xmin=0
    X=lambda v:left+(W-left-right)*(v-xmin)/(xmax-xmin)
    Y=lambda v:top+(H-top-bottom)*(1-v/ymax)
    rows=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="TwinLabs scaling latency by number of simultaneous protocol users">',
      '<rect width="100%" height="100%" fill="white"/>',
      '<text x="90" y="29" font-family="Arial" font-size="19" font-weight="bold" fill="#0f172a">TwinLabs — 95th-percentile update latency vs simultaneous users</text>']
    for v in range(0,ymax+1,1000):
        y=Y(v);rows.append(f'<line x1="{left}" y1="{y:.1f}" x2="{W-right}" y2="{y:.1f}" stroke="#e2e8f0"/>')
        rows.append(f'<text x="{left-12}" y="{y+5:.1f}" text-anchor="end" font-family="Arial" font-size="12" fill="#475569">{v}</text>')
    for x in [0,100,250,500,750,1000]:
        rows.append(f'<text x="{X(x):.1f}" y="{H-bottom+24}" text-anchor="middle" font-family="Arial" font-size="12" fill="#475569">{x}</text>')
    rows.append(f'<line x1="{left}" y1="{Y(5000):.1f}" x2="{W-right}" y2="{Y(5000):.1f}" stroke="#a83232" stroke-width="2" stroke-dasharray="8,5"/>')
    for idx,colour,label in [(1,'#1764aa','Source → SSE protocol delivery p95'),(2,'#d08e22','Source → real browser acknowledgement p95')]:
        points=[(X(row[0]),Y(row[idx])) for row in stages if isinstance(row[idx],(int,float))]
        if len(points)>1: rows.append('<polyline points="'+' '.join(f'{x:.1f},{y:.1f}' for x,y in points)+f'" fill="none" stroke="{colour}" stroke-width="3"/>')
        for x,y in points:rows.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="5" fill="{colour}"/>')
    rows.extend([
      '<text x="480" y="445" text-anchor="middle" font-family="Arial" font-size="13">Simultaneous SSE protocol users (+1 real browser)</text>',
      '<text x="24" y="200" transform="rotate(-90 24 200)" text-anchor="middle" font-family="Arial" font-size="13">p95 latency (ms)</text>',
      '<rect x="120" y="55" width="15" height="4" fill="#1764aa"/><text x="142" y="63" font-family="Arial" font-size="12">Source→SSE</text>',
      '<rect x="280" y="55" width="15" height="4" fill="#d08e22"/><text x="302" y="63" font-family="Arial" font-size="12">Source→browser-ack upper bound</text>',
      '<line x1="590" y1="57" x2="618" y2="57" stroke="#a83232" stroke-width="2" stroke-dasharray="7,5"/><text x="628" y="63" font-family="Arial" font-size="12">5-second criterion</text>',
      '</svg>'])
    (root/'scalability_p95.svg').write_text('\n'.join(rows)+'\n')
    return True

def build(root):
 stages=['baseline','100','250','500','750','1000']
 rows=[];detail=[];empty=True
 for stage in stages:
  folder=root/stage
  sse=get(folder/'sse.json'); k6=get(folder/'k6.json');browser=get(folder/'browser.json');lat=get(folder/'latency.json')
  if any([sse,k6,browser,lat]):empty=False
  active=sse.get('concurrency',{}).get('active_streams',{}) if sse else {}
  boot=sse.get('bootstrap',{}) if sse else {}
  stream=sse.get('sse',{}) if sse else {}
  status=sse.get('status',{}) if sse else {}
  render=browser.get('frame_intervals',{}) if browser else {}
  l_p95=lat.get('p95_ms') if lat else None
  server_pass=lat is not None and lat.get('complete') is True and lat.get('assessment')=='within_5s_for_this_run'
  assessment='Pass for observed run' if server_pass else (lat.get('assessment','Incomplete') if lat else 'Not measured')
  rows.append([stage, active.get('p95'), boot.get('success_fraction'), boot.get('latency_ms',{}).get('p95'), status.get('failure_rate'),stream.get('source_to_sse_ms',{}).get('p95'),stream.get('gaps'),stream.get('disconnects'),l_p95,assessment,render.get('p95_ms')])
  res=stats_resource(folder/'resources.csv')
  detail.append((stage,sse,k6,browser,lat,res))
 lines=[
 '# TwinLabs — Concurrent-user, One-Second Sensor Refresh and Synchronisation Results',
 '',f'Generated: {datetime.now(timezone.utc).isoformat(timespec="seconds")}; evidence folder: `{root}`.',
 '', '**Evidence integrity:** Only locally collected files are considered measurements. Missing data are explicitly identified and are not interpreted as passes.',
 '', '## 1. Scalability results',
 '',mdrow(['Scenario','Active SSE p95','Bootstrap success fraction','Bootstrap p95 ms','Status failure rate','Source→SSE p95 ms','SSE sequence gaps','SSE disconnects','Source→browser-ack p95 ms','5-second assessment','Browser rAF p95 ms']),
 mdrow(['---']*11)
 ]
 for r in rows:lines.append(mdrow([r[0]]+[fmt(x,('%' if idx in (2,4) else '')) if idx not in (2,4) else (f'{x*100:.2f}%' if x is not None else 'Not measured') for idx,x in enumerate(r[1:],1)]))
 lines +=['','*The server-side benchmark is source release → React update → two animation frames → server receipt of acknowledgement, an upper bound, not direct GPU completion. Source→SSE is a separate protocol measurement, and does not imply browser paint.*','','## 2. Per-scenario validity and resources','']
 for stage,sse,k6,browser,lat,res in detail:
  lines.append(f'### {stage} concurrent-user profile')
  if sse:
   m=sse.get('meta',{});c=sse.get('concurrency',{});sv=sse.get('sse',{});b=sse.get('bootstrap',{});st=sse.get('status',{})
   lines.append(f'- Protocol simulated users: {m.get("users")}; storage: {m.get("storage")}; duration: {m.get("measured_seconds")} s; interrupted: {m.get("interrupted")}.')
   lines.append(f'- Active-stream full-capacity fraction: {fmt(c.get("full_capacity_sample_fraction",0)*100 if c.get("full_capacity_sample_fraction") is not None else None,"%")} (should be 100% during steady state).')
   lines.append(f'- SSE valid events: {fmt(sv.get("events"))}; minimum per-client: {fmt(min([c.get("events",0) for c in sse.get("per_client",[])] or [0]))}; missing clock: {fmt(sv.get("missing_or_invalid_source_clocks"))}; negative clocks: {fmt(sv.get("negative_clock_samples"))}; gaps: {fmt(sv.get("gaps"))}; disconnects: {fmt(sv.get("disconnects"))}.')
   lines.append(f'- Bootstrap successful: {fmt(b.get("success"))}/{fmt(b.get("total"))}; status failed: {fmt(st.get("failed"))}/{fmt(st.get("count"))}.')
   valid=not m.get('interrupted') and b.get('success')==m.get('users') and c.get('full_capacity_sample_fraction')==1 and sv.get('gaps',0)==0 and sv.get('bad_events',0)==0 and sv.get('disconnects',0)==0 and sv.get('negative_clock_samples',0)==0 and sv.get('missing_or_invalid_source_clocks',0)==0 and st.get('failed',1)==0 and min([c.get('events',0) for c in sse.get('per_client',[])] or [0])>=m.get('measured_seconds',90)*0.9
   lines.append(f'- Strict protocol validity (all clients connected for sampled steady period; no gap/disconnect): {"PASS" if valid else "FAIL / investigate"}.')
  else:lines.append('- SSE + full session test: **not measured**.')
  if k6:lines.append(f'- Separate k6 REST trial p95: bootstrap {fmt(extract_k6(k6,"bootstrap")," ms")}; status {fmt(extract_k6(k6,"live_status")," ms")}. Thresholds are recommended engineering heuristics, not the academic 5-second acceptance metric.')
  else:lines.append('- Separate k6 REST trial: not measured.')
  if browser:
   x=browser.get('frame_intervals',{})
   lines.append(f'- Actual Chrome viewer: WebGL 2 trials {[t.get("webgl2") for t in browser.get("reloads",[])]}, viewer-ready p95 {fmt(browser.get("viewer_ready_p95_ms")," ms")}; main-thread rAF p95 {fmt(x.get("p95_ms")," ms")}; >50 ms frames {fmt(x.get("over_50ms"))}; page errors {len(browser.get("page_errors",[]))}.')
  else:lines.append('- Real-browser viewer and reload test: **not measured**.')
  if lat:
   lines.append(f'- Browser-ack measurement: {lat.get("assessment")}; total {fmt(lat.get("total_batches"))}, complete {fmt(lat.get("completed_batches"))}, pending {fmt(lat.get("pending_batches"))}, uninstrumented {fmt(lat.get("uninstrumented_batches"))}, invalid clocks {fmt(lat.get("invalid_clock_batches"))}, evicted {fmt(lat.get("evicted_batches"))}, maximum {fmt(lat.get("max_ms")," ms")}, within five seconds {fmt(lat.get("within_5s"))}.')
  else:lines.append('- Browser-ack latency from server: **not measured**.')
  if res:
   lines.append('- Peak process snapshots: '+', '.join(f'{k}: CPU {fmt(v["cpu_max"],"%")} / RSS {fmt(v["rss_peak_mb"]," MB")}' for k,v in sorted(res.items()))+'.')
  else:lines.append('- Process CPU/RSS log: not measured.')
  lines.append('')
 lines +=[
 '## 3. Acceptance criteria and interpretation','',
 '| Requirement | Acceptance interpretation |', '| --- | --- |',
 '| Source-to-digital-twin ≤5 s | Requires ≥30 valid acknowledged 18-point batches, zero missing/invalid/evicted/uninstrumented, and no sample over 5,000 ms in the selected run. The existing benchmark calls this `within_5s_for_this_run`. Report storage and machine. |',
 '| 1-second sensor refresh | Verify simulator configured to 1-second wall-clock interval; inspect measured SSE cadence, gaps, observed values, and browser render acknowledgements. One-second publishing is **not** automatically one-second end-to-end latency. |',
 '| 100–1,000 users | Confirm actual active SSE connections, bootstrap success, availability, p95/p99 response times, gaps, disconnects, CPU and RSS, under distinct scenarios. k6 standalone measurements do not include SSE or rendering. |',
 '| Pilot BIM visualisation | Requires successful WebGL 2 model load, usable floor/sensor controls, frame responsiveness and degradation comparison against the same-machine baseline. rAF is a proxy, not proof of GPU rendering completion. |',
 '| Anomaly detection ≥85% | **Not assessed by load tests.** Independently frozen labelled cases and accuracy/precision/recall/F1/coverage are necessary. Previous Qwen results cannot be replaced with networking statistics. |',
 '',
 '## 4. Limitations and threats to validity','',
 '- Synthetic virtual sessions represent protocol behaviour, not 1,000 concurrently rendered BIM models. GPU cost remains client-specific.',
 '- Running API, simulator, browser and load generator on one Mac measures combined-machine contention and may underestimate production server performance; identify this configuration explicitly.',
 '- Memory storage is an initial PoC baseline only; PostgreSQL must be tested independently if intended for final deployment.',
 '- `Clock_domain=same_host` is only valid when the simulator, API and load generator are on the same computer with one wall-clock base.',
 '- Duplicate/empty/unacknowledged traces are not silently dropped; missing evidence does not count as a pass.',
 '- Multi-asset expansion is only assessed indirectly by connection count here; a complete multi-asset study requires increasing the sensor, asset and stored-history volumes as distinct dimensions.',
 '',
 '## 5. Conclusion','',
 '**No measured results were manufactured.** '+('Observed data are available in the per-stage files; the detailed tables above should be interpreted alongside raw logs.' if not empty else 'All scenarios are pending local execution. Run the benchmark kit on the target Mac, then rebuild this report.'),
 ]
 if make_svg_chart(root,detail): lines.extend(['','**Generated result figure:** `scalability_p95.svg` (only measured series are drawn).'])
 (root/'FINAL_REPORT.md').write_text('\n'.join(lines)+'\n')
 with (root/'summary.csv').open('w',newline='') as f:
  w=csv.writer(f);w.writerow(['scenario','active_sse_p95','bootstrap_success_fraction','bootstrap_p95_ms','status_failure_rate','sse_p95_ms','sse_gaps','sse_disconnects','browser_ack_p95_ms','latency_assessment','browser_raf_p95_ms']);w.writerows(rows)
 print('Wrote',root/'FINAL_REPORT.md','and',root/'summary.csv')

if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('--results',type=Path,default=Path('results'));args=ap.parse_args();args.results.mkdir(parents=True,exist_ok=True);build(args.results)
