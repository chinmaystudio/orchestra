import { z } from "zod";
import {AgentError,assignmentProposalSchema,candidateSchema} from "./schema.js";
import type {Candidate,AssignmentProposal,ResolvedProposal} from "./schema.js";
const key=(s:string)=>s.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("en-US");
/** Use only a scoped, bounded candidate directory; never silently select a fuzzy match. */
export function resolveAssignments(raw:readonly AssignmentProposal[],directory:readonly Candidate[]):ResolvedProposal[]{
  const p=z.array(assignmentProposalSchema).max(8).safeParse(raw),d=z.array(candidateSchema).max(80).safeParse(directory);
  if(!p.success||!d.success)throw new AgentError("invalid_output");
  if(new Set(d.data.map(c=>c.kind+":"+c.id)).size!==d.data.length)throw new AgentError("invalid_input");
  return p.data.map((v,index)=>{
    const dep=v.dependsOnIndices??[];
    if(new Set(dep).size!==dep.length||dep.some(n=>n>=index))throw new AgentError("invalid_output");
    const matches=d.data.filter(c=>key(c.name)===key(v.assigneeName));
    return {title:v.title,requestedName:v.assigneeName,resolution:matches.length===1?"matched":matches.length?"ambiguous":"not_found",candidates:matches.slice(0,8),dependsOnIndices:dep};
  });
}
export function proposedHandoffs(proposals:readonly ResolvedProposal[]){
  if(!proposals.length||!proposals.every(x=>x.resolution==="matched"&&x.candidates[0]?.kind==="agent"&&x.candidates[0].agentVersionId))return null;
  return {requiresConfirmation:true as const,steps:proposals.map((p,index)=>({index,brief:p.title,agentVersionId:p.candidates[0]!.agentVersionId!,dependsOnIndices:p.dependsOnIndices}))};
}
