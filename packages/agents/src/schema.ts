import { z } from "zod";

export const WORKERS_MODEL = "@cf/mistralai/mistral-small-3.1-24b-instruct";
export const OLLAMA_MODEL = "qwen3:8b";
export const OPENROUTER_MODELS = ["z-ai/glm-5.3:free"] as const;
export const OPENROUTER_MODEL = OPENROUTER_MODELS[0];
export function isOpenRouterModel(model:string):boolean{return (OPENROUTER_MODELS as readonly string[]).includes(model);}
export const tools = ["read_project_context","read_approved_sources","propose_subtasks","write_draft","save_version","request_review"] as const;
export const toolSchema = z.enum(tools);
export type Tool = z.infer<typeof toolSchema>;
export const grantSchema = z.array(toolSchema).max(tools.length);
export const uuid = z.uuid();
export const leaseSchema = z.object({
  workspaceId: uuid, projectId: uuid, taskId: uuid, runId: uuid, stepId: uuid, jobId: uuid,
  initiatorId: uuid, attemptId: uuid, fence: z.string().regex(/^[1-9][0-9]{0,18}$/),
  attemptNo: z.number().int().min(1).max(20), leaseUntil: z.iso.datetime({offset:true})
}).strict();
export type Lease = z.infer<typeof leaseSchema>;
export const specialistSchema = z.enum(["marketing","research","public_relations","hr","social_media","custom"]);
export type Specialist = z.infer<typeof specialistSchema>;
export const SPECIALISTS = Object.freeze({
  marketing: {name:"Mira AI", department:"Marketing", instructions:"Write concise internal campaign copy and email drafts from the brief. Distinguish targets from achieved results."},
  research: {name:"Atlas AI", department:"Research", instructions:"Compare only approved excerpts. For each finding cite an exact excerpt. Flag gaps and contradictions explicitly; do not search the web."},
  public_relations: {name:"Ellis AI", department:"Public Relations", instructions:"Draft a press release from approved claims. Include a fact-check list. Leave unverified claims out."},
  hr: {name:"Sage AI", department:"HR", instructions:"Draft an onboarding checklist using approved policies only. Never evaluate individuals or make employment decisions."},
  social_media: {name:"Echo AI", department:"Social Media", instructions:"Draft channel-specific posts and propose a publishing calendar. Do not publish anything."},
  custom: {name:"Custom agent", department:"", instructions:"Produce an internal draft within the authorized project and human-defined specialist purpose."}
});
export const agentSchema = z.object({
  id:uuid, versionId: uuid, specialist:specialistSchema, name:z.string().min(1).max(100),
  instructions:z.string().max(2000), provider:z.enum(["workers-ai","ollama","openrouter"]),
  model:z.string().min(1).max(150), maxOutputTokens:z.number().int().min(32).max(2048)
}).strict();
export type AgentConfig = z.infer<typeof agentSchema>;
export const accessSchema = z.object({
  workspaceId:uuid, projectId:uuid, taskId:uuid, runId:uuid, stepId:uuid, jobId:uuid, initiatorId:uuid, agentId:uuid, versionId:uuid,
  activeMember:z.boolean(), activeAgent:z.boolean(), activeProject:z.boolean(), cancelled:z.boolean(),
  initiatorTools:grantSchema, projectTools:grantSchema, agentTools:grantSchema, stepTools:grantSchema
}).strict();
export type Access = z.infer<typeof accessSchema>;
export const sourceSchema = z.object({
  id:uuid, projectId:uuid, workspaceId:uuid, kind:z.enum(["project_record","upload","handoff"]),
  passage:z.string().min(1).max(4096), locator:z.string().min(1).max(120)
}).strict();
export type Source = z.infer<typeof sourceSchema>;
export const sourceListSchema = z.array(sourceSchema).max(16);
export const candidateSchema=z.object({id:uuid,name:z.string().trim().min(1).max(120),kind:z.enum(["employee","agent"]),agentVersionId:uuid.optional()}).strict().refine(c=>c.kind==="agent"?!!c.agentVersionId:!c.agentVersionId);
export type Candidate=z.infer<typeof candidateSchema>;
export const assignmentProposalSchema=z.object({title:z.string().trim().min(1).max(150),assigneeName:z.string().trim().min(1).max(120),dependsOnIndices:z.array(z.number().int().nonnegative().max(7)).max(7).optional()}).strict();
export type AssignmentProposal=z.infer<typeof assignmentProposalSchema>;
export interface ResolvedProposal {title:string;requestedName:string;resolution:"matched"|"ambiguous"|"not_found";candidates:Candidate[];dependsOnIndices:number[]}
const citationSchema = z.object({sourceId:uuid,quote:z.string().trim().min(4).max(500)}).strict();
export const draftSchema = z.object({
  title:z.string().trim().min(1).max(160), body:z.string().trim().max(8000),
  findings:z.array(z.object({claim:z.string().trim().min(1).max(600),citations:z.array(citationSchema).min(1).max(4)}).strict()).max(12),
  gaps:z.array(z.string().trim().min(1).max(350)).max(8),
  proposedSubtasks:z.array(z.string().trim().min(1).max(150)).max(8),
  assignmentProposals:z.array(assignmentProposalSchema).max(8).optional()
}).strict();
export type Draft = z.infer<typeof draftSchema>;
export const resultJsonSchema = z.toJSONSchema(draftSchema);
export interface ModelRequest {messages:{role:"system"|"user";content:string}[]; maxOutputTokens:number; signal:AbortSignal}
export interface ModelResponse {content:string; inputTokens?:number; outputTokens?:number}
export interface ModelAdapter {readonly provider:AgentConfig["provider"];readonly model:string; generate(request:ModelRequest):Promise<ModelResponse>}
export type AgentErrorCode = "config"|"denied"|"cancelled"|"lease_expired"|"invalid_input"|"invalid_output"|"budget"|"provider_unavailable"|"provider_rate_limited"|"uncertain_provider"|"storage"|"conflict";
export const MAX_PROVIDER_RETRY_MS=24*60*60*1000;
export class AgentError extends Error {
  constructor(readonly code:AgentErrorCode,readonly retryAfterMs?:number){super(code);this.name="AgentError"}
}
export interface StepInput {agent:AgentConfig; brief:string; includeSources:boolean; reviewRequired:boolean;proposeAssignments?:boolean}
export interface StepResult {status:"complete"|"waiting_for_review";versionId:string}
export interface Reservation {status:"new"|"already_dispatched"; id:string}
export interface ExecutionPorts {
  /** Authoritative tenant-scoped lookup; read only configuration & brief, never HR fields/secrets. */
  loadInput(lease:Lease):Promise<StepInput>;
  /** Fresh lookup, including fence, cancellation, active membership and all four permission lists. */
  access(lease:Lease):Promise<Access>;
  /** Selected project records, approved passages, or predecessor output versions only. */
  readSources(lease:Lease):Promise<Source[]>;
  /** Optional deterministic directory of permitted assignees for this project; no private HR fields. */
  candidates?(lease:Lease):Promise<Candidate[]>;
  /** Fenced, atomic: no-op if work is already committed for this step/revision. */
  completed(lease:Lease):Promise<StepResult|null>;
  /** Must fence, reserve both quotas, persist dispatch intent, uniquely keyed by logical invocation before network. */
  reserve(lease:Lease,limits:{maxInputTokens:number;maxOutputTokens:number;provider:string;model:string}):Promise<Reservation>;
  /** May run independently of lease; idempotent by reservation. Unknown usage charges full reservation. */
  settle(reservationId:string,usage:{inputTokens:number;outputTokens:number}|null):Promise<void>;
  /** Commit only if version/grants/fence still current. Atomically save version, review/checkpoint, next job and logs.
   * If any permission/source revocation occurred since read, abort. Implementation must revalidate all references. */
  commit(lease:Lease,payload:{agent:AgentConfig;draft:Draft;sourceIds:string[];sourceWitnesses:{id:string;sha256:string}[];requiredTools:Tool[];reviewRequired:boolean;proposals:ResolvedProposal[]}):Promise<StepResult>;
  /** Fenced transition: a late worker MUST NOT overwrite a terminal or newer job. */
  fail(lease:Lease,reason:AgentErrorCode,disposition:"retry"|"dead_letter"|"reconcile"|"cancelled",delayMs:number):Promise<void>;
}
export const safeError = (e:unknown):AgentError => {
  if(e instanceof AgentError)return e;
  // Map only SQLSTATE, never raw database/provider details into logs, API results or model context.
  const s=typeof e==="object"&&e!==null&&"code" in e?String(e.code):"";
  return new AgentError(s==="42501"?"denied":s==="40001"?"lease_expired":s==="54000"?"budget":s==="23505"?"conflict":"storage");
};
