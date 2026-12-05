// Grafana k6: steady-state REST workload for TwinLabs. HTTP-only; use sse_users.mjs for persistent SSE clients.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
const base = (__ENV.BASE || 'http://127.0.0.1:3001').replace(/\/$/, '');
const users = Number(__ENV.USERS || 100);
const ramp = __ENV.RAMP || '20s';
const steady = __ENV.STEADY || '60s';
const tail = __ENV.TAIL || '10s';
const out = __ENV.SUMMARY || `results/k6-${users}.json`;
export const options = {
 scenarios:{rest_sessions:{executor:'ramping-vus',startVUs:0,stages:[{duration:ramp,target:users},{duration:steady,target:users},{duration:tail,target:0}],gracefulRampDown:'10s'}},
 thresholds:{'http_req_failed':['rate<0.01'],'http_req_duration{route:live_status}':['p(95)<1000'],'http_req_duration{route:bootstrap}':['p(95)<5000']},
 summaryTrendStats:['avg','med','p(95)','p(99)','max'],
};
let didBootstrap=false;
export default function () {
 if (!didBootstrap) {
  const res=http.get(`${base}/api/bootstrap`,{timeout:'45s',responseType:'none',tags:{route:'bootstrap'}});
  check(res,{'bootstrap 200':r=>r.status===200});
  didBootstrap=true;
 }
 const r=http.get(`${base}/api/live-status`,{timeout:'12s',responseType:'none',tags:{route:'live_status'}});
 check(r,{'live-status 200':r=>r.status===200});
 sleep(5);
}
export function handleSummary(data){return { [out]: JSON.stringify(data,null,2), stdout:`k6 REST run finished; saved ${out}. HTTP-only: no SSE, no browser rendering.\n` };}
