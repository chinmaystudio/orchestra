ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON agents TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON agents TO orchestra_app;
CREATE POLICY user_read ON agents FOR SELECT TO orchestra_app USING (member_role(workspace_id) IS NOT NULL);
GRANT INSERT ON agents TO orchestra_app;
CREATE POLICY user_create ON agents FOR INSERT TO orchestra_app WITH CHECK (member_role(workspace_id) IN ('owner','admin'));
GRANT UPDATE ON agents TO orchestra_app;
CREATE POLICY user_update ON agents FOR UPDATE TO orchestra_app USING (member_role(workspace_id) IN ('owner','admin')) WITH CHECK (member_role(workspace_id) IN ('owner','admin'));

ALTER TABLE agent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON agent_versions TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON agent_versions TO orchestra_app;
CREATE POLICY user_read ON agent_versions FOR SELECT TO orchestra_app USING (member_role(workspace_id) IS NOT NULL);
GRANT INSERT ON agent_versions TO orchestra_app;
CREATE POLICY user_create ON agent_versions FOR INSERT TO orchestra_app WITH CHECK (member_role(workspace_id) IN ('owner','admin'));

ALTER TABLE agent_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_tools FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON agent_tools TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON agent_tools TO orchestra_app;
CREATE POLICY user_read ON agent_tools FOR SELECT TO orchestra_app USING (member_role(workspace_id) IS NOT NULL);
GRANT INSERT ON agent_tools TO orchestra_app;
CREATE POLICY user_create ON agent_tools FOR INSERT TO orchestra_app WITH CHECK (member_role(workspace_id) IN ('owner','admin'));
GRANT UPDATE ON agent_tools TO orchestra_app;
CREATE POLICY user_update ON agent_tools FOR UPDATE TO orchestra_app USING (member_role(workspace_id) IN ('owner','admin')) WITH CHECK (member_role(workspace_id) IN ('owner','admin'));
GRANT DELETE ON agent_tools TO orchestra_app;
CREATE POLICY user_delete ON agent_tools FOR DELETE TO orchestra_app USING (member_role(workspace_id) IN ('owner','admin'));

ALTER TABLE project_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_agents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON project_agents TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON project_agents TO orchestra_app;
CREATE POLICY user_read ON project_agents FOR SELECT TO orchestra_app USING (can_read_project(workspace_id,project_id));
GRANT INSERT ON project_agents TO orchestra_app;
CREATE POLICY user_create ON project_agents FOR INSERT TO orchestra_app WITH CHECK (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT UPDATE ON project_agents TO orchestra_app;
CREATE POLICY user_update ON project_agents FOR UPDATE TO orchestra_app USING (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT DELETE ON project_agents TO orchestra_app;
CREATE POLICY user_delete ON project_agents FOR DELETE TO orchestra_app USING (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager'));

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON tasks TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON tasks TO orchestra_app;
CREATE POLICY user_read ON tasks FOR SELECT TO orchestra_app USING (can_read_project(workspace_id,project_id));
GRANT INSERT ON tasks TO orchestra_app;
CREATE POLICY user_create ON tasks FOR INSERT TO orchestra_app WITH CHECK (member_role(workspace_id) IN ('owner','admin','manager') AND can_read_project(workspace_id,project_id) AND created_by=ctx_user());
GRANT UPDATE ON tasks TO orchestra_app;
CREATE POLICY user_update ON tasks FOR UPDATE TO orchestra_app USING (can_edit_task(workspace_id,id,project_id)) WITH CHECK (can_edit_task(workspace_id,id,project_id));

ALTER TABLE workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflows FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON workflows TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON workflows TO orchestra_app;
CREATE POLICY user_read ON workflows FOR SELECT TO orchestra_app USING (can_read_project(workspace_id,project_id));
GRANT INSERT ON workflows TO orchestra_app;
CREATE POLICY user_create ON workflows FOR INSERT TO orchestra_app WITH CHECK (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT UPDATE ON workflows TO orchestra_app;
CREATE POLICY user_update ON workflows FOR UPDATE TO orchestra_app USING (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager'));

ALTER TABLE runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON runs TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON runs TO orchestra_app;
CREATE POLICY user_read ON runs FOR SELECT TO orchestra_app USING (can_read_project(workspace_id,project_id));
GRANT INSERT ON runs TO orchestra_app;
CREATE POLICY user_create ON runs FOR INSERT TO orchestra_app WITH CHECK (can_read_project(workspace_id,project_id) AND (initiator_id=ctx_user() OR member_role(workspace_id) IN ('owner','admin','manager')));
GRANT UPDATE ON runs TO orchestra_app;
CREATE POLICY user_update ON runs FOR UPDATE TO orchestra_app USING (can_read_project(workspace_id,project_id) AND (initiator_id=ctx_user() OR member_role(workspace_id) IN ('owner','admin','manager'))) WITH CHECK (can_read_project(workspace_id,project_id) AND (initiator_id=ctx_user() OR member_role(workspace_id) IN ('owner','admin','manager')));

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON notifications TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON notifications TO orchestra_app;
CREATE POLICY user_read ON notifications FOR SELECT TO orchestra_app USING (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);
GRANT INSERT ON notifications TO orchestra_app;
CREATE POLICY user_create ON notifications FOR INSERT TO orchestra_app WITH CHECK (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);
GRANT UPDATE ON notifications TO orchestra_app;
CREATE POLICY user_update ON notifications FOR UPDATE TO orchestra_app USING (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL) WITH CHECK (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);
GRANT DELETE ON notifications TO orchestra_app;
CREATE POLICY user_delete ON notifications FOR DELETE TO orchestra_app USING (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);

ALTER TABLE workspace_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON workspace_budgets TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON workspace_budgets TO orchestra_app;
CREATE POLICY user_read ON workspace_budgets FOR SELECT TO orchestra_app USING (member_role(workspace_id) IN ('owner','admin'));

ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON usage_ledger TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON usage_ledger TO orchestra_app;
CREATE POLICY user_read ON usage_ledger FOR SELECT TO orchestra_app USING (member_role(workspace_id) IN ('owner','admin'));
