BEGIN;
SET LOCAL ROLE orchestra_app;
SELECT set_config('app.workspace_id','10000000-0000-4000-8000-000000000001',true),set_config('app.user_id','20000000-0000-4000-8000-000000000001',true);
DO $$DECLARE d uuid;v1 uuid;v2 uuid;rv uuid;task uuid:='40000000-0000-4000-8000-000000000001';BEGIN
 INSERT INTO deliverables(workspace_id,task_id,title) VALUES(ctx_workspace(),task,'Synthetic draft') RETURNING id INTO d;
 INSERT INTO deliverable_versions(workspace_id,deliverable_id,version,body) VALUES(ctx_workspace(),d,1,'Synthetic v1') RETURNING id INTO v1;
 INSERT INTO reviews(workspace_id,deliverable_version_id,reviewer_id,requested_by) VALUES(ctx_workspace(),v1,ctx_user(),ctx_user()) RETURNING id INTO rv;
 UPDATE tasks SET reviewer_id=ctx_user() WHERE id=task;
 BEGIN UPDATE tasks SET status='done' WHERE id=task;RAISE EXCEPTION 'Unapproved version allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 INSERT INTO deliverable_versions(workspace_id,deliverable_id,version,body) VALUES(ctx_workspace(),d,2,'Synthetic v2') RETURNING id INTO v2;
 IF NOT EXISTS(SELECT 1 FROM reviews WHERE id=rv AND status='superseded') THEN RAISE EXCEPTION 'Old review still pending';END IF;
 BEGIN INSERT INTO reviews(workspace_id,deliverable_version_id,reviewer_id,requested_by) VALUES(ctx_workspace(),v1,ctx_user(),ctx_user());RAISE EXCEPTION 'Obsolete version accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 INSERT INTO reviews(workspace_id,deliverable_version_id,reviewer_id,requested_by) VALUES(ctx_workspace(),v2,ctx_user(),ctx_user()) RETURNING id INTO rv;
 PERFORM decide_review(v2,rv,'approved',NULL);
 UPDATE tasks SET status='done' WHERE id=task;
 BEGIN PERFORM decide_review(v2,rv,'rejected','Changed mind');RAISE EXCEPTION 'Decision overwritten';EXCEPTION WHEN serialization_failure THEN NULL;END;
END $$;ROLLBACK;