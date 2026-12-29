GRANT SELECT ON tasks,employee_department_history,department_managers TO orchestra_gate;
CREATE FUNCTION can_manage_department(w uuid,d uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT CASE member_role(w) WHEN 'owner' THEN true WHEN 'admin' THEN true WHEN 'manager' THEN EXISTS(SELECT FROM department_managers dm JOIN employees e ON (e.workspace_id,e.id)=(dm.workspace_id,dm.employee_id) JOIN employee_department_history h ON (h.workspace_id,h.employee_id,h.department_id)=(dm.workspace_id,dm.employee_id,dm.department_id) JOIN workspaces ws ON ws.id=w WHERE dm.workspace_id=w AND dm.department_id=d AND e.active AND e.user_id=ctx_user() AND h.starts_on<=(now() AT TIME ZONE ws.time_zone)::date AND (h.ends_on IS NULL OR h.ends_on>(now() AT TIME ZONE ws.time_zone)::date)) ELSE false END
$$;
CREATE FUNCTION can_manage_task(w uuid,t uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT FROM tasks x WHERE x.workspace_id=w AND x.id=t AND can_read_project(w,x.project_id) AND can_manage_department(w,x.department_id))
$$;
CREATE OR REPLACE FUNCTION can_edit_task(w uuid,t uuid,p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT can_read_project(w,p) AND (can_manage_task(w,t) OR EXISTS(SELECT FROM task_assignments a JOIN employees e ON (e.workspace_id,e.id)=(a.workspace_id,a.employee_id) WHERE a.workspace_id=w AND a.task_id=t AND a.ended_at IS NULL AND e.active AND e.user_id=ctx_user()))
$$;
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION can_manage_department(uuid,uuid) OWNER TO orchestra_gate;
ALTER FUNCTION can_manage_task(uuid,uuid) OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION can_manage_department(uuid,uuid),can_manage_task(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_manage_department(uuid,uuid),can_manage_task(uuid,uuid) TO orchestra_app;
ALTER POLICY user_create ON tasks WITH CHECK (created_by=ctx_user() AND can_read_project(workspace_id,project_id) AND can_manage_department(workspace_id,department_id));
ALTER POLICY user_update ON runs USING (can_read_project(workspace_id,project_id) AND (initiator_id=ctx_user() OR can_manage_task(workspace_id,task_id))) WITH CHECK(can_read_project(workspace_id,project_id) AND (initiator_id=ctx_user() OR can_manage_task(workspace_id,task_id)));
ALTER POLICY user_create ON runs WITH CHECK(initiator_id=ctx_user() AND can_edit_task(workspace_id,task_id,project_id));
ALTER POLICY user_create ON task_assignments WITH CHECK (can_manage_task(workspace_id,task_id) AND assigned_by=ctx_user());
ALTER POLICY user_update ON task_assignments USING (can_manage_task(workspace_id,task_id)) WITH CHECK(can_manage_task(workspace_id,task_id));
ALTER POLICY user_create ON task_dependencies WITH CHECK (can_manage_task(workspace_id,task_id));
ALTER POLICY user_update ON task_dependencies USING (can_manage_task(workspace_id,task_id)) WITH CHECK(can_manage_task(workspace_id,task_id));
ALTER POLICY user_delete ON task_dependencies USING (can_manage_task(workspace_id,task_id));
ALTER POLICY user_create ON task_collaborators WITH CHECK (can_manage_task(workspace_id,task_id));
ALTER POLICY user_update ON task_collaborators USING (can_manage_task(workspace_id,task_id)) WITH CHECK(can_manage_task(workspace_id,task_id));
ALTER POLICY user_delete ON task_collaborators USING (can_manage_task(workspace_id,task_id));
ALTER POLICY user_create ON project_members WITH CHECK (member_role(workspace_id) IN('owner','admin'));
ALTER POLICY user_update ON project_members USING (member_role(workspace_id) IN('owner','admin')) WITH CHECK(member_role(workspace_id) IN('owner','admin'));
ALTER POLICY user_delete ON project_members USING (member_role(workspace_id) IN('owner','admin'));
ALTER POLICY user_create ON project_agents WITH CHECK (member_role(workspace_id) IN('owner','admin'));
ALTER POLICY user_update ON project_agents USING (member_role(workspace_id) IN('owner','admin')) WITH CHECK(member_role(workspace_id) IN('owner','admin'));
ALTER POLICY user_delete ON project_agents USING (member_role(workspace_id) IN('owner','admin'));