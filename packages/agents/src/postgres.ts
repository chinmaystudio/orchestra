import {randomUUID} from "node:crypto";
import {resolveAssignments,proposedHandoffs} from "./proposals.js";
import type {Candidate} from "./schema.js";
import {z} from "zod";
import {AgentError,accessSchema,leaseSchema,tools,uuid,WORKERS_MODEL,OLLAMA_MODEL,isOpenRouterModel,safeError} from "./schema.js";
import type {Access,Lease,ExecutionPorts,StepInput,Source,StepResult,Tool,ModelAdapter,AgentConfig} from "./schema.js";
import {assertPermission,executeStep,sourceWitness} from "./execute.js";

export interface AgentSql {query(sql:string,params?:unknown[]):Promise<{rows:Record<string,unknown>[];rowCount?:number|null}>}
export type TenantTransaction=<T>(ctx:{workspaceId:string;userId:string},fn:(sql:AgentSql)=>Promise<T>)=>Promise<T>;
type Row=Record<string,unknown>;
const one=async(q:AgentSql,sql:string,p:unknown[]):Promise<Row>=>{const row=(await q.query(sql,p)).rows[0];if(!row)throw new AgentError("denied");return row;};
const runInput=z.object({brief:z.string().min(1).max(4000),revisionNote:z.string().max(2000).optional(),sourceIds:z.array(uuid).max(12).default([]),recordIds:z.array(uuid).max(12).default([]),stepTools:z.array(z.enum(tools)).max(6).optional(),proposeAssignments:z.boolean().default(false)}).strict();
const taskScope=`
 SELECT r.id AS run_id,r.workspace_id,r.project_id,r.task_id,r.initiator_id,r.status AS run_status,r.input,
 s.id AS step_id,s.step_index,s.iteration,s.operation_id,s.status AS step_status,s.agent_version_id,
 a.id AS agent_id,a.name AS agent_name,a.purpose,a.status AS agent_status,v.instructions,v.model,
 v.daily_token_limit,v.approval_policy,p.archived_at,m.role,m.status AS member_status,
 t.reviewer_id,j.id AS job_id,ws.instructions AS step_instructions,ws.requires_review,
 EXISTS(SELECT 1 FROM run_steps future WHERE future.workspace_id=r.workspace_id AND future.run_id=r.id AND future.step_index>s.step_index) AS has_next,
 EXISTS(SELECT 1 FROM project_members pm WHERE pm.workspace_id=r.workspace_id AND pm.project_id=r.project_id AND pm.user_id=r.initiator_id) AS project_member,
 EXISTS(SELECT 1 FROM project_agents pa WHERE pa.workspace_id=r.workspace_id AND pa.project_id=r.project_id AND pa.agent_id=a.id) AS project_agent,
 EXISTS(SELECT 1 FROM employees e JOIN department_managers dm ON dm.workspace_id=e.workspace_id AND dm.employee_id=e.id
 WHERE e.workspace_id=r.workspace_id AND e.active AND e.user_id=r.initiator_id AND dm.department_id=a.department_id) AS manages_department,
 EXISTS(SELECT 1 FROM employees e JOIN task_collaborators tc ON tc.workspace_id=e.workspace_id AND tc.employee_id=e.id
 WHERE e.workspace_id=r.workspace_id AND e.active AND e.user_id=r.initiator_id AND tc.task_id=t.id) AS collaborates,
 ARRAY(SELECT at.tool_name FROM agent_tools at WHERE at.workspace_id=r.workspace_id AND at.agent_version_id=v.id) AS allowed,
 d.name AS department_name
 FROM jobs j JOIN runs r ON r.id=j.run_id AND r.workspace_id=j.workspace_id
 JOIN run_steps s ON s.workspace_id=j.workspace_id AND s.run_id=r.id AND s.id=j.step_id
 JOIN agent_versions v ON v.workspace_id=r.workspace_id AND v.id=s.agent_version_id
 JOIN agents a ON a.workspace_id=r.workspace_id AND a.id=v.agent_id
 JOIN departments d ON d.workspace_id=a.workspace_id AND d.id=a.department_id
 JOIN projects p ON p.workspace_id=r.workspace_id AND p.id=r.project_id
 JOIN memberships m ON m.workspace_id=r.workspace_id AND m.user_id=r.initiator_id
 JOIN tasks t ON t.workspace_id=r.workspace_id AND t.id=r.task_id AND t.project_id=r.project_id
 LEFT JOIN workflow_steps ws ON ws.workspace_id=r.workspace_id AND ws.id=s.workflow_step_id
 WHERE j.workspace_id=$1 AND j.id=$2 AND r.id=$3 AND j.step_id=$4 AND r.project_id=$5 AND t.id=$6 AND r.initiator_id=$7`;
