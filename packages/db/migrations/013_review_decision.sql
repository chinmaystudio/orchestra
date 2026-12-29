-- Dedicated narrow authorization boundary: a reviewer can decide an exact assigned
-- version without receiving general task, run, or job editing privileges.
GRANT SELECT,UPDATE ON tasks,run_steps TO orchestra_gate;
GRANT SELECT ON checkpoints,task_dependencies TO orchestra_gate;
GRANT INSERT ON jobs,task_events,run_steps TO orchestra_gate;
CREATE FUNCTION decide_review(version_id uuid,review_id uuid,decision text,note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 w uuid:=ctx_workspace(); u uuid:=ctx_user(); did uuid; tid uuid; pid uuid; ver integer; latest integer;
 actual reviews%ROWTYPE; r runs%ROWTYPE; step run_steps%ROWTYPE; ck checkpoints%ROWTYPE; next_step run_steps%ROWTYPE;
 finished boolean; outstanding boolean; new_step uuid; op text; frozen_role text;
BEGIN
 IF decision IS NULL OR decision NOT IN ('approved','changes_requested','rejected') OR (decision='changes_requested' AND nullif(trim(note),'') IS NULL) OR length(note)>2000 THEN RAISE EXCEPTION 'Invalid decision' USING ERRCODE='22023'; END IF;
 SELECT m.role INTO frozen_role FROM memberships m WHERE m.workspace_id=w AND m.user_id=u AND m.status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review unavailable' USING ERRCODE='42501';END IF;
 -- First determine only whether this reviewer is assigned. Avoid disclosing other reviews.
 SELECT v.deliverable_id,v.version INTO did,ver FROM reviews rv JOIN deliverable_versions v ON (v.workspace_id,v.id)=(rv.workspace_id,rv.deliverable_version_id) WHERE rv.workspace_id=w AND rv.id=review_id AND rv.reviewer_id=u AND rv.deliverable_version_id=version_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review unavailable' USING ERRCODE='42501';END IF;
 SELECT d.task_id INTO tid FROM deliverables d WHERE d.workspace_id=w AND d.id=did FOR UPDATE;
 SELECT task.project_id INTO pid FROM tasks task WHERE task.workspace_id=w AND task.id=tid FOR UPDATE;
 PERFORM 1 FROM projects p JOIN project_members pm ON (pm.workspace_id,pm.project_id)=(p.workspace_id,p.id) WHERE p.workspace_id=w AND p.id=pid AND p.archived_at IS NULL AND pm.user_id=u FOR SHARE OF p,pm;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review unavailable' USING ERRCODE='42501';END IF;
 SELECT * INTO actual FROM reviews rv WHERE rv.workspace_id=w AND rv.id=review_id AND rv.reviewer_id=u AND rv.deliverable_version_id=version_id FOR UPDATE;
 SELECT max(v.version) INTO latest FROM deliverable_versions v WHERE v.workspace_id=w AND v.deliverable_id=did;
 IF actual.status IS DISTINCT FROM 'pending' OR latest IS DISTINCT FROM ver THEN RAISE EXCEPTION 'Review version conflict' USING ERRCODE='40001'; END IF;
 finished:=decision='approved';
 SELECT * INTO ck FROM checkpoints c WHERE c.workspace_id=w AND c.deliverable_version_id=version_id;
 IF FOUND THEN
   SELECT * INTO r FROM runs ru WHERE ru.workspace_id=w AND ru.id=ck.run_id AND ru.project_id=pid AND ru.task_id=tid FOR UPDATE;
   SELECT * INTO step FROM run_steps st WHERE st.workspace_id=w AND st.run_id=ck.run_id AND st.id=ck.step_id FOR UPDATE;
   IF r.status IS DISTINCT FROM 'waiting_for_review' OR step.status IS DISTINCT FROM 'waiting_for_review' THEN RAISE EXCEPTION 'Run no longer awaiting review' USING ERRCODE='40001';END IF;
   IF decision='approved' THEN
     UPDATE run_steps SET status='complete' WHERE workspace_id=w AND id=step.id;
     SELECT * INTO next_step FROM run_steps st WHERE st.workspace_id=w AND st.run_id=r.id AND st.step_index>step.step_index AND st.status='queued' ORDER BY st.step_index,st.iteration DESC LIMIT 1 FOR UPDATE;
     IF FOUND THEN
       INSERT INTO jobs(workspace_id,run_id,step_id,operation_id) VALUES(w,r.id,next_step.id,next_step.operation_id) ON CONFLICT(workspace_id,operation_id) DO NOTHING;
       UPDATE runs SET status='queued',updated_at=now() WHERE id=r.id;finished:=false;
     ELSE UPDATE runs SET status='complete',updated_at=now() WHERE id=r.id;
     END IF;
   ELSIF decision='changes_requested' THEN
     IF step.iteration>=4 THEN RAISE EXCEPTION 'Revision limit reached' USING ERRCODE='40001';END IF;
     op:=gen_random_uuid()::text;
     INSERT INTO run_steps(workspace_id,run_id,workflow_step_id,agent_version_id,step_index,iteration,operation_id) VALUES(w,r.id,step.workflow_step_id,step.agent_version_id,step.step_index,step.iteration+1,op) RETURNING id INTO new_step;
     UPDATE run_steps SET status='complete' WHERE workspace_id=w AND id=step.id;
     UPDATE runs SET status='queued',input=jsonb_set(input,'{revisionNote}',to_jsonb(note)),updated_at=now() WHERE workspace_id=w AND id=r.id;
     INSERT INTO jobs(workspace_id,run_id,step_id,operation_id) VALUES(w,r.id,new_step,op);
   ELSE
     UPDATE runs SET status='failed',error_code='review_rejected',updated_at=now() WHERE workspace_id=w AND id=r.id;
     UPDATE run_steps SET status='cancelled' WHERE workspace_id=w AND run_id=r.id AND status IN('queued','waiting_for_review');
   END IF;
 END IF;
 UPDATE reviews SET status=decision,decision_note=note,decided_at=now() WHERE workspace_id=w AND id=review_id;
 SELECT EXISTS(SELECT FROM reviews rv JOIN deliverable_versions v ON (v.workspace_id,v.id)=(rv.workspace_id,rv.deliverable_version_id) JOIN deliverables d ON (d.workspace_id,d.id)=(v.workspace_id,v.deliverable_id) WHERE rv.workspace_id=w AND d.task_id=tid AND rv.status='pending') INTO outstanding;
 IF outstanding OR EXISTS(SELECT FROM runs rr WHERE rr.workspace_id=w AND rr.task_id=tid AND rr.status IN('queued','running','waiting_for_review')) THEN finished:=false;END IF;
 IF finished AND EXISTS(SELECT 1 FROM task_dependencies dep JOIN tasks blocked ON(blocked.workspace_id,blocked.id)=(dep.workspace_id,dep.depends_on_id) WHERE dep.workspace_id=w AND dep.task_id=tid AND blocked.status<>'done') THEN RAISE EXCEPTION 'Unfinished dependency' USING ERRCODE='40001';END IF;
 UPDATE tasks SET status=CASE WHEN finished THEN 'done' WHEN outstanding THEN 'in_review' ELSE 'in_progress' END,version=version+1,updated_at=now() WHERE workspace_id=w AND id=tid;
 INSERT INTO task_events(workspace_id,task_id,actor_user_id,event_type,payload) VALUES(w,tid,u,'review.'||decision,jsonb_build_object('reviewId',review_id,'versionId',version_id));
END $$;
GRANT CREATE ON SCHEMA public TO orchestra_gate; ALTER FUNCTION decide_review(uuid,uuid,text,text) OWNER TO orchestra_gate; REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION decide_review(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION decide_review(uuid,uuid,text,text) TO orchestra_app;
-- Only the validated routine can apply a decision as the runtime principal.
REVOKE UPDATE,DELETE ON reviews FROM orchestra_app;