// Isolated HTTP vertical slice. No provider, host, credentials, or image can be supplied by a caller.
// Run: node --import tsx tests/integration/local-roundtrip.mjs
import {spawnSync} from 'node:child_process';
import {randomBytes, randomUUID, generateKeyPairSync} from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import {readFile, readdir, mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {browserRoundtrip,makeLocalAssets} from './browser-roundtrip.mjs';
import {createWorker} from '../../apps/edge/src/index.ts';
import {createConfiguredApp} from '../../apps/api/src/app.ts';
import {createGatewayTransportHandler} from '../../apps/api/src/transport.ts';
import {Fault} from '../../apps/api/src/common.ts';

const root=fileURLToPath(new URL('../../',import.meta.url)), label='orchestra.qa.roundtrip='+randomUUID(), containers=[];
const report={scope:'Disposable local HTTP edge + real origin/DB/Redis. Synthetic email/password identity provider; no external AI, real Auth provider, or staging.',startedAt:new Date().toISOString(),passed:[],failed:null,cleanup:[]};
let phase='initialize',serviceClose=[], closeApi;
function docker(args,input,env={}){
  const r=spawnSync('docker',args,{encoding:'utf8',input,timeout:50_000,env:{...process.env,...env},windowsHide:true,maxBuffer:4*1024*1024});
  if(r.error || r.status!==0) {
    // Do NOT print args or input: synthetic credentials and documents may be present.
    const reason=String(r.stderr||r.error?.message||'failed').split('\n').filter(x=>x.trim()).slice(0,2).join(' ').replace(/postgres(?:ql)?:\/\/\S+/gi,'[redacted-uri]').replace(/[a-f0-9]{48,}/gi,'[redacted]');
    throw new Error('Isolated Docker fixture failed ('+args[0]+', exit '+r.status+'): '+reason.slice(0,220));
  }return (r.stdout||'').trim();
}
function start(args,env={}){const id=docker(['run','-d','--rm','--label',label,'--memory','384m','--cpus','1',...args],undefined,env);assert(/^[a-f0-9]{64}$/.test(id));containers.push(id);return id;}
function port(id,p){const x=docker(['port',id,p+'/tcp']);const m=x.match(/^127\.0\.0\.1:(\d+)$/);assert(m,'All ephemeral ports must be loopback-only');return Number(m[1]);}
const nap=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function ready(did,args){for(let i=0;i<30;i++){try{docker(['exec',did,...args]);return;}catch{await nap(450);}}throw new Error('Local disposable service did not become ready.');}
async function httpService(getHandler){
 const s=http.createServer(async(req,res)=>{try{const parts=[];for await(const b of req)parts.push(b);
 const headers=new Headers();for(let i=0;i<req.rawHeaders.length;i+=2)headers.append(req.rawHeaders[i],req.rawHeaders[i+1]);
 const u='http://127.0.0.1:'+s.address().port+req.url;
 const request=new Request(u,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(parts)});
 const out=await getHandler()(request);res.statusCode=out.status;for(const [k,v]of out.headers)if(k!=='set-cookie')res.setHeader(k,v);
 const set=out.headers.getSetCookie();if(set.length)res.setHeader('set-cookie',set);
 res.end(Buffer.from(await out.arrayBuffer()));}catch{res.writeHead(500,{'content-type':'application/json'});res.end('{"error":{"code":"QA_ADAPTER_ERROR"}}');}});
 await new Promise((ok,bad)=>{s.once('error',bad);s.listen(0,'127.0.0.1',ok);});
 serviceClose.push(()=>new Promise(done=>{s.close(done);s.closeAllConnections();}));return 'http://127.0.0.1:'+s.address().port;
}
function kp(){const p=generateKeyPairSync('ed25519');return {priv:p.privateKey.export({format:'jwk'}),pub:p.publicKey.export({format:'jwk'})};}
const accounts = new Map(), fixtureAccounts=new Map();let providerCalls=0;
for(const [name,email] of [['a','owner-a@example.invalid'],['b','owner-b@example.invalid'],['emp','employee-a@example.invalid'],['unknown','uninvited@example.invalid']])fixtureAccounts.set(email,{identity:{issuer:'https://fixture.supabase.invalid/auth/v1',subject:randomUUID(),email,name},password:randomBytes(32).toString('base64url')});
const fixtureProvider={
 async signIn(email,password){providerCalls++;if(email==='outage@example.invalid')throw new Fault(503,'SERVICE_UNAVAILABLE','Service temporarily unavailable.');const account=fixtureAccounts.get(email);if(!account||account.password!==password)throw new Fault(401,'SIGN_IN_FAILED','Sign-in could not be completed. Check your email and password.');return {...account.identity};}
};
function pass(t){report.passed.push(t);console.log('PASS',t);}
function expectStatus(result,expected){
  assert(expected.includes(result.status),phase+' expected '+expected.join('/')+', got '+result.status+' '+(result.body?.error?.code??''));return result.body?.data;
}
try {
 phase='fresh local PostgreSQL and Redis';const pgpass=randomBytes(24).toString('hex'), rpass=randomBytes(24).toString('hex');
 const pg=start(['-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=orchestra_qa','--tmpfs','/var/lib/postgresql/data:rw,size=256m','postgres:17'],{POSTGRES_PASSWORD:pgpass});
 const rd=start(['-p','127.0.0.1::6379','--tmpfs','/data:rw,size=16m','redis:7.4-alpine','redis-server','--save','','--appendonly','no','--requirepass',rpass]);
 await ready(pg,['pg_isready','-U','postgres','-d','orchestra_qa']);await ready(rd,['redis-cli','--no-auth-warning','-a',rpass,'PING']);
 const sql=text=>docker(['exec','-i',pg,'psql','-X','-1','-v','ON_ERROR_STOP=1','-U','postgres','-d','orchestra_qa','-q','-f','-'],text);
 phase='apply migrations and least-privilege login roles';const mdir=path.join(root,'packages/db/migrations');
 const ms=(await readdir(mdir)).filter(n=>n.endsWith('.sql')).sort();assert(ms.length>0);
 for(const m of ms)sql(await readFile(path.join(mdir,m),'utf8'));
 const logins={},pgport=port(pg,5432);for(const role of ['app','auth','worker']){
  const pw=randomBytes(24).toString('hex'),name='qa_'+role;
  sql('CREATE ROLE '+name+' LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD \''+pw+'\'; GRANT orchestra_'+role+' TO '+name+';');
  logins[role]='postgresql://'+name+':'+pw+'@127.0.0.1:'+pgport+'/orchestra_qa';
 }
 sql("INSERT INTO owner_bootstraps(email,workspace_name,expires_at) VALUES ('owner-a@example.invalid','QA A',now()+interval '20 minutes'),('owner-b@example.invalid','QA B',now()+interval '20 minutes');");
 pass(ms.length+' migrations executed against a new PostgreSQL database with separate non-owner API roles.');
 phase='assemble local edge and API';const g=kp(),j=kp();let api,edge;const apiOrigin=await httpService(()=>api),pubOrigin=await httpService(()=>edge);
 const env={NODE_ENV:'test',DEPLOYMENT_ENV:'development',PUBLIC_ORIGIN:pubOrigin,DATABASE_URL:logins.app,AUTH_DATABASE_URL:logins.auth,WORKER_DATABASE_URL:logins.worker,
 REDIS_URL:'redis://:'+rpass+'@127.0.0.1:'+port(rd,6379),GATEWAY_PUBLIC_KEYS_JSON:JSON.stringify({gateway:g.pub}),JOBS_PUBLIC_KEYS_JSON:JSON.stringify({scheduler:j.pub})};
 const apiOne=await createConfiguredApp(env,fixtureProvider),apiTwo=await createConfiguredApp(env,fixtureProvider);let sequence=0; api=createGatewayTransportHandler(req=>(sequence++%2?apiOne:apiTwo)(req),{expectedOrigin:apiOrigin,allowLoopback:true});closeApi=()=>Promise.all([apiOne.close(),apiTwo.close()]);
 const worker=createWorker(),ed={PUBLIC_ORIGIN:pubOrigin,API_ORIGIN:apiOrigin,DEPLOYMENT_ENV:'development',GATEWAY_PRIVATE_JWK:JSON.stringify(g.priv),GATEWAY_KEY_ID:'gateway',JOBS_PRIVATE_JWK:JSON.stringify(j.priv),JOBS_KEY_ID:'scheduler',ASSETS:await makeLocalAssets(root)};
 edge=req=>worker.fetch(req,ed);
 async function call(who,method,route,body,extra={}){const identity=accounts.get(who)||{jar:new Map(),csrf:null};accounts.set(who,identity);const h={'accept':'application/json',...extra};if(identity.jar.size)h.cookie=[...identity.jar].map(([k,v])=>k+'='+v).join('; ');if(method!=='GET'){h.origin=extra.origin??pubOrigin;h['content-type']='application/json';if(identity.csrf)h['x-csrf-token']=identity.csrf;}
 const r=await fetch(pubOrigin+'/api/v1'+route,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(12_000)});const cookies=r.headers.getSetCookie();
 for(const v of cookies){const y=v.split(';')[0],i=y.indexOf('='); if(!v.includes('HttpOnly')||!v.includes('Secure')||!v.includes('SameSite=Lax')||!v.includes('Path=/'))throw new Error('Required cookie attributes omitted');if(i>0){if(y.slice(i+1))identity.jar.set(y.slice(0,i),y.slice(i+1));else identity.jar.delete(y.slice(0,i));}}
 assert(/no-store/i.test(r.headers.get('cache-control')||''),'Uncacheable API response required.');
 const b=(r.headers.get('content-type')??'').includes('json')?await r.json():null;return{status:r.status,body:b,location:r.headers.get('location')};}
 phase='unauthenticated and direct-origin boundaries';expectStatus(await call('anon','GET','/session'),[401]);
 const raw=await fetch(apiOrigin+'/api/v1/session');assert([401,403].includes(raw.status),'Direct origin must deny normal unsigned request');pass('Direct origin and anonymous session correctly denied.');
 phase='reject legacy auth, unknown/wrong credentials, cross-origin login and provider outage';
 const loginRoute='/auth/login', wrong=randomBytes(24).toString('base64url');
 expectStatus(await call('anon','POST','/auth/google/start',{}),[404]);expectStatus(await call('anon','GET','/auth/google/callback'),[404]);expectStatus(await call('anon','POST','/auth/signup',{}),[404]);
 const beforeOrigin=providerCalls;expectStatus(await call('anon','POST',loginRoute,{email:'owner-a@example.invalid',password:wrong},{origin:'https://other.example','cf-connecting-ip':'192.0.2.20'}),[403]);assert.equal(providerCalls,beforeOrigin);
 const wrongA=await call('denied-a','POST',loginRoute,{email:'owner-a@example.invalid',password:wrong},{'cf-connecting-ip':'192.0.2.21'});
 const unknown=await call('denied-unknown','POST',loginRoute,{email:'not-an-account@example.invalid',password:wrong},{'cf-connecting-ip':'192.0.2.22'});
 const uninvited=await call('denied-invite','POST',loginRoute,{email:'uninvited@example.invalid',password:fixtureAccounts.get('uninvited@example.invalid').password},{'cf-connecting-ip':'192.0.2.23'});
 for(const [label,result] of [['denied-a',wrongA],['denied-unknown',unknown],['denied-invite',uninvited]]){expectStatus(result,[401]);assert(!accounts.get(label).jar.has('__Host-orchestra-session'));assert.equal(result.body?.error?.code,'SIGN_IN_FAILED');assert.equal(result.body?.error?.message,wrongA.body?.error?.message);}
 expectStatus(await call('denied-outage','POST',loginRoute,{email:'outage@example.invalid',password:wrong},{'cf-connecting-ip':'192.0.2.24'}),[503]);assert(!accounts.get('denied-outage').jar.has('__Host-orchestra-session'));
 pass('Legacy auth and signup routes blocked; invalid/uninvited credentials indistinguishable; cross-origin and unavailable provider denied without new sessions.');
 async function login(label,email){const result=await call(label,'POST',loginRoute,{email,password:fixtureAccounts.get(email).password});assert.deepEqual(expectStatus(result,[200]),{signedIn:true});assert.equal(result.location,null);assert(accounts.get(label).jar.has('__Host-orchestra-session'));const ss=expectStatus(await call(label,'GET','/session'),[200]);accounts.get(label).csrf=ss.csrfToken;assert.equal(ss.user.email,email);}
 phase='two independent workspace owners';await login('a','owner-a@example.invalid');await login('b','owner-b@example.invalid');
 const a=expectStatus(await call('a','GET','/workspaces'),[200]), b=expectStatus(await call('b','GET','/workspaces'),[200]);assert.equal(a.length,1);assert.equal(b.length,1);assert.notEqual(a[0].id,b[0].id);pass('Two synthetic email/password identities completed real session creation and workspace bootstrap.');
 const wa='/workspaces/'+a[0].id,wb='/workspaces/'+b[0].id;
 phase='normal project creation and tenant separation';
 const p=expectStatus(await call('a','POST',wa+'/projects',{name:'Roundtrip one',description:'Synthetic fixture'}),[201]);assert(p.id);
 const rows=expectStatus(await call('a','GET',wa+'/projects'),[200]);assert(rows.some(x=>x.id===p.id));
 expectStatus(await call('b','GET',wa+'/projects'),[403,404]);expectStatus(await call('a','GET',wb+'/projects'),[403,404]);
 pass('Project persisted; both unrelated accounts correctly denied the other workspace.');
 phase='create department, draft task and durable comment';
 const d=expectStatus(await call('a','POST',wa+'/departments',{name:'Research'}),[201]);
 const t=expectStatus(await call('a','POST',wa+'/projects/'+p.id+'/tasks',{title:'Prepare QA draft',departmentId:d.id,dueDate:'2027-01-05'}),[201]);
 const task=wa+'/tasks/'+t.id;
 const edited=expectStatus(await call('a','PATCH',task,{expectedVersion:t.version,title:'Reviewed QA draft'}),[200]);
 assert(edited.version>t.version);expectStatus(await call('a','PATCH',task,{expectedVersion:t.version,title:'Stale update'}),[409]);
 expectStatus(await call('a','POST',task+'/messages',{content:'Synthetic draft persists.'}),[201]);
 assert(expectStatus(await call('a','GET',task+'/messages'),[200]).some(m=>m.content==='Synthetic draft persists.'));pass('Created department and task, retained comments and denied stale edits.');

 phase='invite and confirm synthetic employee membership';
 const inv=expectStatus(await call('a','POST',wa+'/invitations',{email:'employee-a@example.invalid',role:'employee'}),[201]);
 await login('emp','employee-a@example.invalid');
 assert.deepEqual(expectStatus(await call('emp','GET','/workspaces'),[200]),[]);
 expectStatus(await call('b','POST','/invitations/accept',{invitationToken:inv.invitationToken}),[403,404]);
 const accepted=expectStatus(await call('emp','POST','/invitations/accept',{invitationToken:inv.invitationToken}),[200]);accounts.get('emp').csrf=accepted.csrfToken;
 assert.equal(accepted.workspaceId,a[0].id);const empUser=expectStatus(await call('emp','GET','/session'),[200]).user.id;
 expectStatus(await call('emp','POST','/invitations/accept',{invitationToken:inv.invitationToken}),[401,403,404,409]);
 pass('Fresh invite was email-bound, explicitly accepted and single-use.');
 phase='fresh passkey registration options and protected role change';
 const options=expectStatus(await call('a','POST','/passkeys/register/options',{}),[200]);
 assert(options.challenge&&options.user?.id&&options.rp?.id,'WebAuthn registration options absent.');
 expectStatus(await call('a','PATCH',wa+'/memberships/'+empUser+'/role',{role:'manager'}),[403,404]);
 pass('Fresh test session received registration options; privileged role change denied without step-up. No physical passkey tested.');
 phase='inactive CSRF guard';const remembered=accounts.get('a').csrf;accounts.get('a').csrf=null;
 expectStatus(await call('a','POST',wa+'/departments',{name:'Should not persist'}),[403]);accounts.get('a').csrf=remembered;
 assert(!expectStatus(await call('a','GET',wa+'/departments'),[200]).some(x=>x.name==='Should not persist'));
 pass('Mutation with missing CSRF token rejected, and no record written.');

 phase='directory transfer and assign work to the enrolled employee';
 const e=expectStatus(await call('a','POST',wa+'/employees',{employeeCode:'QA-001',displayName:'Demo Employee',departmentId:d.id,startDate:'2026-01-01',userId:empUser}),[201]);
 const d2=expectStatus(await call('a','POST',wa+'/departments',{name:'Operations'}),[201]);
 expectStatus(await call('a','POST',wa+'/employees/'+e.id+'/transfers',{departmentId:d2.id,effectiveDate:'2026-12-01'}),[200]);
 const employeeRow=expectStatus(await call('a','GET',wa+'/employees/'+e.id),[200]);assert.equal(employeeRow.departmentId,d2.id);
 expectStatus(await call('a','POST',wa+'/projects/'+p.id+'/members',{userId:empUser}),[200]);
 const assigned=expectStatus(await call('a','POST',task+'/assignments',{employeeId:e.id,expectedVersion:edited.version}),[200]);assert.equal(assigned.assignee.id,e.id);
 const personal=expectStatus(await call('emp','GET',wa+'/my-work'),[200]);assert(personal.some(x=>x.id===t.id));
 pass('Employee transfer, human assignment and own-work list persisted.');
 phase='authorized text source and search';
 const attach=expectStatus(await call('emp','POST',task+'/attachments',{filename:'context.md',content:'Synthetic approved project context.'}),[201]);assert(attach.id);
 const attachments=expectStatus(await call('emp','GET',task+'/attachments'),[200]);assert(attachments.some(x=>x.id===attach.id));
 const matches=expectStatus(await call('emp','GET',wa+'/search?q=Reviewed'),[200]);assert(matches.some(x=>x.id===t.id));
 pass('Project member uploaded small Markdown source and found own assigned task.');


 phase='version-bound internal review with synthetic prepared output';
 const syntheticUuid=v=>{assert(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v));return "'"+v+"'::uuid";};
 const wd=syntheticUuid(a[0].id),tt=syntheticUuid(t.id),di=randomUUID(),v1=randomUUID(),v2=randomUUID();
 sql("INSERT INTO deliverables(workspace_id,id,task_id,title) VALUES("+wd+","+syntheticUuid(di)+","+tt+",'QA saved deliverable');");
 const seedVersion=(id,i)=>sql("INSERT INTO deliverable_versions(workspace_id,id,deliverable_id,version,body) VALUES("+wd+","+syntheticUuid(id)+","+syntheticUuid(di)+","+i+",'Synthetic prepared draft; not generated by a model.');");
 seedVersion(v1,1);const rv1=expectStatus(await call('a','POST',wa+'/deliverable-versions/'+v1+'/reviews',{reviewerId:empUser}),[201]);
 seedVersion(v2,2);expectStatus(await call('emp','POST',wa+'/reviews/'+rv1.id+'/decision',{versionId:v1,decision:'approved',note:'Fixture.'}),[409]);
 const rv2=expectStatus(await call('a','POST',wa+'/deliverable-versions/'+v2+'/reviews',{reviewerId:empUser}),[201]);
 assert(expectStatus(await call('emp','GET',wa+'/reviews'),[200]).some(x=>x.id===rv2.id&&x.versionId===v2&&x.status==='pending'));
 expectStatus(await call('a','POST',wa+'/reviews/'+rv2.id+'/decision',{versionId:v2,decision:'approved',note:'Fixture.'}),[403,404]);
 const acceptedReview=expectStatus(await call('emp','POST',wa+'/reviews/'+rv2.id+'/decision',{versionId:v2,decision:'approved',note:'Fixture validated.'}),[200]);
 assert.equal(acceptedReview.status,'approved');expectStatus(await call('emp','POST',wa+'/reviews/'+rv2.id+'/decision',{versionId:v2,decision:'rejected',note:'Fixture duplicate.'}),[409]);
 assert.equal(expectStatus(await call('emp','GET',task),[200]).status,'done');pass('Synthetic output versions: reviewer inbox, superseded version denial and exactly one final decision verified by real API.');

 phase='logout and reload persistence';
 expectStatus(await call('a','POST','/auth/logout',{}),[200]);expectStatus(await call('a','GET','/session'),[401]);
 await login('a','owner-a@example.invalid');const reloaded=expectStatus(await call('a','GET',task),[200]);assert.equal(reloaded.title,edited.title);
 pass('After logout and a new sign-in, the same saved task and title are present.');
 phase='local production browser create and reload';
 const browserTask=await browserRoundtrip({pubOrigin,root,email:'owner-a@example.invalid',password:fixtureAccounts.get('owner-a@example.invalid').password,projectId:p.id,projectName:p.name});
 assert.equal(expectStatus(await call('a','GET',wa+'/tasks/'+browserTask),[200]).title,'Browser created task');
 assert.equal(expectStatus(await call('a','GET',wa+'/tasks/'+browserTask+'/messages'),[200]).filter(m=>m.content==='A synthetic note via the browser.').length,1,'Expected precisely one persisted browser note.');
 pass('Production browser email/password sign-in created a secure session; the UI created a new DB-backed task and one message; both survived reload.');
 phase='provider subject collision';
 const ownerFixture=fixtureAccounts.get('owner-a@example.invalid'),ownerSubject=ownerFixture.identity.subject;ownerFixture.identity.subject=randomUUID();
 try{expectStatus(await call('replacement','POST',loginRoute,{email:'owner-a@example.invalid',password:ownerFixture.password},{'cf-connecting-ip':'192.0.2.25'}),[401]);assert(!accounts.get('replacement').jar.has('__Host-orchestra-session'));}finally{ownerFixture.identity.subject=ownerSubject;}
 pass('A new provider subject could not inherit the existing member by email alone.');
 phase='shared pre-auth IP and account limits';
 let limited=false;for(let i=0;i<12;i++){const before=providerCalls;const rr=await call('anon','POST',loginRoute,{email:'ip-limit-'+i+'@example.invalid',password:wrong},{'cf-connecting-ip':'198.51.100.50'});if(rr.status===429){limited=true;assert.equal(before,providerCalls,'IP limiter must precede provider call.');break;}expectStatus(rr,[401]);}assert(limited,'Configured shared login IP limit not enforced.');
 limited=false;for(let i=0;i<12;i++){const before=providerCalls;const rr=await call('anon','POST',loginRoute,{email:i%2?'ACCOUNT-LIMIT@EXAMPLE.INVALID':'account-limit@example.invalid',password:wrong},{'cf-connecting-ip':'198.51.100.'+(100+i)});if(rr.status===429){limited=true;assert.equal(before,providerCalls,'Account limiter must precede provider call.');break;}expectStatus(rr,[401]);}assert(limited,'Configured shared normalized account limit not enforced.');
 pass('Two API instances enforce shared Redis pre-auth IP and normalized account limits before authentication provider calls.');

} catch(e){report.failed={phase,reason:String(e.message).replace(/postgres(?:ql)?:\/\/\S+/gi,'[redacted]').slice(0,300)};console.error('FAIL:',report.failed);process.exitCode=1;}
finally{
 for(const stop of serviceClose)try{await stop()}catch{process.exitCode=1;}
 if(closeApi)try{await closeApi();report.cleanup.push('Gracefully closed API database pools and Redis.');}catch{report.cleanup.push('API close failed.');process.exitCode=1;}
 for(const id of containers.reverse())try{
   assert(/^[a-f0-9]{64}$/.test(id));const actual=docker(['inspect','--format','{{index .Config.Labels "orchestra.qa.roundtrip"}}',id]);
   assert.equal(actual,label.split('=')[1],'Never stop a container not created by this exact invocation.');
   docker(['stop','--time','1',id]);report.cleanup.push('Stopped and auto-removed owned throwaway container.');
 }catch{report.cleanup.push('Cleanup could not be verified; inspect explicitly labeled local QA fixture.');process.exitCode=1;}
 report.finishedAt=new Date().toISOString();const out=path.join(root,'tests/.artifacts');await mkdir(out,{recursive:true});await writeFile(path.join(out,'local-roundtrip.json'),JSON.stringify(report,null,2)+'\n');
 console.log('Evidence:',path.relative(root,path.join(out,'local-roundtrip.json')));
}
process.exit(process.exitCode??0);