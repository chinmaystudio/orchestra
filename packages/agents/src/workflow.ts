import {z} from "zod";
import {AgentError,specialistSchema,uuid} from "./schema.js";
export const workflowStepSchema=z.object({id:uuid,agentVersionId:uuid, specialist:specialistSchema,instructions:z.string().min(1).max(1500),dependsOn:z.array(uuid).max(8),requiresReview:z.boolean()}).strict();
export type WorkflowStep=z.infer<typeof workflowStepSchema>;
export function validatePlan(raw:unknown,allowedAgentVersions:ReadonlySet<string>):WorkflowStep[]{
  const p=z.array(workflowStepSchema).min(1).max(12).safeParse(raw);if(!p.success)throw new AgentError("invalid_input");
  const seen=new Set<string>();
  for(const step of p.data){
    if(!allowedAgentVersions.has(step.agentVersionId))throw new AgentError("denied");
    if(seen.has(step.id)||new Set(step.dependsOn).size!==step.dependsOn.length||step.dependsOn.some(id=>!seen.has(id)))throw new AgentError("invalid_input");
    seen.add(step.id);
  }
  // User-approved order must be topological. Terminal outputs always require human review.
  const parents=new Set(p.data.flatMap(s=>s.dependsOn));
  return p.data.map(s=>({...s,requiresReview:s.requiresReview||!parents.has(s.id)}));
}
/** Deterministic bounded campaign handoff plan; only returned for supported, manager-confirmed versions. */
export function campaignPlan(versions:{research:string;marketing:string;public_relations:string;social_media:string},ids:readonly string[],allowed:ReadonlySet<string>){
  if(ids.length!==4)throw new AgentError("invalid_input");
  const roles=["research","marketing","public_relations","social_media"] as const;
  const briefs=["Compare selected reports; cite evidence and gaps.","Draft an email using only the approved brief and evidence.","Check each public claim against the supplied evidence.","Propose channel-specific posts; leave them pending human review."];
  return validatePlan(roles.map((role,i)=>({id:ids[i],agentVersionId:versions[role],specialist:role,instructions:briefs[i],dependsOn:i?[ids[i-1]]:[],requiresReview:i===3})),allowed);
}
export function affectedByRevision(plan:readonly WorkflowStep[],changedId:string):string[]{
  if(!plan.some(s=>s.id===changedId))throw new AgentError("invalid_input");
  const affected=new Set([changedId]);for(const s of plan)if(s.dependsOn.some(id=>affected.has(id)))affected.add(s.id);
  return [...affected];
}
export function runnableSteps(plan:readonly WorkflowStep[],status:ReadonlyMap<string,"queued"|"running"|"waiting_for_review"|"complete"|"failed"|"cancelled">){
  return plan.filter(s=>(!status.has(s.id)||status.get(s.id)==="queued")&&s.dependsOn.every(p=>status.get(p)==="complete"));
}
