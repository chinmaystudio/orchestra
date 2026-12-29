import { z } from "zod";
import type { Client } from "./stores.js";
import { deny, missing, invalid, uuid, type MemberRole } from "./common.js";
export type Ctx = {
  c: Client;
  w: string;
  u: string;
  role: MemberRole;
  hr: boolean;
  stepUp: () => Promise<void>;
};
export function elevated(x: Ctx) {
  return x.role === "owner" || x.role === "admin";
}
export function admin(x: Ctx) {
  if (!elevated(x)) return deny();
}
export function page(url: URL) {
  const after = url.searchParams.get("cursor"),
    raw = url.searchParams.get("limit");
  if (after && !uuid.safeParse(after).success) return invalid();
  const n = raw === null ? 50 : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 100) return invalid();
  return { after, n };
}
export async function project(x: Ctx, pid: string, write = false) {
  uuid.parse(pid);
  const r = await x.c.query(
    `SELECT p.id,p.name,p.description,p.archived_at AS "archivedAt" FROM projects p WHERE p.workspace_id=$1 AND p.id=$2 AND ($4 OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.workspace_id=p.workspace_id AND pm.user_id=$3))`,
    [x.w, pid, x.u, elevated(x)],
  );
  const p = r.rows[0];
  if (!p) return missing();
  if (write && p.archivedAt) return deny();
  return p;
}
export async function manager(x: Ctx, dept: string | null) {
  if (elevated(x)) return;
  if (x.role !== "manager" || !dept) return deny();
  if (
    !(
      await x.c.query(
        `SELECT 1 FROM department_managers d JOIN employees e ON e.id=d.employee_id AND e.workspace_id=d.workspace_id WHERE d.workspace_id=$1 AND d.department_id=$2 AND e.user_id=$3 AND e.active`,
        [x.w, dept, x.u],
      )
    ).rowCount
  )
    return deny();
}
export const taskSQL = `SELECT t.id,t.project_id AS "projectId",t.department_id AS "departmentId",d.name AS "departmentName",t.parent_id AS "parentId",t.reviewer_id AS "reviewerId",t.title,t.description,t.status,t.priority,t.due_date::text AS "dueDate",t.version,t.updated_at AS "updatedAt",CASE WHEN ag.id IS NOT NULL THEN json_build_object('type','agent','id',ag.id,'name',ag.name) WHEN e.id IS NOT NULL THEN json_build_object('type','employee','id',e.id,'name',e.display_name) ELSE NULL END AS assignee,e.user_id AS "assignedUserId" FROM tasks t LEFT JOIN departments d ON d.workspace_id=t.workspace_id AND d.id=t.department_id LEFT JOIN task_assignments a ON t.workspace_id=a.workspace_id AND t.id=a.task_id AND a.ended_at IS NULL LEFT JOIN employees e ON e.workspace_id=a.workspace_id AND e.id=a.employee_id LEFT JOIN agents ag ON ag.workspace_id=a.workspace_id AND ag.id=a.agent_id`;
export async function task(x: Ctx, id: string, write = false) {
  uuid.parse(id);
  const t = (
    await x.c.query(
      taskSQL +
        " WHERE t.workspace_id=$1 AND t.id=$2" +
        (write ? " FOR UPDATE OF t" : ""),
      [x.w, id],
    )
  ).rows[0];
  if (!t) return missing();
  await project(x, t.projectId, write);
  return t;
}
export async function editTask(x: Ctx, t: Record<string, any>) {
  if (t.assignedUserId !== x.u) await manager(x, t.departmentId);
}
export async function projectUser(x: Ctx, pid: string, uid: string) {
  const a = await x.c.query(
    "SELECT 1 FROM project_members p JOIN memberships m ON m.workspace_id=p.workspace_id AND m.user_id=p.user_id AND m.status='active' WHERE p.workspace_id=$1 AND p.project_id=$2 AND p.user_id=$3",
    [x.w, pid, uid],
  );
  if (!a.rowCount) return missing();
}
export async function event(x: Ctx, id: string, key: string) {
  await x.c.query(
    "INSERT INTO task_events(workspace_id,task_id,actor_user_id,event_type) VALUES ($1,$2,$3,$4)",
    [x.w, id, x.u, key],
  );
}
export function shape<T extends z.ZodRawShape>(s: T) {
  return z.object(s).strict();
}
