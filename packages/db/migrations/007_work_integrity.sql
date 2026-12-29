CREATE FUNCTION reassign_task(task uuid,expected integer,employee uuid,agent uuid) RETURNS integer LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE t tasks%ROWTYPE; version_after integer;BEGIN
 IF num_nonnulls(employee,agent)>1 THEN RAISE EXCEPTION 'Choose one assignee' USING ERRCODE='23514';END IF;
 SELECT * INTO t FROM tasks WHERE id=task AND workspace_id=ctx_workspace() FOR UPDATE;
 IF NOT FOUND OR member_role(t.workspace_id) NOT IN('owner','admin','manager') THEN RAISE EXCEPTION 'Task unavailable' USING ERRCODE='42501';END IF;
 IF expected IS DISTINCT FROM t.version THEN RAISE EXCEPTION 'Version conflict' USING ERRCODE='40001'; END IF;
 IF employee IS NOT NULL AND NOT EXISTS(SELECT 1 FROM employees e WHERE e.workspace_id=t.workspace_id AND e.id=employee AND e.active) THEN RAISE EXCEPTION 'Employee unavailable' USING ERRCODE='23514'; END IF;
 IF agent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM agents a JOIN project_agents pa ON pa.workspace_id=a.workspace_id AND pa.agent_id=a.id WHERE a.workspace_id=t.workspace_id AND a.id=agent AND a.status='active' AND pa.project_id=t.project_id) THEN RAISE EXCEPTION 'Agent unavailable' USING ERRCODE='23514';END IF;
 UPDATE task_assignments SET ended_at=clock_timestamp() WHERE workspace_id=t.workspace_id AND task_id=t.id AND ended_at IS NULL;
 IF employee IS NOT NULL OR agent IS NOT NULL THEN INSERT INTO task_assignments(workspace_id,task_id,employee_id,agent_id,assigned_by) VALUES(t.workspace_id,t.id,employee,agent,ctx_user()); END IF;
 UPDATE tasks SET version=version+1,updated_at=now() WHERE id=t.id RETURNING version INTO version_after;
 INSERT INTO task_events(workspace_id,task_id,actor_user_id,event_type,payload) VALUES(t.workspace_id,t.id,ctx_user(),'assignment.changed',jsonb_build_object('version',version_after,'employeeId',employee,'agentId',agent));
 RETURN version_after;
END $$;
CREATE FUNCTION transfer_employee(emp uuid,new_department uuid,effective date) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w uuid:=ctx_workspace();BEGIN
 IF member_role(w) NOT IN('owner','admin') OR member_role(w) IS NULL THEN RAISE EXCEPTION 'Permission denied' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM employees WHERE id=emp AND workspace_id=w AND active FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM departments WHERE id=new_department AND workspace_id=w AND archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'Department unavailable' USING ERRCODE='22023'; END IF;
 UPDATE employee_department_history SET ends_on=effective WHERE workspace_id=w AND employee_id=emp AND ends_on IS NULL;
 INSERT INTO employee_department_history(workspace_id,employee_id,department_id,starts_on) VALUES(w,emp,new_department,effective);
 INSERT INTO audit_events(workspace_id,actor_user_id,event_type,details) VALUES(w,ctx_user(),'employee.transferred',jsonb_build_object('employeeId',emp,'departmentId',new_department,'effective',effective));
END $$;
CREATE FUNCTION invalidate_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 UPDATE reviews r SET status='superseded',decided_at=now() FROM deliverable_versions v WHERE r.workspace_id=NEW.workspace_id AND r.deliverable_version_id=v.id AND v.workspace_id=NEW.workspace_id AND v.deliverable_id=NEW.deliverable_id AND v.version<NEW.version AND r.status='pending';
 RETURN NEW;
END $$;
CREATE TRIGGER version_invalidates_review AFTER INSERT ON deliverable_versions FOR EACH ROW EXECUTE FUNCTION invalidate_review();
GRANT SELECT ON deliverable_versions TO orchestra_gate; GRANT SELECT,UPDATE ON reviews TO orchestra_gate;
GRANT CREATE ON SCHEMA public TO orchestra_gate; ALTER FUNCTION invalidate_review() OWNER TO orchestra_gate; REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION invalidate_review(),transfer_employee(uuid,uuid,date),reassign_task(uuid,integer,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION transfer_employee(uuid,uuid,date),reassign_task(uuid,integer,uuid,uuid) TO orchestra_app;