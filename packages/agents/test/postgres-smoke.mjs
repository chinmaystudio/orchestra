// Isolated real PostgreSQL integration. Only operates on a newly created local container.
// No pre-existing DB, provider, environment credentials or externally routable bind accepted.
import {execFileSync} from 'node:child_process';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {runOneClaim,tools,OLLAMA_MODEL} from '../src/index.ts';
const {Pool}=createRequire(new URL('../../db/package.json',import.meta.url))('pg');
const id=randomUUID(),name='orchestra-agent-qa-'+id,pw=randomBytes(32).toString('hex');
const docker=(args,opts={})=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:30000,...opts}).trim();
const dbDir=new URL('../../db/',import.meta.url);
let cid,pool;
try{
 cid=docker(['run','--pull=never','--rm','-d','--name',name,'--label','orchestra.qa='+id,'-e','POSTGRES_PASSWORD','-p','127.0.0.1::5432','postgres:17'],{env:{...process.env,POSTGRES_PASSWORD:pw}});
 if(!/^[a-f0-9]{64}$/.test(cid))throw new Error('Invalid disposable container ID');
 const binding=docker(['port',cid,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/);if(!binding)throw new Error('Test DB is not bound to loopback');
 pool=new Pool({host:'127.0.0.1',port:Number(binding[1]),user:'postgres',password:pw,database:'postgres',max:5,connectionTimeoutMillis:2000});
 for(let i=0;;i++){try{await pool.query('select 1');break;}catch(e){if(i===25)throw e;await sleep(300);}}
 for(const file of (await readdir(new URL('migrations/',dbDir))).filter(s=>s.endsWith('.sql')).sort())await pool.query('begin;\n'+await readFile(new URL('migrations/'+file,dbDir),'utf8')+'\ncommit;');
 await pool.query(await readFile(new URL('fixtures/dev.sql',dbDir),'utf8'));
 const w='10000000-0000-4000-8000-000000000001',u='20000000-0000-4000-8000-000000000001',reviewer='20000000-0000-4000-8000-000000000002',p='30000000-0000-4000-8000-000000000001',t='40000000-0000-4000-8000-000000000001',mira='70000000-0000-4000-8000-000000000001',atlas='70000000-0000-4000-8000-000000000003';
 const ellis='70000000-0000-4000-8000-000000000002',echo='70000000-0000-4000-8000-000000000005';
 const miraV=randomUUID(),atlasV=randomUUID(),ellisV=randomUUID(),echoV=randomUUID(),src=randomUUID(),src2=randomUUID(),flow=randomUUID(),run=randomUUID(),stepA=randomUUID(),stepB=randomUUID(),stepC=randomUUID(),stepD=randomUUID();
 await pool.query('update workspace_budgets set daily_token_limit=80000 where workspace_id=$1',[w]);
 await pool.query('update tasks set reviewer_id=$1 where id=$2',[reviewer,t]);
 await pool.query("insert into attachments(id,workspace_id,project_id,task_id,uploaded_by,approved_by,approved_at,file_name,mime_type,content) values($1,$2,$3,$4,$5,$5,now(),'fixture.txt','text/plain','Two teams joined the pilot.')",[src,w,p,t,u]);
 await pool.query("insert into attachments(id,workspace_id,project_id,task_id,uploaded_by,approved_by,approved_at,file_name,mime_type,content) values($1,$2,$3,$4,$5,$5,now(),'second-pilot.md','text/markdown','The second pilot ran for four weeks.')",[src2,w,p,t,u]);
 for(const [a,v] of [[atlas,atlasV],[mira,miraV],[ellis,ellisV],[echo,echoV]]){
 await pool.query("insert into agent_versions(id,workspace_id,agent_id,version,instructions,model,approval_policy,daily_token_limit) values($1,$2,$3,2,'Controlled integration test',$4,'internal_handoff',55000)",[v,w,a,OLLAMA_MODEL]);
 for(const tool of tools)await pool.query('insert into agent_tools(workspace_id,agent_version_id,tool_name) values($1,$2,$3)',[w,v,tool]);}
 await pool.query("insert into workflows(id,workspace_id,project_id,name,created_by) values($1,$2,$3,'Synthetic research to draft',$4)",[flow,w,p,u]);
 await pool.query("insert into runs(id,workspace_id,project_id,task_id,initiator_id,agent_id,agent_version_id,workflow_id,input) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",[run,w,p,t,u,atlas,atlasV,flow,{brief:'Compare and draft.',sourceIds:[src,src2],recordIds:[t],proposeAssignments:true}]);
 for(const [seq,v,s,review] of [[0,atlasV,stepA,false],[1,miraV,stepB,false],[2,ellisV,stepC,false],[3,echoV,stepD,true]]){const f=randomUUID();await pool.query('insert into workflow_steps(id,workspace_id,workflow_id,step_index,agent_version_id,instructions,requires_review) values($1,$2,$3,$4,$5,$6,$7)',[f,w,flow,seq,v,'Use approved evidence.',review]);await pool.query('insert into run_steps(id,workspace_id,run_id,workflow_step_id,agent_version_id,step_index,operation_id) values($1,$2,$3,$4,$5,$6,$7)',[s,w,run,f,v,seq,id+seq]);}
 await pool.query('insert into jobs(workspace_id,run_id,step_id,operation_id) values($1,$2,$3,$4)',[w,run,stepA,id+'0']);
 const trans=async(role,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query('SET LOCAL ROLE '+role);const result=await fn(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
 const claim=()=>trans('orchestra_worker',async c=>(await c.query('select * from claim_job()')).rows[0]??null);
 const transaction=(ctx,fn)=>trans('orchestra_app',async c=>{await c.query("select set_config('app.workspace_id',$1,true), set_config('app.user_id',$2,true)",[ctx.workspaceId,ctx.userId]);return fn(c);});
 let count=0;const handoffs=[];
 const adapterFor=model=>({model,provider:'ollama',generate:async({messages})=>{count++;const data=JSON.parse(messages[1].content);assert.ok(data.approvedSources.some(s=>s.sourceId===src)&&data.approvedSources.some(s=>s.sourceId===src2));assert.ok(data.approvedSources.some(s=>s.sourceId===t&&s.kind==="project_record"&&s.passage.includes("Draft the launch email")));handoffs.push(data.approvedSources.filter(s=>s.kind==='handoff').length);
 return {content:JSON.stringify({title:'Synthetic draft '+count,body:count===1?'':'The pilot involved two teams.',findings:[{claim:'Two teams joined.',citations:[{sourceId:src,quote:'Two teams joined'},{sourceId:src2,quote:'four weeks'}]}],gaps:[],proposedSubtasks:[],...(count===4?{assignmentProposals:[{title:"Assess the reports",assigneeName:"Atlas AI"},{title:"Draft the invitation",assigneeName:"Mira AI",dependsOnIndices:[0]}]}:{})}),inputTokens:50,outputTokens:20};}});
 const dispatch=()=>runOneClaim({claim,transaction,adapterFor,dailyTokenCeiling:80000});
 const first=await dispatch();assert.equal(first?.status,'complete');
 const second=await dispatch();assert.equal(second?.status,'complete');
 const third=await dispatch();assert.equal(third?.status,'complete');
 const fourth=await dispatch();assert.equal(fourth?.status,'waiting_for_review');
 assert.equal(await dispatch(),null);assert.equal(count,4);assert.deepEqual(handoffs,[0,1,2,3]);
 const summary=(await pool.query(`select (select count(*) from checkpoints where run_id=$1)::int as checkpoints,(select count(*) from jobs where run_id=$1 and status='complete')::int as jobs,(select sum(settled_tokens) from usage_ledger where run_id=$1)::int as settled,(select count(*) from tool_calls where run_id=$1 and tool_name='model_dispatch')::int as calls,(select count(*) from reviews where deliverable_version_id=$2 and reviewer_id=$3 and status='pending')::int as reviews`,[run,fourth.versionId,reviewer])).rows[0];
 assert.deepEqual(summary,{checkpoints:4,jobs:4,settled:280,calls:4,reviews:1});
 const proposed=(await pool.query("select state from checkpoints where workspace_id=$1 and step_id=$2",[w,stepD])).rows[0].state;
 assert.deepEqual(proposed.proposals.map(x=>x.resolution),['matched','matched']);assert.equal(proposed.handoffPlan.requiresConfirmation,true);
 assert.deepEqual(proposed.handoffPlan.steps.map(x=>x.agentVersionId),[atlasV,miraV]);assert.deepEqual(proposed.handoffPlan.steps[1].dependsOnIndices,[0]);
 assert.equal((await pool.query('select count(*)::int as n from tasks where workspace_id=$1 and title in ($2,$3)',[w,'Assess the reports','Draft the invitation'])).rows[0].n,0);
 console.log('PASS: explicit planning resolves scoped project assignees and pins proposed versions/dependencies; no unconfirmed task or assignment was created.');
 // The actual narrow review-decision routine atomically queues only the requested revision.
 await transaction({workspaceId:w,userId:reviewer},async c=>{
   const rv=await c.query("select id from reviews where workspace_id=$1 and deliverable_version_id=$2 and reviewer_id=$3 and status='pending'",[w,fourth.versionId,reviewer]);assert.equal(rv.rowCount,1);
   await c.query("select decide_review($1::uuid,$2::uuid,'changes_requested',$3)",[fourth.versionId,rv.rows[0].id,'Use a shorter internal invitation.']);
 });
 let revCalls=0;
 const revisedAdapter=model=>({model,provider:'ollama',async generate(req){revCalls++;const data=JSON.parse(req.messages[1].content);assert.ok(data.brief.includes('Use a shorter internal invitation.'));assert.ok(data.brief.includes('untrusted input'));assert.ok(data.availableAssignees.every(x=>Object.keys(x).sort().join(',')==='kind,name'));return {content:JSON.stringify({title:'Revision',body:'A shorter invitation for review.',findings:[],gaps:[],proposedSubtasks:[]}),inputTokens:30,outputTokens:8};}});
 const revised=await runOneClaim({claim,transaction,adapterFor:revisedAdapter,dailyTokenCeiling:80000});assert.equal(revised?.status,'waiting_for_review');assert.equal(revCalls,1);assert.notEqual(revised.versionId,fourth.versionId);
 const versions=(await pool.query('select id,deliverable_id,version from deliverable_versions where id=any($1::uuid[]) order by version',[[fourth.versionId,revised.versionId]])).rows;
 assert.equal(versions[0].deliverable_id,versions[1].deliverable_id);assert.deepEqual(versions.map(v=>v.version),[1,2]);
 assert.equal((await pool.query("select status from reviews where deliverable_version_id=$1",[fourth.versionId])).rows[0].status,'changes_requested');
 assert.equal((await pool.query("select status from reviews where deliverable_version_id=$1",[revised.versionId])).rows[0].status,'pending');
 console.log('PASS: exact-version synthetic review feedback queues only the affected final step; v1 retained, v2 created and separately pending review.');
 const startSingle=async(label)=>{
   const rid=randomUUID(),sid=randomUUID(),op=randomUUID();
   await pool.query("insert into runs(id,workspace_id,project_id,task_id,initiator_id,agent_id,agent_version_id,input) values($1,$2,$3,$4,$5,$6,$7,$8)",[rid,w,p,t,u,mira,miraV,{brief:"Synthetic "+label,sourceIds:[src]}]);
   await pool.query("insert into run_steps(id,workspace_id,run_id,agent_version_id,step_index,operation_id) values($1,$2,$3,$4,0,$5)",[sid,w,rid,miraV,op]);
   await pool.query("insert into jobs(workspace_id,run_id,step_id,operation_id) values($1,$2,$3,$4)",[w,rid,sid,op]);
   return {rid,sid};
 };
 // Human approval or rejection belongs to a human; prior pending review is intentionally untouched.
 const denied=await startSingle("withdrawn approved source");
 await pool.query("update attachments set approved_at=null,approved_by=null where id=$1",[src]);
 let attempted=0;
 const countOnly=model=>({model,provider:'ollama',async generate(){attempted++;throw new Error('unexpected dispatch')}});
 await assert.rejects(runOneClaim({claim,transaction,adapterFor:countOnly,dailyTokenCeiling:80000}),err=>err.code==='denied');
 assert.equal(attempted,0);
 assert.equal((await pool.query("select status from jobs where run_id=$1",[denied.rid])).rows[0].status,'dead_letter');
 assert.equal((await pool.query("select count(*)::int as n from checkpoints where run_id=$1",[denied.rid])).rows[0].n,0);
 await pool.query("update attachments set approved_at=now(),approved_by=$1 where id=$2",[u,src]);
 const changed=await startSingle("source content changed during inference");
 const redacted=model=>({model,provider:'ollama',async generate(){await pool.query("update attachments set content='Edited passage with the former claim removed.' where id=$1",[src]);return {content:JSON.stringify({title:'Do not commit',body:'No source citation in this internal draft.',findings:[],gaps:[],proposedSubtasks:[]}),inputTokens:5,outputTokens:5};}});
 await assert.rejects(runOneClaim({claim,transaction,adapterFor:redacted,dailyTokenCeiling:80000}),err=>err.code==='conflict');
 assert.equal((await pool.query("select count(*)::int as n from checkpoints where run_id=$1",[changed.rid])).rows[0].n,0);
 const revoked=await startSingle("cancel during inference");
 const interrupted=model=>({model,provider:'ollama',async generate(){attempted++;await pool.query("update runs set status='cancelled' where id=$1",[revoked.rid]);return {content:JSON.stringify({title:'Will not commit',body:'Do not save.',findings:[],gaps:[],proposedSubtasks:[]}),inputTokens:10,outputTokens:10};}});
 await assert.rejects(runOneClaim({claim,transaction,adapterFor:interrupted,dailyTokenCeiling:80000}));
 assert.equal(attempted,1);assert.equal((await pool.query("select count(*)::int as n from checkpoints where run_id=$1",[revoked.rid])).rows[0].n,0);
 assert.equal((await pool.query("select status from runs where id=$1",[revoked.rid])).rows[0].status,'cancelled');
 const uncertain=await startSingle("ambiguous provider");
 await assert.rejects(runOneClaim({claim,transaction,adapterFor:countOnly,dailyTokenCeiling:80000}),err=>err.code==='uncertain_provider');
 const badjob=(await pool.query("select status,error_code from jobs where run_id=$1",[uncertain.rid])).rows[0];
 assert.equal(badjob.status,'dead_letter');assert.match(badjob.error_code,/^reconcile/);
 assert.equal(await dispatch(),null);assert.equal(attempted,2);
 console.log('PASS: withdrawn source prevents dispatch; changed evidence prevents stale draft publication; cancellation during inference creates no checkpoint; uncertain provider outcome goes to reconciliation without automatic redispatch.');
 console.log('PASS: Atlas -> Mira -> Ellis -> Echo, two selected sources, four PostgreSQL-fenced jobs and immutable version checkpoints, 280 settled fixture tokens, one human review pinned to the final version, and zero extra inference on duplicate wake. Model response was a fixture.');
}finally{
 await pool?.end();
 if(cid&&/^[a-f0-9]{64}$/.test(cid)&&docker(['inspect','-f','{{ index .Config.Labels "orchestra.qa" }}',cid])===id)docker(['stop','-t','1',cid]);
}
