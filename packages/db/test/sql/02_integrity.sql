BEGIN;
DO $$ DECLARE ws uuid:='10000000-0000-4000-8000-000000000001'; p uuid:='30000000-0000-4000-8000-000000000001'; u uuid:='20000000-0000-4000-8000-000000000001'; t uuid:='40000000-0000-4000-8000-000000000001'; e uuid:='50000000-0000-4000-8000-000000000001'; dep uuid:='60000000-0000-4000-8000-000000000001';BEGIN
 BEGIN INSERT INTO tasks(workspace_id,project_id,title,created_by) VALUES('10000000-0000-4000-8000-000000000002',p,'Cross scope','20000000-0000-4000-8000-000000000005');RAISE EXCEPTION 'cross scope accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN INSERT INTO task_assignments(workspace_id,task_id,assigned_by) VALUES(ws,t,u);RAISE EXCEPTION 'no assignee accepted';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN INSERT INTO task_assignments(workspace_id,task_id,assigned_by,employee_id) VALUES(ws,t,u,e);RAISE EXCEPTION 'two active assignments accepted';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN INSERT INTO employee_department_history(workspace_id,employee_id,department_id,starts_on,ends_on) VALUES(ws,e,dep,'2026-01-05','2026-02-05');RAISE EXCEPTION 'overlap accepted';EXCEPTION WHEN exclusion_violation THEN NULL;END;
 INSERT INTO task_dependencies(workspace_id,task_id,depends_on_id) VALUES(ws,t,'40000000-0000-4000-8000-000000000002');
 BEGIN INSERT INTO task_dependencies(workspace_id,task_id,depends_on_id) VALUES(ws,'40000000-0000-4000-8000-000000000002',t);RAISE EXCEPTION 'cyclic dependency accepted';EXCEPTION WHEN check_violation THEN NULL;END;
 UPDATE employees SET manager_id='50000000-0000-4000-8000-000000000002' WHERE id=e;
 BEGIN UPDATE employees SET manager_id=e WHERE id='50000000-0000-4000-8000-000000000002';RAISE EXCEPTION 'cyclic management accepted';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN UPDATE memberships SET status='suspended' WHERE workspace_id=ws AND user_id=u; SET CONSTRAINTS last_owner IMMEDIATE;RAISE EXCEPTION 'Removed last owner';EXCEPTION WHEN check_violation THEN NULL;END;
END $$;
ROLLBACK;