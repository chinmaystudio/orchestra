import { z } from "zod";
import {
  admin,
  elevated,
  manager,
  project,
  projectUser,
  shape,
  type Ctx,
} from "./access.js";
import {
  conflict,
  deny,
  digest,
  email,
  invalid,
  missing,
  ok,
  readJson,
  short,
  token,
  uuid,
  ymd,
} from "./common.js";
const EMP = `SELECT e.id,e.user_id AS "userId",e.employee_code AS "employeeCode",e.display_name AS "displayName",e.title,e.start_date::text AS "startDate",e.manager_id AS "managerId",e.active,h.department_id AS "departmentId",d.name AS "departmentName" FROM employees e LEFT JOIN employee_department_history h ON h.workspace_id=e.workspace_id AND h.employee_id=e.id AND h.starts_on<=current_date AND (h.ends_on IS NULL OR h.ends_on>current_date) LEFT JOIN departments d ON d.workspace_id=h.workspace_id AND d.id=h.department_id`;
const AG = `SELECT a.id,a.name,a.department_id AS "departmentId",a.supervisor_id AS "supervisorId",a.status,a.purpose,d.name AS "departmentName",v.model,v.version,v.daily_token_limit AS "dailyTokenLimit" FROM agents a JOIN departments d ON d.id=a.department_id AND d.workspace_id=a.workspace_id LEFT JOIN LATERAL(SELECT av.model,av.version,av.daily_token_limit FROM agent_versions av WHERE av.workspace_id=a.workspace_id AND av.agent_id=a.id ORDER BY av.version DESC LIMIT 1)v ON true`;
export async function directory(req: Request, parts: string[], x: Ctx) {
  const [area, id, sub] = parts,
    m = req.method,
    { c, w, u } = x;
  const one = parts.length === 1,
    two = parts.length === 2,
    three = parts.length === 3;
  if (area === "departments" && one) {
    if (m === "GET")
      return ok(
        (
          await c.query(
            'SELECT id,name,archived_at AS "archivedAt" FROM departments WHERE workspace_id=$1 ORDER BY name LIMIT 100',
            [w],
          )
        ).rows,
      );
    if (m === "POST") {
      admin(x);
      const b = await readJson(req, shape({ name: short }));
      return ok(
        (
          await c.query(
            "INSERT INTO departments(workspace_id,name) VALUES($1,$2) RETURNING id,name",
            [w, b.name],
          )
        ).rows[0],
        201,
      );
    }
  }
  if (area === "departments" && two && m === "PATCH") {
    admin(x);
    const b = await readJson(
      req,
      shape({ name: short.optional(), archived: z.boolean().optional() }),
    );
    if (!Object.keys(b).length) return invalid();
    const r = await c.query(
      'UPDATE departments SET name=coalesce($3,name),archived_at=CASE WHEN $4::boolean IS NULL THEN archived_at WHEN $4 THEN now() ELSE NULL END WHERE workspace_id=$1 AND id=$2 RETURNING id,name,archived_at AS "archivedAt"',
      [w, uuid.parse(id), b.name, b.archived],
    );
    return ok(r.rows[0] ?? missing());
  }
  if (area === "departments" && three && sub === "managers" && m === "POST") {
    admin(x);
    const b = await readJson(req, shape({ employeeId: uuid }));
    if (
      !(
        await c.query(
          "SELECT 1 FROM employee_department_history h JOIN employees e ON e.id=h.employee_id AND e.workspace_id=h.workspace_id WHERE h.workspace_id=$1 AND h.department_id=$2 AND h.employee_id=$3 AND e.active AND h.ends_on IS NULL",
          [w, uuid.parse(id), b.employeeId],
        )
      ).rowCount
    )
      return missing();
    await c.query(
      "INSERT INTO department_managers(workspace_id,department_id,employee_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [w, id, b.employeeId],
    );
    return ok({ assigned: true });
  }
  if (area === "employees" && one && m === "GET")
    return ok(
      (
        await c.query(
          EMP +
            " WHERE e.workspace_id=$1 ORDER BY e.display_name,e.id LIMIT 100",
          [w],
        )
      ).rows,
    );
  if (area === "employees" && two && m === "GET")
    return ok(
      (
        await c.query(EMP + " WHERE e.workspace_id=$1 AND e.id=$2", [
          w,
          uuid.parse(id),
        ])
      ).rows[0] ?? missing(),
    );
  if (area === "employees" && one && m === "POST") {
    admin(x);
    const b = await readJson(
      req,
      shape({
        displayName: short,
        employeeCode: short,
        title: short.optional(),
        departmentId: uuid.optional(),
        startDate: ymd.optional(),
        managerId: uuid.optional(),
        userId: uuid.optional(),
      }),
    );
    const e = (
      await c.query(
        "INSERT INTO employees(workspace_id,user_id,employee_code,display_name,title,start_date,manager_id) VALUES($1,$2,$3,$4,$5,coalesce($6::date,current_date),$7) RETURNING id",
        [
          w,
          b.userId,
          b.employeeCode,
          b.displayName,
          b.title ?? "",
          b.startDate,
          b.managerId,
        ],
      )
    ).rows[0];
    if (b.departmentId)
      await c.query(
        "INSERT INTO employee_department_history(workspace_id,employee_id,department_id,starts_on) VALUES($1,$2,$3,coalesce($4::date,current_date))",
        [w, e.id, b.departmentId, b.startDate],
      );
    return ok(
      (await c.query(EMP + " WHERE e.workspace_id=$1 AND e.id=$2", [w, e.id]))
        .rows[0],
      201,
    );
  }
  if (area === "employees" && two && m === "PATCH") {
    admin(x);
    const b = await readJson(
      req,
      shape({
        displayName: short.optional(),
        title: short.optional(),
        active: z.boolean().optional(),
      }),
    );
    if (!Object.keys(b).length) return invalid();
    if (
      b.active === false &&
      (
        await c.query(
          "SELECT 1 FROM task_assignments a JOIN tasks t ON t.id=a.task_id AND t.workspace_id=a.workspace_id WHERE a.workspace_id=$1 AND a.employee_id=$2 AND a.ended_at IS NULL AND t.status<>'done' LIMIT 1",
          [w, uuid.parse(id)],
        )
      ).rowCount
    )
      return conflict();
    const r = await c.query(
      "UPDATE employees SET display_name=coalesce($3,display_name),title=coalesce($4,title),active=coalesce($5,active) WHERE workspace_id=$1 AND id=$2 RETURNING id",
      [w, uuid.parse(id), b.displayName, b.title, b.active],
    );
    if (!r.rowCount) return missing();
    return ok(
      (await c.query(EMP + " WHERE e.workspace_id=$1 AND e.id=$2", [w, id]))
        .rows[0],
    );
  }
  if (area === "employees" && three && sub === "transfers" && m === "POST") {
    admin(x);
    const b = await readJson(
      req,
      shape({ departmentId: uuid, effectiveDate: ymd }),
    );
    if (
      !(
        await c.query(
          "SELECT id FROM employees WHERE workspace_id=$1 AND id=$2 FOR UPDATE",
          [w, uuid.parse(id)],
        )
      ).rowCount
    )
      return missing();
    const day = (await c.query("SELECT current_date::text AS today")).rows[0]
      .today;
    if (b.effectiveDate > day) return invalid();
    const prior = (
      await c.query(
        "SELECT id,starts_on::text AS day FROM employee_department_history WHERE workspace_id=$1 AND employee_id=$2 AND ends_on IS NULL FOR UPDATE",
        [w, id],
      )
    ).rows[0];
    if (prior && prior.day >= b.effectiveDate) return conflict();
    if (prior)
      await c.query(
        "UPDATE employee_department_history SET ends_on=$1 WHERE id=$2 AND workspace_id=$3",
        [b.effectiveDate, prior.id, w],
      );
    await c.query(
      "INSERT INTO employee_department_history(workspace_id,employee_id,department_id,starts_on) VALUES($1,$2,$3,$4)",
      [w, id, b.departmentId, b.effectiveDate],
    );
    return ok({ transferred: true });
  }
  if (area === "agents" && one && m === "GET")
    return ok(
      (
        await c.query(
          AG + " WHERE a.workspace_id=$1 ORDER BY a.name LIMIT 100",
          [w],
        )
      ).rows,
    );
  if (area === "agents" && two && m === "GET")
    return ok(
      (
        await c.query(AG + " WHERE a.workspace_id=$1 AND a.id=$2", [
          w,
          uuid.parse(id),
        ])
      ).rows[0] ?? missing(),
    );
  if (area === "agents" && one && m === "POST") {
    admin(x);
    const b = await readJson(
      req,
      shape({
        name: short,
        departmentId: uuid,
        supervisorId: uuid,
        purpose: z.string().min(1).max(1000),
        instructions: z.string().min(1).max(2000),
        model: z.enum([
          "@cf/mistralai/mistral-small-3.1-24b-instruct",
          "qwen3:8b",
          "z-ai/glm-5.3:free",
        ]),
        tools: z
          .array(
            z.enum([
              "read_project_context",
              "read_approved_sources",
              "propose_subtasks",
              "write_draft",
              "save_version",
              "request_review",
            ]),
          )
          .max(6),
        dailyTokenLimit: z.number().int().min(0).max(100000).default(0),
      }),
    );
    const a = (
      await c.query(
        "INSERT INTO agents(workspace_id,name,department_id,supervisor_id,purpose) VALUES($1,$2,$3,$4,$5) RETURNING id",
        [w, b.name, b.departmentId, b.supervisorId, b.purpose],
      )
    ).rows[0];
    const v = (
      await c.query(
        "INSERT INTO agent_versions(workspace_id,agent_id,version,instructions,model,daily_token_limit) VALUES($1,$2,1,$3,$4,$5) RETURNING id",
        [w, a.id, b.instructions, b.model, b.dailyTokenLimit],
      )
    ).rows[0];
    for (const tool of new Set(b.tools))
      await c.query(
        "INSERT INTO agent_tools(workspace_id,agent_version_id,tool_name) VALUES($1,$2,$3)",
        [w, v.id, tool],
      );
    return ok(
      (await c.query(AG + " WHERE a.workspace_id=$1 AND a.id=$2", [w, a.id]))
        .rows[0],
      201,
    );
  }
  if (area === "agents" && three && sub === "versions" && m === "GET") {
    admin(x);
    const rows = await c.query(
      'SELECT id,version,instructions,model,approval_policy AS "approvalPolicy",daily_token_limit AS "dailyTokenLimit",created_at AS "createdAt" FROM agent_versions WHERE workspace_id=$1 AND agent_id=$2 ORDER BY version DESC LIMIT 25',
      [w, uuid.parse(id)],
    );
    return ok(rows.rows);
  }
  if (area === "agents" && three && sub === "versions" && m === "POST") {
    admin(x);
    const b = await readJson(
      req,
      shape({
        expectedVersion: z.number().int().positive(),
        instructions: z.string().trim().min(1).max(2000),
        model: z.enum([
          "@cf/mistralai/mistral-small-3.1-24b-instruct",
          "qwen3:8b",
          "z-ai/glm-5.3:free",
        ]),
        dailyTokenLimit: z.number().int().min(0).max(100000),
        tools: z
          .array(
            z.enum([
              "read_project_context",
              "read_approved_sources",
              "propose_subtasks",
              "write_draft",
              "save_version",
              "request_review",
            ]),
          )
          .max(6),
        approvalPolicy: z
          .enum(["human_review", "internal_handoff"])
          .default("human_review"),
      }),
    );
    if (
      !(
        await c.query(
          "SELECT 1 FROM agents WHERE workspace_id=$1 AND id=$2 AND status<>'archived' FOR UPDATE",
          [w, uuid.parse(id)],
        )
      ).rowCount
    )
      return missing();
    const cur = (
      await c.query(
        "SELECT max(version) AS v FROM agent_versions WHERE workspace_id=$1 AND agent_id=$2",
        [w, id],
      )
    ).rows[0];
    if (cur.v !== b.expectedVersion) return conflict();
    const v = (
      await c.query(
        "INSERT INTO agent_versions(workspace_id,agent_id,version,instructions,model,approval_policy,daily_token_limit) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,version",
        [
          w,
          id,
          b.expectedVersion + 1,
          b.instructions,
          b.model,
          b.approvalPolicy,
          b.dailyTokenLimit,
        ],
      )
    ).rows[0];
    for (const tool of new Set(b.tools))
      await c.query(
        "INSERT INTO agent_tools(workspace_id,agent_version_id,tool_name) VALUES($1,$2,$3)",
        [w, v.id, tool],
      );
    return ok(v, 201);
  }
  if (area === "agents" && two && m === "PATCH") {
    admin(x);
    const b = await readJson(
      req,
      shape({
        name: short.optional(),
        status: z.enum(["active", "paused", "archived"]).optional(),
        purpose: z.string().trim().min(1).max(1000).optional(),
      }),
    );
    if (!Object.keys(b).length) return invalid();
    if (
      !(
        await c.query(
          "UPDATE agents SET name=coalesce($3,name),status=coalesce($4,status),purpose=coalesce($5,purpose) WHERE workspace_id=$1 AND id=$2",
          [w, uuid.parse(id), b.name, b.status, b.purpose],
        )
      ).rowCount
    )
      return missing();
    return ok(
      (await c.query(AG + " WHERE a.workspace_id=$1 AND a.id=$2", [w, id]))
        .rows[0],
    );
  }
  if (area === "projects" && one && m === "GET")
    return ok(
      (
        await c.query(
          `SELECT p.id,p.name,p.description,p.archived_at AS "archivedAt" FROM projects p WHERE p.workspace_id=$1 AND ($3 OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.workspace_id=p.workspace_id AND pm.user_id=$2)) ORDER BY p.name,p.id LIMIT 100`,
          [w, u, elevated(x)],
        )
      ).rows,
    );
  if (area === "projects" && one && m === "POST") {
    admin(x);
    const b = await readJson(
      req,
      shape({ name: short, description: z.string().max(2000).default("") }),
    );
    const p = (
      await c.query(
        "INSERT INTO projects(workspace_id,name,description,created_by) VALUES($1,$2,$3,$4) RETURNING id,name,description",
        [w, b.name, b.description, u],
      )
    ).rows[0];
    await c.query(
      "INSERT INTO project_members(workspace_id,project_id,user_id) VALUES($1,$2,$3)",
      [w, p.id, u],
    );
    return ok(p, 201);
  }
  if (area === "projects" && two && m === "GET")
    return ok(await project(x, id!));
  if (area === "projects" && two && m === "PATCH") {
    admin(x);
    await project(x, id!);
    const b = await readJson(
      req,
      shape({ name: short.optional(), archived: z.boolean().optional() }),
    );
    if (!Object.keys(b).length) return invalid();
    return ok(
      (
        await c.query(
          'UPDATE projects SET name=coalesce($3,name),archived_at=CASE WHEN $4::boolean IS NULL THEN archived_at WHEN $4 THEN now() ELSE NULL END WHERE workspace_id=$1 AND id=$2 RETURNING id,name,description,archived_at AS "archivedAt"',
          [w, id, b.name, b.archived],
        )
      ).rows[0],
    );
  }
  if (area === "projects" && three && sub === "team" && m === "GET") {
    await project(x, id!);
    return ok({
      employees: (
        await c.query(
          EMP +
            " JOIN project_members pm ON pm.workspace_id=e.workspace_id AND pm.user_id=e.user_id WHERE e.workspace_id=$1 AND pm.project_id=$2 ORDER BY e.display_name LIMIT 100",
          [w, id],
        )
      ).rows,
      agents: (
        await c.query(
          AG +
            " JOIN project_agents pa ON pa.workspace_id=a.workspace_id AND pa.agent_id=a.id WHERE a.workspace_id=$1 AND pa.project_id=$2 ORDER BY a.name LIMIT 100",
          [w, id],
        )
      ).rows,
    });
  }
  if (area === "projects" && three && sub === "members" && m === "POST") {
    admin(x);
    await project(x, id!, true);
    const b = await readJson(req, shape({ userId: uuid }));
    await c.query(
      "INSERT INTO project_members(workspace_id,project_id,user_id) SELECT $1,$2,user_id FROM memberships WHERE workspace_id=$1 AND user_id=$3 AND status='active' ON CONFLICT DO NOTHING",
      [w, id, b.userId],
    );
    await projectUser(x, id!, b.userId);
    return ok({ added: true });
  }
  if (area === "projects" && three && sub === "agents" && m === "POST") {
    admin(x);
    await project(x, id!, true);
    const b = await readJson(req, shape({ agentId: uuid }));
    await c.query(
      "INSERT INTO project_agents(workspace_id,project_id,agent_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [w, id, b.agentId],
    );
    return ok({ added: true });
  }
  if (area === "invitations" && one && m === "POST") {
    admin(x);
    const b = await readJson(
      req,
      shape({ email, role: z.enum(["employee", "manager", "admin"]) }),
    );
    if (b.role !== "employee") {
      if (b.role === "admin" && x.role !== "owner") return deny();
      await x.stepUp();
    }
    const raw = token();
    const r = (
      await c.query(
        "INSERT INTO invitations(workspace_id,email,role,token_hash,expires_at,created_by) VALUES($1,$2,$3,$4,now()+interval '24 hours',$5) RETURNING id,expires_at AS \"expiresAt\"",
        [w, b.email, b.role, digest(raw), u],
      )
    ).rows[0];
    return ok({ ...r, invitationToken: raw }, 201);
  }
  if (area === "invitations" && one && m === "GET") {
    admin(x);
    return ok(
      (
        await c.query(
          'SELECT id,email,role,expires_at AS "expiresAt",accepted_at AS "acceptedAt",revoked_at AS "revokedAt" FROM invitations WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100',
          [w],
        )
      ).rows,
    );
  }
  if (area === "invitations" && two && m === "DELETE") {
    admin(x);
    await c.query(
      "UPDATE invitations SET revoked_at=now() WHERE workspace_id=$1 AND id=$2 AND accepted_at IS NULL AND revoked_at IS NULL",
      [w, uuid.parse(id)],
    );
    return ok({ revoked: true });
  }
  if (area === "health" && one && m === "GET") {
    admin(x);
    return ok({ status: "ready", database: "connected" });
  }
  if (area === "exports" && two && id === "tasks" && m === "POST") {
    admin(x);
    await x.stepUp();
    const b = await readJson(req, shape({ projectId: uuid }));
    await project(x, b.projectId);
    const rows = (
      await c.query(
        "SELECT title,status,priority,due_date::text AS due FROM tasks WHERE workspace_id=$1 AND project_id=$2 ORDER BY created_at,id LIMIT 1001",
        [w, b.projectId],
      )
    ).rows;
    if (rows.length > 1000) return invalid();
    const cell = (value: unknown) => {
      let str = String(value ?? "");
      if (/^[=+@\-\t\r]/.test(str.trimStart()) || /^[\t\r]/.test(str))
        str = "'" + str;
      return '"' + str.replaceAll('"', '""') + '"';
    };
    const csv = [
      ["Task", "Status", "Priority", "Due"],
      ...rows.map((r) => [r.title, r.status, r.priority, r.due]),
    ]
      .map((row) => row.map(cell).join(","))
      .join("\r\n");
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="orchestra-tasks.csv"',
      },
    });
  }
  if (area === "memberships" && one && m === "GET") {
    admin(x);
    return ok(
      (
        await c.query(
          'SELECT m.user_id AS "userId",m.role,m.status,e.display_name AS "displayName" FROM memberships m LEFT JOIN employees e ON e.workspace_id=m.workspace_id AND e.user_id=m.user_id WHERE m.workspace_id=$1 ORDER BY m.created_at,m.id LIMIT 100',
          [w],
        )
      ).rows,
    );
  }
  if (area === "audit" && one && m === "GET") {
    admin(x);
    return ok(
      (
        await c.query(
          'SELECT id,event_type AS type,actor_user_id AS "actorUserId",created_at AS "createdAt" FROM audit_events WHERE workspace_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100',
          [w],
        )
      ).rows,
    );
  }
  if (area === "usage" && one && m === "GET") {
    admin(x);
    const rows = await c.query(
      "SELECT coalesce(sum(coalesce(l.settled_tokens,l.reserved_tokens)),0)::text AS used FROM usage_ledger l WHERE workspace_id=$1 AND usage_date=(now() AT TIME ZONE 'UTC')::date",
      [w],
    );
    const b = (
      await c.query(
        "SELECT daily_token_limit::text AS limit FROM workspace_budgets WHERE workspace_id=$1",
        [w],
      )
    ).rows[0];
    return ok({
      usedTokens: Number(rows.rows[0].used),
      dailyTokenLimit: Number(b?.limit ?? 0),
      day: new Date().toISOString().slice(0, 10),
    });
  }
  return undefined;
}
