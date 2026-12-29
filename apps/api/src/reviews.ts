import { ReviewDecision, ReviewRequest } from "@orchestra/contracts";
import { event, manager, projectUser, task, type Ctx } from "./access.js";
import { conflict, invalid, missing, ok, readJson, uuid } from "./common.js";

export async function reviews(req: Request, p: string[], x: Ctx) {
  const [area, id, sub] = p,
    { w, u, c } = x,
    m = req.method;
  if (area === "reviews" && p.length === 1 && m === "GET") {
    const rows = await c.query(
      `SELECT r.id,r.status,r.deliverable_version_id AS "versionId",r.reviewer_id AS "reviewerId",r.created_at AS "createdAt",t.id AS "taskId",t.title,t.project_id AS "projectId" FROM reviews r JOIN deliverable_versions v ON v.id=r.deliverable_version_id AND v.workspace_id=r.workspace_id JOIN deliverables d ON d.id=v.deliverable_id AND d.workspace_id=v.workspace_id JOIN tasks t ON t.id=d.task_id AND t.workspace_id=d.workspace_id WHERE r.workspace_id=$1 AND r.reviewer_id=$2 AND can_read_project($1,t.project_id) ORDER BY r.created_at DESC LIMIT 100`,
      [w, u],
    );
    return ok(rows.rows);
  }
  if (
    area === "deliverable-versions" &&
    p.length === 3 &&
    sub === "reviews" &&
    m === "POST"
  ) {
    const b = await readJson(req, ReviewRequest);
    const d = (
      await c.query(
        "SELECT d.id,d.task_id,v.version FROM deliverable_versions v JOIN deliverables d ON d.workspace_id=v.workspace_id AND d.id=v.deliverable_id WHERE v.workspace_id=$1 AND v.id=$2 FOR UPDATE OF d",
        [w, uuid.parse(id)],
      )
    ).rows[0];
    if (!d) return missing();
    const t = await task(x, d.task_id, true);
    await manager(x, t.departmentId);
    const reviewer = b.reviewerId ?? t.reviewerId;
    if (!reviewer) return invalid();
    await projectUser(x, t.projectId, reviewer);
    const v = (
      await c.query(
        "SELECT MAX(version) AS n FROM deliverable_versions WHERE workspace_id=$1 AND deliverable_id=$2",
        [w, d.id],
      )
    ).rows[0];
    if (v.n !== d.version) return conflict();
    const rr = await c.query(
      'INSERT INTO reviews(workspace_id,deliverable_version_id,reviewer_id,requested_by) VALUES($1,$2,$3,$4) RETURNING id,status,deliverable_version_id AS "versionId"',
      [w, id, reviewer, u],
    );
    await c.query(
      "UPDATE tasks SET status='in_review',version=version+1,updated_at=now() WHERE workspace_id=$1 AND id=$2",
      [w, d.task_id],
    );
    await event(x, t.id, "review.requested");
    return ok(rr.rows[0], 201);
  }
  if (
    area === "reviews" &&
    p.length === 3 &&
    sub === "decision" &&
    m === "POST"
  ) {
    const b = await readJson(req, ReviewDecision),
      reviewId = uuid.parse(id);
    if (b.decision === "changes_requested" && !b.note) return invalid();
    // This sole decision capability separately authenticates the current workspace,user,project and designated reviewer.
    // It locks the exact output/review and next run step and commits a single atomic state transition.
    await c.query(
      "SELECT public.decide_review($1::uuid,$2::uuid,$3::text,$4::text)",
      [b.versionId, reviewId, b.decision, b.note],
    );
    return ok({ id: reviewId, status: b.decision, versionId: b.versionId });
  }
  return undefined;
}