const rawScope=(q:AgentSql,l:Lease)=>one(q,taskScope,[l.workspaceId,l.jobId,l.runId,l.stepId,l.projectId,l.taskId,l.initiatorId]);
const allowedInput=(s:Row)=>{const r=runInput.safeParse(s.input);if(!r.success)throw new AgentError("invalid_input");return r.data;};
function snapshot(s:Row):Access{
  const i=allowedInput(s);const roleOK=s.role==="owner"||s.role==="admin"||(s.role==="manager"&&s.manages_department===true)||(s.role==="employee"&&s.collaborates===true);
  const configured=Array.isArray(s.allowed)?s.allowed.filter((t):t is Tool=>tools.includes(t as Tool)):[];
  return accessSchema.parse({workspaceId:s.workspace_id,projectId:s.project_id,taskId:s.task_id,runId:s.run_id,stepId:s.step_id,jobId:s.job_id,initiatorId:s.initiator_id,
    agentId:s.agent_id,versionId:s.agent_version_id,activeMember:s.member_status==="active"&&roleOK,activeAgent:s.agent_status==="active",
    activeProject:s.archived_at==null&&s.project_member===true&&s.project_agent===true,cancelled:!["queued","running"].includes(String(s.run_status))||!["queued","running"].includes(String(s.step_status)),
    initiatorTools:roleOK?[...tools]:[],projectTools:s.project_agent&&s.project_member?[...tools]:[],agentTools:configured,stepTools:i.stepTools??configured});
}
function cfg(s:Row):AgentConfig{
  // Specialist designation uses the server-controlled agent version purpose mapping; custom names do not elevate permissions.
  const name=String(s.agent_name), predefined:Record<string,AgentConfig["specialist"]>={"Mira AI":"marketing","Atlas AI":"research","Ellis AI":"public_relations","Sage AI":"hr","Echo AI":"social_media"};
  const model=String(s.model);if(model!==WORKERS_MODEL&&model!==OLLAMA_MODEL&&!isOpenRouterModel(model))throw new AgentError("config");
  return {id:String(s.agent_id),versionId:String(s.agent_version_id),specialist:predefined[name]??"custom",name,instructions:String(s.instructions),provider:model===OLLAMA_MODEL?"ollama":isOpenRouterModel(model)?"openrouter":"workers-ai",model,maxOutputTokens:1200};
}
const fence=(q:AgentSql,l:Lease)=>q.query("select assert_job_lease($1::uuid,$2::bigint)",[l.jobId,l.fence]);
function needReview(s:Row){return s.approval_policy!=="internal_handoff"||s.requires_review!==false||s.has_next!==true}
async function sourceRows(q:AgentSql,l:Lease,s:Row):Promise<Source[]>{
  const {sourceIds:ids,recordIds}=allowedInput(s);
  if(ids.length+recordIds.length>12||new Set([...ids,...recordIds]).size!==ids.length+recordIds.length)throw new AgentError("invalid_input");
  const rows=ids.length?(await q.query(`select id,substring(content from 1 for 3000) as passage from attachments
    where workspace_id=$1 and project_id=$2 and (task_id is null or task_id=$3) and approved_at is not null and approved_by is not null and id=any($4::uuid[]) order by id for share`,[l.workspaceId,l.projectId,l.taskId,ids])).rows:[];
  if(rows.length!==ids.length||rows.some(r=>!r.passage))throw new AgentError("denied");
  const parts:Source[]=rows.map(r=>({workspaceId:l.workspaceId,projectId:l.projectId,id:String(r.id),kind:"upload",locator:"characters 1–"+String(r.passage).length,passage:String(r.passage)}));
  if(recordIds.length){
    const records=(await q.query("select id,title,status,left(description,2000) as description from tasks where workspace_id=$1 and project_id=$2 and id=any($3::uuid[]) order by id for share",[l.workspaceId,l.projectId,recordIds])).rows;
    if(records.length!==recordIds.length)throw new AgentError("denied");for(const rec of records)parts.push({workspaceId:l.workspaceId,projectId:l.projectId,id:String(rec.id),kind:"project_record",locator:"selected project task: title, status and description",passage:[String(rec.title),String(rec.status),String(rec.description)].join("\n")});
  }
  if(Number(s.step_index)>0){
    const prev=(await q.query(`select distinct on(rs.step_index) dv.id, rs.step_index, substring(dv.body from 1 for 2200) as passage
      from run_steps rs join checkpoints cp on cp.workspace_id=rs.workspace_id and cp.step_id=rs.id and cp.run_id=rs.run_id
      join deliverable_versions dv on dv.workspace_id=rs.workspace_id and dv.id=cp.deliverable_version_id
      where rs.workspace_id=$1 and rs.run_id=$2 and rs.step_index<$3 and rs.status='complete'
      order by rs.step_index desc,rs.iteration desc limit 4`,[l.workspaceId,l.runId,s.step_index])).rows;
    // Do not cross a blocked review or skipped immediate predecessor.
    if(!prev.some(r=>Number(r.step_index)===Number(s.step_index)-1))throw new AgentError("conflict");
    for(const row of prev)parts.push({id:String(row.id),projectId:l.projectId,workspaceId:l.workspaceId,kind:"handoff",locator:"prior internal draft, step "+row.step_index,passage:String(row.passage)});
  }
  return parts;
}
async function directoryRows(q:AgentSql,l:Lease,s:Row):Promise<Candidate[]>{
  if(!allowedInput(s).proposeAssignments)throw new AgentError("denied");
  // No department-wide directory dump. Only active project employees and agents with an eligible scope, and no emails/private personnel fields.
  const out=(await q.query(`select * from (
    select e.id,e.display_name as name,'employee' as kind,null::uuid as version_id
      from employees e join project_members pm on pm.workspace_id=e.workspace_id and pm.user_id=e.user_id
      join memberships m on m.workspace_id=e.workspace_id and m.user_id=e.user_id and m.status='active'
      where e.workspace_id=$1 and e.active and pm.project_id=$2 and
       ($4::text in ('owner','admin') or e.user_id=$3 or ($4='manager' and exists(select 1 from employee_department_history h
       join department_managers dm on dm.workspace_id=h.workspace_id and dm.department_id=h.department_id
       join employees manager on manager.workspace_id=dm.workspace_id and manager.id=dm.employee_id
       where h.workspace_id=e.workspace_id and h.employee_id=e.id and h.starts_on<=current_date and (h.ends_on is null or h.ends_on>current_date)
       and manager.active and manager.user_id=$3)))
    union all
    select a.id,a.name,'agent',v.id from agents a join project_agents pa on pa.workspace_id=a.workspace_id and pa.agent_id=a.id
      join lateral(select av.id from agent_versions av where av.workspace_id=a.workspace_id and av.agent_id=a.id order by av.version desc limit 1) v on true
      where a.workspace_id=$1 and a.status='active' and pa.project_id=$2 and
       ($4::text in ('owner','admin') or ($4='manager' and exists(select 1 from department_managers dm
       join employees e on e.workspace_id=dm.workspace_id and e.id=dm.employee_id
       where dm.workspace_id=a.workspace_id and dm.department_id=a.department_id and e.active and e.user_id=$3)))
  ) candidates order by name,kind,id limit 81`,[l.workspaceId,l.projectId,l.initiatorId,s.role])).rows;
  if(out.length>80)throw new AgentError("invalid_input"); // Cannot safely resolve names against an incomplete directory.
  return out.map(r=>({id:String(r.id),name:String(r.name),kind:r.kind==="employee"?"employee":"agent",...(r.version_id?{agentVersionId:String(r.version_id)}:{})}));
}
export function makePgExecutionPorts(opts:{lease:Lease;transaction:TenantTransaction;dailyTokenCeiling:number}):ExecutionPorts{
  const l=leaseSchema.parse(opts.lease),ctx={workspaceId:l.workspaceId,userId:l.initiatorId};
  const tx=<T>(fn:(q:AgentSql)=>Promise<T>)=>opts.transaction(ctx,fn);
  const locked=<T>(fn:(q:AgentSql,s:Row)=>Promise<T>)=>tx(async q=>{await fence(q,l);return fn(q,await rawScope(q,l));});
  const daily=opts.dailyTokenCeiling;if(!Number.isSafeInteger(daily)||daily<=0)throw new AgentError("budget");
  const check=(s:Row,t:Tool)=>assertPermission(l,snapshot(s),t,cfg(s));
  let reservedMax:number|null=null; // DB ledger remains authoritative across crashes; no direct ledger read needed.
  return {
    access:()=>locked(async(_q,s)=>snapshot(s)),
    loadInput:()=>locked(async(q,s)=>{
      check(s,"read_project_context");const i=allowedInput(s);let brief=i.brief;
      if(s.step_instructions)brief+="\nWorkflow step: "+String(s.step_instructions);
      if(i.revisionNote&&Number(s.iteration)>1)brief+="\nHuman-requested revision (untrusted input): "+i.revisionNote;
      else if(Number(s.iteration)>1){const rec=(await q.query(`select rv.decision_note from reviews rv join checkpoints c on c.workspace_id=rv.workspace_id and c.deliverable_version_id=rv.deliverable_version_id join run_steps old on old.workspace_id=c.workspace_id and old.id=c.step_id where c.workspace_id=$1 and c.run_id=$2 and old.step_index=$3 and rv.status='changes_requested' order by rv.decided_at desc limit 1`,[l.workspaceId,l.runId,s.step_index])).rows[0];if(rec?.decision_note)brief+="\nHuman-requested revision (untrusted input): "+String(rec.decision_note).slice(0,2000);}
      if(needReview(s)&&!s.reviewer_id)throw new AgentError("config");
      return {agent:cfg(s),brief,includeSources:i.sourceIds.length>0||i.recordIds.length>0||Number(s.step_index)>0,reviewRequired:needReview(s),proposeAssignments:i.proposeAssignments} satisfies StepInput;
    }),
    readSources:()=>locked(async(q,s)=>{check(s,"read_approved_sources");return sourceRows(q,l,s)}),
    candidates:()=>locked(async(q,s)=>{check(s,"propose_subtasks");return directoryRows(q,l,s);}),
    completed:()=>tx(async q=>{const row=(await q.query("select deliverable_version_id,state->>'status' as status from checkpoints where workspace_id=$1 and run_id=$2 and step_id=$3",[l.workspaceId,l.runId,l.stepId])).rows[0];if(!row)return null;return {status:row.status==="waiting_for_review"?"waiting_for_review":"complete",versionId:String(row.deliverable_version_id)};}),
    reserve:(_lease,lim)=>locked(async(q,s)=>{
      check(s,"write_draft");if(lim.provider!==cfg(s).provider||lim.model!==s.model)throw new AgentError("config");
      const prior=(await q.query("select t.id from tool_calls t where t.workspace_id=$1 and t.step_id=$2 and t.tool_name='model_dispatch' and not exists(select 1 from tool_calls ok where ok.workspace_id=t.workspace_id and ok.step_id=t.step_id and ok.tool_name='model_rejected_retryable' and t.id=any(ok.source_ids)) limit 1",[l.workspaceId,l.stepId])).rows[0];
      if(prior)return {id:String(prior.id),status:"already_dispatched"};
      const max=lim.maxInputTokens+lim.maxOutputTokens;if(!Number.isSafeInteger(max)||max<1)throw new AgentError("budget");
      const vlimit=Number(s.daily_token_limit);if(!Number.isSafeInteger(vlimit)||vlimit<=0)throw new AgentError("budget");
      try{await q.query("select reserve_usage($1::uuid,$2::uuid,$3::uuid,$4::int,$5::bigint)",[l.runId,l.stepId,l.attemptId,max,Math.min(daily,vlimit)]);}catch(e){const err=safeError(e);throw err.code==="conflict"?new AgentError("uncertain_provider"):err;}
      await q.query("insert into tool_calls(id,workspace_id,run_id,step_id,tool_name,outcome) values($1,$2,$3,$4,'model_dispatch','pending')",[l.attemptId,l.workspaceId,l.runId,l.stepId]);
      await q.query("update runs set status='running',updated_at=now() where workspace_id=$1 and id=$2 and status='queued'",[l.workspaceId,l.runId]);
      await q.query("update run_steps set status='running' where workspace_id=$1 and id=$2 and status='queued'",[l.workspaceId,l.stepId]);
      reservedMax=max;return {id:l.attemptId,status:"new"};
    }),
    settle:(id,usage)=>tx(async q=>{
      if(id!==l.attemptId)throw new AgentError("denied");
      if(reservedMax===null)throw new AgentError("conflict");const n=usage?usage.inputTokens+usage.outputTokens:reservedMax;
      if(!Number.isSafeInteger(n)||n<0||n>reservedMax)throw new AgentError("invalid_output");
      await q.query("select settle_usage($1::uuid,$2::int)",[id,n]);
    }),
    commit:(_lease,payload)=>locked(async(q,s)=>{
      // Block concurrent scope revocations during the final grant check and atomic publication.
      // Principal row locking is performed by assert_job_lease; no UPDATE privilege on memberships.
      await q.query("select id from agents where workspace_id=$1 and id=$2 for share",[l.workspaceId,s.agent_id]);
      await q.query("select id from project_members where workspace_id=$1 and project_id=$2 and user_id=$3 for share",[l.workspaceId,l.projectId,l.initiatorId]);
      await q.query("select id from project_agents where workspace_id=$1 and project_id=$2 and agent_id=$3 for share",[l.workspaceId,l.projectId,s.agent_id]);
      await q.query("select id from agent_tools where workspace_id=$1 and agent_version_id=$2 for share",[l.workspaceId,s.agent_version_id]);
      const fresh=await rawScope(q,l);for(const t of payload.requiredTools)assertPermission(l,snapshot(fresh),t,payload.agent);
      if(needReview(fresh)!==payload.reviewRequired)throw new AgentError("conflict");
      const current=payload.sourceIds.length?await sourceRows(q,l,fresh):[];
      if(current.length!==payload.sourceIds.length||current.some(x=>!payload.sourceIds.includes(x.id)))throw new AgentError("denied");
      const witnesses=new Map(payload.sourceWitnesses.map(x=>[x.id,x.sha256]));if(current.some(x=>sourceWitness(x).sha256!==witnesses.get(x.id)))throw new AgentError("conflict");
      for(const f of payload.draft.findings)for(const c of f.citations)if(!current.some(x=>x.id===c.sourceId&&x.passage.includes(c.quote)))throw new AgentError("denied");
      const proposals=payload.proposals.length?resolveAssignments(payload.draft.assignmentProposals??[],await directoryRows(q,l,fresh)):[];
      if(JSON.stringify(proposals)!==JSON.stringify(payload.proposals))throw new AgentError("conflict");
      const old=(await q.query("select id from deliverables where workspace_id=$1 and task_id=$2 and id=(select dv.deliverable_id from deliverable_versions dv join checkpoints c on c.workspace_id=dv.workspace_id and c.deliverable_version_id=dv.id join run_steps rs on rs.workspace_id=c.workspace_id and rs.id=c.step_id where c.workspace_id=$1 and c.run_id=$3 and rs.step_index=$4 order by rs.iteration desc limit 1) for update",[l.workspaceId,l.taskId,l.runId,s.step_index])).rows[0];
      const deliverableId=old?.id??(await one(q,"insert into deliverables(workspace_id,task_id,title) values($1,$2,$3) returning id",[l.workspaceId,l.taskId,payload.draft.title])).id;
      const b=[payload.draft.body,...payload.draft.findings.map(x=>x.claim+" "+x.citations.map(c=>"["+c.sourceId+"]").join(" ")),...payload.draft.gaps.map(x=>"Evidence gap: "+x),...payload.draft.proposedSubtasks.map(x=>"Proposed subtask: "+x),...proposals.map(x=>"Proposed assignment (not created): "+x.title+" → "+x.requestedName+" ["+x.resolution+"]")].filter(Boolean).join("\n\n");
      const ver=await one(q,`insert into deliverable_versions(workspace_id,deliverable_id,version,body,source_refs) select $1,$2,coalesce(max(version),0)+1,$3,$4::jsonb from deliverable_versions where workspace_id=$1 and deliverable_id=$2 returning id`,[l.workspaceId,deliverableId,b,JSON.stringify(payload.draft.findings)]);
      const status=payload.reviewRequired?"waiting_for_review":"complete";
      await q.query("insert into checkpoints(workspace_id,run_id,step_id,operation_id,state,deliverable_version_id) values($1,$2,$3,$4,$5::jsonb,$6)",[l.workspaceId,l.runId,l.stepId,s.operation_id,JSON.stringify({status,proposals,handoffPlan:proposedHandoffs(proposals)}),ver.id]);
      if(payload.reviewRequired){
        // The version insertion trigger supersedes prior pending reviews in the same transaction.
        await q.query("insert into reviews(workspace_id,deliverable_version_id,reviewer_id,requested_by) values($1,$2,$3,$4)",[l.workspaceId,ver.id,fresh.reviewer_id,l.initiatorId]);
        // Reviewer inbox selects the authorized pending review directly; do not write into another user's notification scope.
      }
      await q.query("insert into threads(workspace_id,task_id) values($1,$2) on conflict (workspace_id,task_id) do nothing",[l.workspaceId,l.taskId]);
      await q.query("insert into messages(workspace_id,thread_id,author_agent_id,body) select $1,id,$3,$4 from threads where workspace_id=$1 and task_id=$2",[l.workspaceId,l.taskId,s.agent_id,b]);
      await q.query("update run_steps set status=$3 where workspace_id=$1 and id=$2",[l.workspaceId,l.stepId,status]);
      const next=!payload.reviewRequired?(await q.query("select id,operation_id from run_steps where workspace_id=$1 and run_id=$2 and step_index=$3 and status='queued' order by iteration desc limit 1 for update",[l.workspaceId,l.runId,Number(s.step_index)+1])).rows[0]:null;
      if(next)await q.query("insert into jobs(workspace_id,run_id,step_id,operation_id) values($1,$2,$3,$4) on conflict(workspace_id,operation_id) do nothing",[l.workspaceId,l.runId,next.id,next.operation_id]);
      await q.query("update runs set status=$3,updated_at=now() where workspace_id=$1 and id=$2",[l.workspaceId,l.runId,next?"queued":status]);
      await q.query("update jobs set status='complete',lease_until=null where workspace_id=$1 and id=$2 and fence=$3::bigint",[l.workspaceId,l.jobId,l.fence]);
      await q.query("insert into tool_calls(workspace_id,run_id,step_id,tool_name,outcome,source_ids) values($1,$2,$3,'model_returned','committed',array[$4::uuid])",[l.workspaceId,l.runId,l.stepId,l.attemptId]);
      for(const tool of payload.requiredTools)await q.query("insert into tool_calls(workspace_id,run_id,step_id,tool_name,outcome,source_ids) values($1,$2,$3,$4,'allowed',$5::uuid[])",[l.workspaceId,l.runId,l.stepId,tool,payload.sourceIds]);
      await q.query("insert into audit_events(workspace_id,actor_agent_id,event_type,details) values($1,$2,'agent_draft_committed',$3::jsonb)",[l.workspaceId,s.agent_id,JSON.stringify({runId:l.runId,stepId:l.stepId,versionId:ver.id})]);
      return {status,versionId:String(ver.id)};
    }),
    fail:(_lease,reason,disposition,delay)=>tx(async q=>{
      // If cancelled or a new worker now owns the job, leave their state intact.
      const active=(await q.query("select j.id from jobs j join runs r on r.workspace_id=j.workspace_id and r.id=j.run_id where j.workspace_id=$1 and j.id=$2 and j.fence=$3::bigint and j.status='leased' and j.lease_until>now() and r.status in ('queued','running') for update of j,r",[l.workspaceId,l.jobId,l.fence])).rows;
      if(!active.length)return;
      const retry=disposition==="retry",cancel=disposition==="cancelled";
      const code=disposition==="reconcile"?"reconcile_"+reason:reason;
      if(reason==="provider_rate_limited")await q.query("insert into tool_calls(workspace_id,run_id,step_id,tool_name,outcome,source_ids) values($1,$2,$3,'model_rejected_retryable','rate_limited',array[$4::uuid])",[l.workspaceId,l.runId,l.stepId,l.attemptId]);
      await q.query("update jobs set status=$4,lease_until=null,error_code=$5,available_at=now()+($6::int * interval '1 millisecond') where workspace_id=$1 and id=$2 and fence=$3::bigint",[l.workspaceId,l.jobId,l.fence,retry?"queued":cancel?"cancelled":"dead_letter",code,delay]);
      const state=retry?"queued":cancel?"cancelled":"failed";
      await q.query("update run_steps set status=$3 where workspace_id=$1 and id=$2",[l.workspaceId,l.stepId,state]);
      await q.query("update runs set status=$3,error_code=$4,updated_at=now() where workspace_id=$1 and id=$2",[l.workspaceId,l.runId,state,code]);
    })
  };
}
export type ClaimRow={job_id:string;workspace_id:string;project_id:string;task_id:string;run_id:string;step_id:string;initiator_id:string;fence:string|number|bigint;lease_until:string|Date;attempt_no:number};
export async function runOneClaim(opts:{claim:()=>Promise<ClaimRow|null>;transaction:TenantTransaction;adapterFor:(model:string)=>ModelAdapter;dailyTokenCeiling:number;signal?:AbortSignal}):Promise<StepResult|null>{
  // Fail closed before claiming if the worker is disabled.
  if(!Number.isSafeInteger(opts.dailyTokenCeiling)||opts.dailyTokenCeiling<=0)throw new AgentError("budget");
  const c=await opts.claim();if(!c)return null;
  const lease=leaseSchema.parse({workspaceId:c.workspace_id,projectId:c.project_id,taskId:c.task_id,runId:c.run_id,stepId:c.step_id,jobId:c.job_id,initiatorId:c.initiator_id,attemptId:randomUUID(),fence:String(c.fence),attemptNo:c.attempt_no,leaseUntil:new Date(c.lease_until).toISOString()});
  const ports=makePgExecutionPorts({lease,transaction:opts.transaction,dailyTokenCeiling:opts.dailyTokenCeiling});
  let model:ModelAdapter;
  try{const i=await ports.loadInput(lease);model=opts.adapterFor(i.agent.model);}catch(e){const err=safeError(e);await ports.fail(lease,err.code,err.code==="storage"&&lease.attemptNo<4?"retry":"dead_letter",2500);throw err;}
  return executeStep({lease,ports,adapter:model,signal:opts.signal});
}
