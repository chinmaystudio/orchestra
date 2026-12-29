import { randomUUID } from "node:crypto";
import { StartRun } from "@orchestra/contracts";
import { z } from "zod";
import {
  editTask,
  event,
  manager,
  project,
  projectUser,
  shape,
  task,
  type Ctx,
} from "./access.js";
import {
  conflict,
  deny,
  digest,
  invalid,
  missing,
  ok,
  readJson,
  short,
  uuid,
} from "./common.js";
const step = shape({
  agentId: uuid,
  instructions: z.string().trim().min(1).max(1500),
  requiresReview: z.boolean().default(true),
});
const states = ["queued", "running", "waiting_for_review"];
async function agentVersion(x: Ctx, pid: string, aid: string) {
  const r = await x.c.query(
    "SELECT v.id,v.agent_id FROM agent_versions v JOIN agents a ON a.id=v.agent_id AND a.workspace_id=v.workspace_id JOIN project_agents pa ON pa.agent_id=a.id AND pa.workspace_id=a.workspace_id WHERE a.workspace_id=$1 AND pa.project_id=$2 AND a.id=$3 AND a.status='active' ORDER BY v.version DESC LIMIT 1",
    [x.w, pid, aid],
  );
  return r.rows[0] ?? missing();
}
async function queue(x: Ctx, rid: string, stepId: string, op: string) {
  await x.c.query(
    "INSERT INTO jobs(workspace_id,run_id,step_id,operation_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [x.w, rid, stepId, op],
  );
}
export async function runs(req: Request, p: string[], x: Ctx) {
  const [a, id, s] = p,
    m = req.method,
    { c, w, u } = x;
  if (a === "projects" && p.length === 3 && s === "workflows" && m === "GET") {
    await project(x, id!);
    return ok(
      (
        await c.query(
          'SELECT id,name,project_id AS "projectId" FROM workflows WHERE workspace_id=$1 AND project_id=$2 ORDER BY name LIMIT 100',
          [w, id],
        )
      ).rows,
    );
  }
  if (a === "projects" && p.length === 3 && s === "workflows" && m === "POST") {
    await project(x, id!, true);
    if (!["owner", "admin"].includes(x.role)) return deny();
    const b = await readJson(
      req,
      shape({ name: short, steps: z.array(step).min(1).max(8) }),
    );
    const wf = (
      await c.query(
        "INSERT INTO workflows(workspace_id,project_id,name,created_by) VALUES($1,$2,$3,$4) RETURNING id,name",
        [w, id, b.name, u],
      )
    ).rows[0];
    for (let i = 0; i < b.steps.length; i++) {
      const st = b.steps[i]!,
        v = await agentVersion(x, id!, st.agentId);
      await c.query(
        "INSERT INTO workflow_steps(workspace_id,workflow_id,step_index,agent_version_id,instructions,requires_review) VALUES($1,$2,$3,$4,$5,$6)",
        [
          w,
          wf.id,
          i,
          v.id,
          st.instructions,
          st.requiresReview || i === b.steps.length - 1,
        ],
      );
    }
    return ok(wf, 201);
  }
  if (a === "agents" && p.length === 3 && s === "runs" && m === "GET") {
    const rows = await c.query(
      'SELECT id,task_id AS "taskId",project_id AS "projectId",status,created_at AS "createdAt",error_code AS "errorCode" FROM runs WHERE workspace_id=$1 AND agent_id=$2 AND can_read_project(workspace_id,project_id) ORDER BY created_at DESC,id DESC LIMIT 50',
      [w, uuid.parse(id)],
    );
    return ok(rows.rows);
  }
  if (a === "tasks" && p.length === 3 && s === "runs" && m === "GET") {
    await task(x, id!);
    return ok(
      (
        await c.query(
          'SELECT id,status,error_code AS "errorCode",created_at AS "createdAt" FROM runs WHERE workspace_id=$1 AND task_id=$2 ORDER BY created_at DESC LIMIT 50',
          [w, id],
        )
      ).rows,
    );
  }
  if (a === "tasks" && p.length === 3 && s === "runs" && m === "POST") {
    const t = await task(x, id!, true);
    await manager(x, t.departmentId);
    const b = await readJson(req, StartRun);
    const key = req.headers.get("idempotency-key");
    if (!key || !uuid.safeParse(key).success) return invalid();
    // A run is retriable only under the same identity, route, idempotency key and canonical validated payload.
    const route = "tasks/" + id + "/runs",
      hash = digest(JSON.stringify(b));
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      w + u + key,
    ]);
    const prev = (
      await c.query(
        "SELECT route,request_hash,response FROM idempotency_keys WHERE workspace_id=$1 AND user_id=$2 AND key=$3 AND route=$4",
        [w, u, key, route],
      )
    ).rows[0];
    if (prev) {
      if (prev.request_hash !== hash) return conflict();
      return ok(prev.response, 202);
    }
    if (!t.reviewerId) return invalid();
    await projectUser(x, t.projectId, t.reviewerId);
    await projectUser(x, t.projectId, u);
    const set = new Set(b.sourceIds);
    if (set.size !== b.sourceIds.length) return invalid();
    if (
      set.size &&
      (
        await c.query(
          "SELECT id FROM attachments WHERE workspace_id=$1 AND project_id=$2 AND approved_at IS NOT NULL AND id=ANY($3::uuid[])",
          [w, t.projectId, b.sourceIds],
        )
      ).rowCount !== set.size
    )
      return missing();
    const records = new Set(b.recordIds);
    if (records.size !== b.recordIds.length) return invalid();
    if (
      records.size &&
      (
        await c.query(
          "SELECT id FROM tasks WHERE workspace_id=$1 AND project_id=$2 AND id=ANY($3::uuid[]) AND can_read_project(workspace_id,project_id)",
          [w, t.projectId, b.recordIds],
        )
      ).rowCount !== records.size
    )
      return missing();
    const aid =
      b.agentId ?? (t.assignee?.type === "agent" ? t.assignee.id : null);
    let steps: {
      id: string | null;
      agent_version_id: string;
      agent_id: string;
    }[] = [];
    if (b.workflowId) {
      const rows = await c.query(
        "SELECT ws.id,ws.agent_version_id,av.agent_id,a.status FROM workflow_steps ws JOIN workflows f ON f.workspace_id=ws.workspace_id AND f.id=ws.workflow_id JOIN agent_versions av ON av.workspace_id=ws.workspace_id AND av.id=ws.agent_version_id JOIN agents a ON a.workspace_id=av.workspace_id AND a.id=av.agent_id WHERE f.workspace_id=$1 AND f.id=$2 AND f.project_id=$3 ORDER BY ws.step_index LIMIT 9",
        [w, b.workflowId, t.projectId],
      );
      if (!rows.rowCount || rows.rows.length > 8) return missing();
      for (const st of rows.rows) {
        if (st.status !== "active") return deny();
        await agentVersion(x, t.projectId, st.agent_id);
        steps.push({
          id: st.id,
          agent_version_id: st.agent_version_id,
          agent_id: st.agent_id,
        });
      }
    } else {
      if (!aid) return invalid();
      const v = await agentVersion(x, t.projectId, aid);
      steps = [{ id: null, agent_version_id: v.id, agent_id: v.agent_id }];
    }
    const first = steps[0]!;
    const r = (
      await c.query(
        "INSERT INTO runs(workspace_id,project_id,task_id,initiator_id,agent_id,agent_version_id,workflow_id,idempotency_key,input) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING id,status",
        [
          w,
          t.projectId,
          id,
          u,
          first.agent_id,
          first.agent_version_id,
          b.workflowId,
          key,
          JSON.stringify({
            brief: b.brief,
            sourceIds: b.sourceIds,
            recordIds: b.recordIds,
            proposeAssignments: b.proposeAssignments,
          }),
        ],
      )
    ).rows[0];
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i]!,
        op = randomUUID();
      const row = (
        await c.query(
          "INSERT INTO run_steps(workspace_id,run_id,workflow_step_id,agent_version_id,step_index,operation_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
          [w, r.id, st.id, st.agent_version_id, i, op],
        )
      ).rows[0];
      if (i === 0) await queue(x, r.id, row.id, op);
    }
    const response = { id: r.id, runId: r.id, status: r.status };
    await c.query(
      "INSERT INTO idempotency_keys(workspace_id,user_id,route,key,request_hash,response,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days')",
      [w, u, route, key, hash, response],
    );
    await event(x, id!, "run.queued");
    return ok(response, 202);
  }
  if (a === "runs" && id) {
    const r = (
      await c.query(
        'SELECT id,project_id AS "projectId",task_id AS "taskId",status,initiator_id AS "initiatorId",error_code AS "errorCode",created_at AS "createdAt" FROM runs WHERE workspace_id=$1 AND id=$2' +
          (m === "GET" ? "" : " FOR UPDATE"),
        [w, uuid.parse(id)],
      )
    ).rows[0];
    if (!r) return missing();
    const t = await task(x, r.taskId, m !== "GET");
    if (p.length === 2 && m === "GET") {
      const row = (
        await c.query(
          "SELECT state->'proposals' AS proposals,state->'handoffPlan' AS plan FROM checkpoints WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1",
          [w, id],
        )
      ).rows[0];
      return ok({
        ...r,
        proposals: row?.proposals ?? [],
        handoffPlan: row?.plan ?? null,
        steps: (
          await c.query(
            'SELECT id,step_index AS "stepIndex",iteration,status FROM run_steps WHERE workspace_id=$1 AND run_id=$2 ORDER BY step_index,iteration LIMIT 80',
            [w, id],
          )
        ).rows,
      });
    }
    if (r.initiatorId !== u) await manager(x, t.departmentId);
    if (p.length === 3 && s === "cancel" && m === "POST") {
      if (!states.includes(r.status)) return conflict();
      await c.query(
        "UPDATE runs SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND id=$2",
        [w, id],
      );
      await c.query(
        "UPDATE run_steps SET status='cancelled' WHERE workspace_id=$1 AND run_id=$2 AND status IN ('queued','running','waiting_for_review')",
        [w, id],
      );
      await c.query(
        "UPDATE jobs SET status='cancelled',lease_until=NULL,fence=fence+1 WHERE workspace_id=$1 AND run_id=$2 AND status IN ('queued','leased')",
        [w, id],
      );
      await event(x, t.id, "run.cancelled");
      return ok({ id, status: "cancelled" });
    }
    if (p.length === 3 && s === "retry" && m === "POST") {
      if (
        r.status !== "failed" ||
        !["provider_rate_limited", "provider_unavailable"].includes(r.errorCode)
      )
        return conflict();
      const st = (
        await c.query(
          "SELECT * FROM run_steps WHERE workspace_id=$1 AND run_id=$2 AND status='failed' ORDER BY step_index,iteration DESC LIMIT 1 FOR UPDATE",
          [w, id],
        )
      ).rows[0];
      if (!st || st.iteration >= 4) return conflict();
      const op = randomUUID(),
        next = (
          await c.query(
            "INSERT INTO run_steps(workspace_id,run_id,workflow_step_id,agent_version_id,step_index,operation_id,iteration) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
            [
              w,
              id,
              st.workflow_step_id,
              st.agent_version_id,
              st.step_index,
              op,
              st.iteration + 1,
            ],
          )
        ).rows[0];
      await queue(x, id, next.id, op);
      await c.query(
        "UPDATE runs SET status='queued',error_code=NULL,updated_at=now() WHERE workspace_id=$1 AND id=$2",
        [w, id],
      );
      return ok({ id, status: "queued" }, 202);
    }
  }
  if (a === "attachments" && id) {
    const d = (
      await c.query(
        "SELECT id,project_id,task_id,file_name,mime_type FROM attachments WHERE workspace_id=$1 AND id=$2",
        [w, uuid.parse(id)],
      )
    ).rows[0];
    if (!d) return missing();
    await project(x, d.project_id, m !== "GET");
    if (m === "GET" && p.length === 2) {
      const file = (
        await c.query(
          "SELECT content FROM attachments WHERE workspace_id=$1 AND id=$2",
          [w, id],
        )
      ).rows[0];
      return new Response(file.content, {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "content-disposition":
            "attachment; filename*=UTF-8''" + encodeURIComponent(d.file_name),
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    }
    if (p.length === 3 && s === "approve" && m === "POST") {
      const t = await task(x, d.task_id, true);
      await manager(x, t.departmentId);
      await c.query(
        "UPDATE attachments SET approved_at=now(),approved_by=$3 WHERE workspace_id=$1 AND id=$2",
        [w, id, u],
      );
      return ok({ id, approved: true });
    }
  }
  return undefined;
}
