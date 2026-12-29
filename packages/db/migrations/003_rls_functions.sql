CREATE FUNCTION ctx_user() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id',true),'')::uuid $$;
CREATE FUNCTION ctx_workspace() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.workspace_id',true),'')::uuid $$;
CREATE FUNCTION member_role(w uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT m.role FROM public.memberships m WHERE m.workspace_id=w AND w=public.ctx_workspace() AND m.user_id=public.ctx_user() AND m.status='active'
$$;
CREATE FUNCTION can_read_project(w uuid,p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT w=public.ctx_workspace() AND EXISTS (SELECT 1 FROM public.memberships m WHERE m.workspace_id=w AND m.user_id=public.ctx_user() AND m.status='active' AND
 (m.role IN ('owner','admin') OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.workspace_id=w AND pm.project_id=p AND pm.user_id=m.user_id)))
$$;
CREATE FUNCTION has_hr(w uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.memberships m WHERE m.workspace_id=w AND w=public.ctx_workspace() AND m.user_id=public.ctx_user() AND m.status='active' AND m.hr_access)
$$;
CREATE FUNCTION can_edit_task(w uuid,t uuid,p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.can_read_project(w,p) AND (public.member_role(w) IN ('owner','admin','manager') OR EXISTS(SELECT 1 FROM public.task_assignments a JOIN public.employees e ON a.workspace_id=e.workspace_id AND a.employee_id=e.id WHERE a.workspace_id=w AND a.task_id=t AND a.ended_at IS NULL AND e.active AND e.user_id=public.ctx_user()))
$$;
GRANT SELECT ON memberships,project_members,task_assignments,employees TO orchestra_gate;
GRANT SELECT,INSERT,UPDATE ON users,oauth_identities,oauth_transactions,sessions,passkeys,recovery_codes TO orchestra_auth;
GRANT DELETE ON oauth_transactions,sessions,passkeys,recovery_codes TO orchestra_auth;
GRANT INSERT(email,workspace_name,expires_at) ON owner_bootstraps TO orchestra_bootstrap;
GRANT SELECT,UPDATE ON owner_bootstraps TO orchestra_gate;
GRANT SELECT ON users TO orchestra_gate;
GRANT SELECT,INSERT ON workspaces,memberships TO orchestra_gate;
GRANT SELECT,UPDATE ON invitations TO orchestra_gate;
GRANT SELECT,UPDATE ON jobs,runs TO orchestra_gate;
GRANT SELECT ON run_steps,projects,agents,agent_versions TO orchestra_gate;
GRANT SELECT,INSERT,UPDATE ON workspace_budgets,usage_ledger TO orchestra_gate;
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION member_role(uuid) OWNER TO orchestra_gate;
ALTER FUNCTION can_read_project(uuid,uuid) OWNER TO orchestra_gate;
ALTER FUNCTION has_hr(uuid) OWNER TO orchestra_gate;
ALTER FUNCTION can_edit_task(uuid,uuid,uuid) OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION member_role(uuid),can_read_project(uuid,uuid),has_hr(uuid),can_edit_task(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION member_role(uuid),can_read_project(uuid,uuid),has_hr(uuid),can_edit_task(uuid,uuid,uuid) TO orchestra_app;