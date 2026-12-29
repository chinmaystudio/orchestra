import {z} from "zod";
const id=z.uuid(), short=z.string().trim().min(1).max(160), text=z.string().max(10000);
const due=z.iso.date(), personOrAgent=z.object({employeeId:id.optional(),agentId:id.optional()}).strict();
const status=z.enum(["todo","in_progress","blocked","in_review","done"]),priority=z.enum(["low","normal","high","urgent"]);
export const CreateTask=z.object({title:short,description:text.default(""),departmentId:id.nullish(),reviewerId:id.nullish(),parentId:id.nullish(),priority:priority.default("normal"),dueDate:due.nullish(),assigneeEmployeeId:id.optional(),assigneeAgentId:id.optional()}).strict();
export const UpdateTask=z.object({expectedVersion:z.number().int().positive(),title:short.optional(),description:text.optional(),dueDate:due.nullish(),priority:priority.optional(),reviewerId:id.nullish(),status:status.optional()}).strict();
export const Assignment=personOrAgent.extend({expectedVersion:z.number().int().positive()}).strict();
export const Comment=z.object({content:z.string().trim().min(1).max(10000)}).strict();
export const StartRun=z.object({brief:z.string().trim().min(1).max(4000),sourceIds:z.array(id).max(12).default([]),recordIds:z.array(id).max(8).default([]),proposeAssignments:z.boolean().default(false),workflowId:id.optional(),agentId:id.optional()}).strict().refine(v=>v.sourceIds.length+v.recordIds.length<=12,{message:"Choose at most 12 sources and records in total."});
export const ReviewRequest=z.object({reviewerId:id.optional()}).strict();
export const ReviewDecision=z.object({versionId:id,decision:z.enum(["approved","changes_requested","rejected"]),note:z.string().trim().max(2000).default("")}).strict();
export const Task=z.object({id,projectId:id,departmentId:id.nullable(),departmentName:z.string().nullable(),parentId:id.nullable(),reviewerId:id.nullable(),title:short,description:text,status,priority,dueDate:due.nullable(),version:z.number().int().positive(),updatedAt:z.string(),assignee:z.object({type:z.enum(["agent","employee"]),id,name:z.string()}).nullable(),assignedUserId:id.nullable()});
export const Session=z.object({user:z.object({id,email:z.email(),displayName:z.string()}),csrfToken:z.string(),theme:z.enum(["light","dark","system"])});
export const EmailLogin=z.object({email:z.string().trim().email().max(254).transform(v=>v.toLowerCase()),password:z.string().min(1).max(1024)}).strict();
export const LoginResult=z.object({signedIn:z.literal(true)});
export const schemas={CreateTask,UpdateTask,Assignment,Comment,StartRun,ReviewRequest,ReviewDecision,Task,Session,EmailLogin,LoginResult};
type Entry={method:"get"|"post"|"patch"|"delete";path:string; operation:string;body?:keyof typeof schemas;data?:keyof typeof schemas;success?:number;list?:boolean;publicFlow?:boolean;};
const w="/workspaces/{workspaceId}";
export const routes:Entry[]=[
 {method:"post",path:"/auth/login",operation:"signInWithEmail",body:"EmailLogin",data:"LoginResult",publicFlow:true},
 {method:"get",path:"/session",operation:"getSession",data:"Session"},
 {method:"post",path:"/auth/logout",operation:"signOut"},
 {method:"get",path:"/workspaces",operation:"listWorkspaces",list:true},
 {method:"post",path:"/invitations/accept",operation:"acceptInvitation"},
 ...["departments","employees","projects","agents"].flatMap(res=>([{method:"get",path:w+"/"+res,operation:"list_"+res,list:true},{method:"post",path:w+"/"+res,operation:"create_"+res,success:201}] satisfies Entry[])),
 ...["calendar","my-work","search","reviews"].map(res=>({method:"get",path:w+"/"+res,operation:"get_"+res.replace("-","_"),list:true} as Entry)),
 {method:"get",path:w+"/projects/{projectId}/tasks",operation:"listTasks",data:"Task",list:true},
 {method:"post",path:w+"/projects/{projectId}/tasks",operation:"createTask",body:"CreateTask",data:"Task",success:201},
 {method:"get",path:w+"/tasks/{taskId}",operation:"getTask",data:"Task"},
 {method:"patch",path:w+"/tasks/{taskId}",operation:"updateTask",body:"UpdateTask",data:"Task"},
 {method:"post",path:w+"/tasks/{taskId}/assignments",operation:"assignTask",body:"Assignment",data:"Task"},
 {method:"get",path:w+"/tasks/{taskId}/messages",operation:"getMessages",list:true},
 {method:"post",path:w+"/tasks/{taskId}/messages",operation:"addMessage",body:"Comment",success:201},
 {method:"post",path:w+"/tasks/{taskId}/runs",operation:"queueRun",body:"StartRun",success:202},
 {method:"get",path:w+"/runs/{runId}",operation:"getRun"},
 {method:"post",path:w+"/runs/{runId}/retry",operation:"retryRun",success:202},
 {method:"post",path:w+"/runs/{runId}/cancel",operation:"cancelRun"},
 {method:"post",path:w+"/deliverable-versions/{versionId}/reviews",operation:"submitReview",body:"ReviewRequest",success:201},
 {method:"post",path:w+"/reviews/{reviewId}/decision",operation:"decideReview",body:"ReviewDecision"}
];

export {z};
