BEGIN;
UPDATE memberships SET role='manager' WHERE user_id='20000000-0000-4000-8000-000000000002' AND workspace_id='10000000-0000-4000-8000-000000000001';
INSERT INTO department_managers(workspace_id,employee_id,department_id) VALUES('10000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000002');
SET LOCAL ROLE orchestra_app;
SELECT set_config('app.workspace_id','10000000-0000-4000-8000-000000000001',true),set_config('app.user_id','20000000-0000-4000-8000-000000000002',true);
DO $$ DECLARE n int; BEGIN
 IF NOT can_manage_department(ctx_workspace(),'60000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'Manager lost own department';END IF;
 UPDATE tasks SET description='In scope' WHERE id='40000000-0000-4000-8000-000000000006';GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Manager cannot update in-scope task';END IF;
 UPDATE tasks SET description='Other department' WHERE id='40000000-0000-4000-8000-000000000001';GET DIAGNOSTICS n=ROW_COUNT;IF n<>0 THEN RAISE EXCEPTION 'Manager changed out-of-department task';END IF;
 UPDATE task_assignments SET ended_at=clock_timestamp() WHERE task_id='40000000-0000-4000-8000-000000000001' AND ended_at IS NULL;GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Manager changed another department assignment';END IF;
END $$;
RESET ROLE;UPDATE employee_department_history SET ends_on=current_date WHERE employee_id='50000000-0000-4000-8000-000000000001' AND ends_on IS NULL;
SET LOCAL ROLE orchestra_app;
DO $$BEGIN IF can_manage_department(ctx_workspace(),'60000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'Stale department-manager grant survived a transfer';END IF;END $$;
ROLLBACK;