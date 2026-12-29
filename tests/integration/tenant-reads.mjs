// Functional isolation gate: two preprovisioned *synthetic* signed-in users and their own datasets.
// No external URLs; no cookie files are written or printed. Do not supply real sessions or project IDs.
import assert from 'node:assert/strict';
const base=new URL(process.env.ORCHESTRA_QA_EDGE||'http://127.0.0.1:8787');
assert(['http:','https:'].includes(base.protocol)&&['localhost','127.0.0.1','[::1]'].includes(base.hostname)&&!base.username&&!base.password&&base.pathname==='/'&&!base.search&&!base.hash,'Loopback QA only.');
assert.equal(process.env.ORCHESTRA_QA_SYNTHETIC,'yes','Use only throwaway test identities, never production.');
const config=role=>{
 const read=(name)=>{const s=process.env['ORCHESTRA_QA_'+role+'_'+name];assert(typeof s==='string'&&s.length>0,'Missing synthetic '+role+' '+name);return s;};
 const id=read('WORKSPACE_ID'); assert(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id));return {id,cookie:read('COOKIE')};
};
const a=config('A'), b=config('B');assert.notEqual(a.id,b.id);assert(a.cookie!==b.cookie);
for(const [who,own,other] of [['A',a,b],['B',b,a]]){
 const get=async uri=>{const r=await fetch(base.origin+'/api/v1'+uri,{headers:{Cookie:own.cookie,Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(8000)});
 assert(/json/i.test(r.headers.get('content-type')??''),'JSON expected');assert(/no-store/i.test(r.headers.get('cache-control')??''),'Private response must not be cached');return {status:r.status,body:await r.json()};};
 const memberships=await get('/workspaces');assert.equal(memberships.status,200);assert(Array.isArray(memberships.body.data));
 assert(memberships.body.data.some(x=>(x.id??x.workspaceId)===own.id),'Fixture lacks its own workspace');
 assert(!memberships.body.data.some(x=>(x.id??x.workspaceId)===other.id),'Other fixture unexpectedly a member; abort test');
 const ownRows=await get('/workspaces/'+own.id+'/projects');assert.equal(ownRows.status,200);assert(Array.isArray(ownRows.body.data)&&ownRows.body.data.length>0,'Synthetic fixture requires a seeded project');
 const foreign=await get('/workspaces/'+other.id+'/projects');assert([403,404].includes(foreign.status),'Role-based boundary is not enforced');
 assert(foreign.body.error&&!('data' in foreign.body),'Unauthorized collection must not return data');
 console.log('PASS: synthetic '+who+' can read own project directory, not the other workspace.');
}