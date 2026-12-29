import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {resolveAssignments,proposedHandoffs} from "../src/proposals.js";
const directory=[{id:randomUUID(),name:"Aarav Shah",kind:"employee" as const},{id:randomUUID(),name:"Aarav Shah",kind:"employee" as const},{id:randomUUID(),name:"Mira AI",kind:"agent" as const,agentVersionId:randomUUID()}];
test("identical scoped names require a human choice; unknown names never get guessed IDs",()=>{
 const result=resolveAssignments([{title:"Prepare minutes",assigneeName:"Aarav Shah"},{title:"Draft invitation",assigneeName:"  mira ai "},{title:"Review",assigneeName:"Unknown person"}],directory);
 assert.deepEqual(result.map(r=>r.resolution),["ambiguous","matched","not_found"]);assert.equal(result[0]?.candidates.length,2);assert.equal(result[2]?.candidates.length,0);assert.equal(proposedHandoffs(result),null);
});
test("proposed handoff rejects forward/self references and carries a human gate",()=>{
 assert.throws(()=>resolveAssignments([{title:"Draft",assigneeName:"Mira AI",dependsOnIndices:[0]}],directory));
 const p=resolveAssignments([{title:"Draft",assigneeName:"Mira AI"}],directory);assert.equal(proposedHandoffs(p)?.requiresConfirmation,true);
});