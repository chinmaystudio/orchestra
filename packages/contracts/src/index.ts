import { z } from "zod";
export const API_PREFIX="/api/v1" as const;
export const id=z.uuid();
export const workspaceRole=z.enum(["owner","admin","manager","employee"]);
export const taskState=z.enum(["todo","in_progress","blocked","in_review","done"]);
export const runState=z.enum(["queued","running","waiting_for_review","failed","cancelled","complete"]);
export const errorPayload=z.object({error:z.object({code:z.string(),message:z.string(),requestId:z.string()})});
export const Page=z.object({nextCursor:z.string().max(512).nullable()});
export type ErrorPayload=z.infer<typeof errorPayload>;
export function workspacePath(workspaceId:string){return API_PREFIX+"/workspaces/"+id.parse(workspaceId);}

export {CreateTask,UpdateTask,Assignment,Comment,StartRun,ReviewRequest,ReviewDecision,Task,Session,EmailLogin,LoginResult,routes} from './routes';
