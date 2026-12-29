// Run ONLY against this project's disposable, loopback staging services.
import assert from 'node:assert/strict';
import{randomUUID}from'node:crypto';
const loopback=(value, fallback)=>{
  const u=new URL(value||fallback);
  assert(['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash,'Set a clean local test origin.');
  return u.origin;
};
const edge=loopback(process.env.ORCHESTRA_QA_EDGE,'http://127.0.0.1:8787'),api=loopback(process.env.ORCHESTRA_QA_API,'http://127.0.0.1:3000');
const scenarios=[['Anonymous session via gateway',edge,'/api/v1/session',[401]],['Bare API prefix stays JSON',edge,'/api/v1',[401,403,404,405]],['Unknown API route stays JSON',edge,'/api/v1/not-a-route-'+randomUUID(),[401,403,404]],['Direct origin blocks unsigned session access',api,'/api/v1/session',[401,403]]];
let failed=0;
for(const [label,origin,route,expected] of scenarios) {
  try {
    const r=await fetch(origin+route,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
    assert(expected.includes(r.status),'HTTP '+r.status+'; services must be configured. Unavailable does not count as pass.');
    assert(/application\/(?:problem\+)?json/i.test(r.headers.get('content-type')||''),'API returned non-JSON');
    const b=await r.json(); assert(typeof b.error?.code==='string'&&typeof b.error?.message==='string'&&typeof b.error?.requestId==='string','Wrong structured error shape');
    assert(!b.stack&&!b.error?.stack,'Unexpected error trace');
    assert(/no-store/i.test(r.headers.get('cache-control')||''),'Errors must not be cached');
    console.log('PASS',label);
  } catch(e) {failed++;console.error('FAIL',label, e.message);}
}
process.exitCode=failed?1:0;