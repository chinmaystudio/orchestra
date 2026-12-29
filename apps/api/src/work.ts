import { z } from "zod";
import { once } from "./idempotency.js";
import {
  CreateTask,
  UpdateTask,
  Assignment,
  Comment,
} from "@orchestra/contracts";
import {
  elevated,
  editTask,
  event,
  manager,
  page,
  project,
  projectUser,
  shape,
  task,
  taskSQL,
  type Ctx,
} from "./access.js";
import {
  bodyText,
  conflict,
  deny,
  invalid,
  missing,
  ok,
  readJson,
  short,
  uuid,
  ymd,
} from "./common.js";
const priority = z.enum(["low", "normal", "high", "urgent"]),
  state = z.enum(["todo", "in_progress", "blocked", "in_review", "done"]);
async function assignee(
  x: Ctx,
  taskId: string,
  pid: string,
  eid: string | undefined,
  aid: string | undefined,
) {
  if (eid && aid) return invalid();
  const { w, u, c } = x;
  if (eid) {
    const e = (
      await c.query(
        "SELECT user_id FROM employees WHERE workspace_id=$1 AND id=$2 AND active",
        [w, eid],
      )
    ).rows[0];
    if (!e?.user_id) return missing();
    await projectUser(x, pid, e.user_id);
  }
  if (aid) {
    if (
      !(
        await c.query(
          "SELECT 1 FROM project_agents pa JOIN agents a ON a.workspace_id=pa.workspace_id AND a.id=pa.agent_id WHERE pa.workspace_id=$1 AND pa.project_id=$2 AND pa.agent_id=$3 AND a.status='active'",
          [w, pid, aid],
        )
      ).rowCount
    )
      return missing();
  }
  await c.query(
    "UPDATE task_assignments SET ended_at=now() WHERE workspace_id=$1 AND task_id=$2 AND ended_at IS NULL",
    [w, taskId],
  );
  if (eid || aid)
    await c.query(
      "INSERT INTO task_assignments(workspace_id,task_id,employee_id,agent_id,assigned_by) VALUES($1,$2,$3,$4,$5)",
      [w, taskId, eid, aid, u],
    );
}
export async function work(req: Request, parts: string[], x: Ctx) {
  const [a, id, sub] = parts,
    m = req.method,
    { w, u, c } = x,
    url = new URL(req.url);
  const one = parts.length === 1,
    two = parts.length === 2,
    three = parts.length === 3;
  const projectList = a === "projects" && three && sub === "tasks";
  if (
    m === "GET" &&
    (projectList || (one && ["search", "my-work", "calendar"].includes(a!)))
  ) {
    const { n, after } = page(url);
    if (projectList) await project(x, id!);
    const q = url.searchParams.get("q")?.trim() || "";
    if (q.length > 160) return invalid();
    let where =
      "t.workspace_id=$1 AND ($3 OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.workspace_id=t.workspace_id AND pm.project_id=t.project_id AND pm.user_id=$2)) AND ($4::uuid IS NULL OR t.id>$4)";
    const vals: unknown[] = [w, u, elevated(x), after];
    if (projectList) {
      vals.push(id);
      where += " AND t.project_id=$" + vals.length;
    }
    if (a === "my-work")
      where += " AND (e.user_id=$2 OR t.reviewer_id=$2) AND t.status<>'done'";
    if (a === "calendar") where += " AND t.due_date IS NOT NULL";
    if (a === "search") {
      if (!q) return ok([]);
      vals.push(q);
      where +=
        " AND to_tsvector('simple',t.title||' '||t.description) @@ plainto_tsquery('simple',$" +
        vals.length +
        ")";
    }
    const filter = url.searchParams.get("status");
    if (filter) {
      vals.push(state.parse(filter));
      where += " AND t.status=$" + vals.length;
    }
    vals.push(n + 1);
    const rows = (
      await c.query(
        taskSQL + " WHERE " + where + " ORDER BY t.id LIMIT $" + vals.length,
        vals,
      )
    ).rows;
    return ok(rows.slice(0, n), 200, {
      nextCursor: rows.length > n ? rows[n - 1]?.id : null,
    });
  }
  if (projectList && m === "POST") {
    await project(x, id!, true);
    const b = await readJson(req, CreateTask);
    await manager(x, b.departmentId ?? null);
    if (b.reviewerId) await projectUser(x, id!, b.reviewerId);
    const created = await once(
      x,
      req,
      "projects/" + id + "/tasks",
      b,
      async () => {
        const r = (
          await c.query(
            "INSERT INTO tasks(workspace_id,project_id,department_id,parent_id,reviewer_id,title,description,priority,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
            [
              w,
              id,
              b.departmentId,
              b.parentId,
              b.reviewerId,
              b.title,
              b.description,
              b.priority,
              b.dueDate,
              u,
            ],
          )
        ).rows[0];
        await assignee(x, r.id, id!, b.assigneeEmployeeId, b.assigneeAgentId);
        await event(x, r.id, "task.created");
        return { id: r.id };
      },
    );
    return ok(await task(x, created.id), 201);
  }
  if (a === "projects" && three && sub === "activity" && m === "GET") {
    await project(x, id!);
    return ok(
      (
        await c.query(
          'SELECT e.id,e.task_id AS "taskId",t.title,e.event_type AS type,e.created_at AS "createdAt" FROM task_events e JOIN tasks t ON e.task_id=t.id AND e.workspace_id=t.workspace_id WHERE e.workspace_id=$1 AND t.project_id=$2 ORDER BY e.created_at DESC,e.id DESC LIMIT 100',
          [w, id],
        )
      ).rows,
    );
  }
  if (a !== "tasks" || !id) return undefined;
  const t = await task(x, id, m !== "GET");
  if (two && m === "GET") return ok(t);
  if (two && m === "PATCH") {
    const b = await readJson(req, UpdateTask);
    if (Object.keys(b).length < 2) return invalid();
    await editTask(x, t);
    if (b.expectedVersion !== t.version) return conflict();
    if (["priority", "reviewerId", "dueDate"].some((k) => k in b))
      await manager(x, t.departmentId);
    if (b.reviewerId) await projectUser(x, t.projectId, b.reviewerId);
    if ("reviewerId" in b && t.reviewerId) return deny();
    if (b.status === "done") {
      if (t.reviewerId || t.status === "in_review") return deny();
      if (
        (
          await c.query(
            "SELECT 1 FROM task_dependencies d JOIN tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_id WHERE d.workspace_id=$1 AND d.task_id=$2 AND p.status<>'done' LIMIT 1",
            [w, id],
          )
        ).rowCount
      )
        return conflict();
      if (
        (
          await c.query(
            "SELECT 1 FROM runs WHERE workspace_id=$1 AND task_id=$2 LIMIT 1",
            [w, id],
          )
        ).rowCount
      )
        return deny();
    }
    if (b.status === "in_review" || t.status === "in_review") return deny();
    await c.query(
      "UPDATE tasks SET title=coalesce($3,title),description=coalesce($4,description),priority=coalesce($5,priority),status=coalesce($6,status),due_date=CASE WHEN $7 THEN $8::date ELSE due_date END,reviewer_id=CASE WHEN $9 THEN $10::uuid ELSE reviewer_id END,version=version+1,updated_at=now() WHERE workspace_id=$1 AND id=$2",
      [
        w,
        id,
        b.title,
        b.description,
        b.priority,
        b.status,
        "dueDate" in b,
        b.dueDate,
        "reviewerId" in b,
        b.reviewerId,
      ],
    );
    await event(x, id, "task.updated");
    return ok(await task(x, id));
  }
  if (three && sub === "assignments" && m === "POST") {
    await manager(x, t.departmentId);
    const b = await readJson(req, Assignment);
    if (t.version !== b.expectedVersion) return conflict();
    await assignee(x, id, t.projectId, b.employeeId, b.agentId);
    await c.query(
      "UPDATE tasks SET version=version+1,updated_at=now() WHERE workspace_id=$1 AND id=$2",
      [w, id],
    );
    await event(x, id, "task.assigned");
    return ok(await task(x, id));
  }
  if (three && sub === "dependencies" && m === "POST") {
    await manager(x, t.departmentId);
    const b = await readJson(
      req,
      shape({
        dependsOnId: uuid,
        expectedVersion: z.number().int().positive(),
      }),
    );
    if (t.version !== b.expectedVersion) return conflict();
    const dep = await task(x, b.dependsOnId);
    if (dep.projectId !== t.projectId) return missing();
    await c.query(
      "INSERT INTO task_dependencies(workspace_id,task_id,depends_on_id) VALUES($1,$2,$3)",
      [w, id, b.dependsOnId],
    );
    await c.query(
      "UPDATE tasks SET version=version+1,updated_at=now() WHERE workspace_id=$1 AND id=$2",
      [w, id],
    );
    await event(x, id, "task.dependency_added");
    return ok(await task(x, id));
  }
  if (three && sub === "messages" && m === "GET")
    return ok(
      (
        await c.query(
          `SELECT m.id,m.body AS content,m.author_user_id AS "authorUserId",m.author_agent_id AS "authorAgentId",m.created_at AS "createdAt" FROM messages m JOIN threads h ON h.id=m.thread_id AND h.workspace_id=m.workspace_id WHERE m.workspace_id=$1 AND h.task_id=$2 ORDER BY m.created_at DESC,m.id DESC LIMIT 100`,
          [w, id],
        )
      ).rows.reverse(),
    );
  if (three && sub === "messages" && m === "POST") {
    const b = await readJson(req, Comment);
    const msg = await once(x, req, "tasks/" + id + "/messages", b, async () => {
      await c.query(
        "INSERT INTO threads(workspace_id,task_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [w, id],
      );
      const row = (
        await c.query(
          'INSERT INTO messages(workspace_id,thread_id,author_user_id,body) SELECT $1,id,$3,$4 FROM threads WHERE workspace_id=$1 AND task_id=$2 RETURNING id,body AS content,author_user_id AS "authorUserId",created_at AS "createdAt"',
          [w, id, u, b.content],
        )
      ).rows[0];
      await event(x, id, "task.comment_added");
      return row;
    });
    return ok(msg, 201);
  }
  if (three && sub === "attachments" && m === "GET")
    return ok(
      (
        await c.query(
          'SELECT id,file_name AS filename,mime_type AS "mimeType",created_at AS "createdAt",approved_at AS "approvedAt" FROM attachments WHERE workspace_id=$1 AND task_id=$2 ORDER BY created_at DESC LIMIT 100',
          [w, id],
        )
      ).rows,
    );
  if (three && sub === "attachments" && m === "POST") {
    const b = await readJson(
      req,
      shape({
        filename: z.string().regex(/^[\p{L}\p{N} _.-]{1,110}\.(?:md|txt)$/iu),
        content: z.string().min(1).max(262144),
      }),
    );
    if (
      Buffer.byteLength(b.content) > 262144 ||
      Array.from(b.content).some((ch) => {
        const n = ch.codePointAt(0)!;
        return (
          n === 127 ||
          (n >= 128 && n <= 159) ||
          (n < 32 && ![9, 10, 13].includes(n)) ||
          (n >= 0xd800 && n <= 0xdfff)
        );
      }) ||
      b.filename.startsWith(".")
    )
      return invalid();
    const row = (
      await c.query(
        'INSERT INTO attachments(workspace_id,project_id,task_id,uploaded_by,file_name,mime_type,content) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,file_name AS filename,approved_at AS "approvedAt"',
        [
          w,
          t.projectId,
          id,
          u,
          b.filename,
          b.filename.toLowerCase().endsWith(".md")
            ? "text/markdown"
            : "text/plain",
          b.content,
        ],
      )
    ).rows[0];
    await event(x, id, "task.source_uploaded");
    return ok(row, 201);
  }
  if (three && sub === "deliverables" && m === "GET")
    return ok(
      (
        await c.query(
          'SELECT d.id,d.title,v.id AS "versionId",v.version,v.body,v.source_refs AS "sourceRefs",v.created_at AS "createdAt" FROM deliverables d JOIN deliverable_versions v ON v.workspace_id=d.workspace_id AND v.deliverable_id=d.id WHERE d.workspace_id=$1 AND d.task_id=$2 ORDER BY v.created_at DESC,v.id DESC LIMIT 100',
          [w, id],
        )
      ).rows,
    );
  return undefined;
}
