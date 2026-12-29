// Concurrent correctness tests, run only inside the randomized ephemeral PostgreSQL harness.
import{randomUUID}from'node:crypto';
export async function queueRaces(sql,pgAsync){
 const w='10000000-0000-4000-8000-000000000001',u='20000000-0000-4000-8000-000000000001',p='30000000-0000-4000-8000-000000000001',task='40000000-0000-4000-8000-000000000001',a='70000000-0000-4000-8000-000000000001',v='80000000-0000-4000-8000-000000000001',r=randomUUID(),st=randomUUID(),j=randomUUID();
 const asApp="BEGIN; SET LOCAL ROLE orchestra_app; SELECT set_config('app.workspace_id','"+w+"',true),set_config('app.user_id','"+u+"',true); ";
 const setup="BEGIN; UPDATE workspace_budgets SET daily_token_limit=500 WHERE workspace_id='"+w+"'; INSERT INTO runs(id,workspace_id,project_id,task_id,initiator_id,agent_id,agent_version_id) VALUES('"+[r,w,p,task,u,a,v].join("','")+"'); INSERT INTO run_steps(id,workspace_id,run_id,agent_version_id,step_index,operation_id) VALUES('"+[st,w,r,v].join("','")+"',0,'race-step'); INSERT INTO jobs(id,workspace_id,run_id,step_id,operation_id) VALUES('"+[j,w,r,st].join("','")+"','race-job'); COMMIT;";
 sql(setup);
 const work="BEGIN; SET LOCAL ROLE orchestra_worker; SELECT coalesce((select job_id::text from claim_job()),'none'); COMMIT;";
 const claimed=await Promise.all([pgAsync(work),pgAsync(work)]);
 if(claimed.some(x=>x.code!==0)||claimed.filter(x=>x.out.trim()===j).length!==1||claimed.filter(x=>x.out.trim()==='none').length!==1)throw Error('Concurrent claim did not choose one winner');
 const reserve=()=>pgAsync(asApp+"SELECT reserve_usage('"+[r,st,randomUUID()].join("','")+"',300,500); COMMIT;");
 const attempts=await Promise.all([reserve(),reserve()]);if(attempts.filter(x=>x.code===0).length!==1||attempts.filter(x=>x.err.includes('Workspace budget exhausted')).length!==1)throw Error('Concurrent budget reservation mismatch');
 if(sql("SELECT sum(reserved_tokens) FROM usage_ledger WHERE run_id='"+r+"'").trim()!=='300')throw Error('Budget settlement mismatch');
 sql("UPDATE jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id='"+j+"'");
 if(sql(work).trim()!==j)throw Error('Expired first lease not reclaimed');
 const stale=await pgAsync(asApp+"SELECT assert_job_lease('"+j+"',1); COMMIT;");if(stale.code===0||!stale.err.includes('Lease unavailable'))throw Error('Stale lease accepted');
 sql(asApp+"SELECT assert_job_lease('"+j+"',2); COMMIT;");
 sql("UPDATE agents SET status='paused' WHERE id='"+a+"'");const paused=await pgAsync(asApp+"SELECT assert_job_lease('"+j+"',2); COMMIT;");if(paused.code===0||!paused.err.includes('agent unavailable'))throw Error('Paused agent retained permission');
 console.log('PASS: two independent claimants, two budget reservations, expired lease fenced and paused agent denied');
}