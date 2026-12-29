ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON idempotency_keys TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON idempotency_keys TO orchestra_app;
CREATE POLICY user_read ON idempotency_keys FOR SELECT TO orchestra_app USING (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);
GRANT INSERT ON idempotency_keys TO orchestra_app;
CREATE POLICY user_create ON idempotency_keys FOR INSERT TO orchestra_app WITH CHECK (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);
GRANT UPDATE ON idempotency_keys TO orchestra_app;
CREATE POLICY user_update ON idempotency_keys FOR UPDATE TO orchestra_app USING (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL) WITH CHECK (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);
GRANT DELETE ON idempotency_keys TO orchestra_app;
CREATE POLICY user_delete ON idempotency_keys FOR DELETE TO orchestra_app USING (user_id=ctx_user() AND member_role(workspace_id) IS NOT NULL);

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON audit_events TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON audit_events TO orchestra_app;
CREATE POLICY user_read ON audit_events FOR SELECT TO orchestra_app USING (member_role(workspace_id) IN ('owner','admin'));
GRANT INSERT ON audit_events TO orchestra_app;
CREATE POLICY user_create ON audit_events FOR INSERT TO orchestra_app WITH CHECK (member_role(workspace_id) IS NOT NULL AND (actor_user_id=ctx_user() OR actor_agent_id IS NOT NULL));

ALTER TABLE task_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON task_assignments TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON task_assignments TO orchestra_app;
CREATE POLICY user_read ON task_assignments FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_assignments.task_id AND par.workspace_id=task_assignments.workspace_id));
GRANT INSERT ON task_assignments TO orchestra_app;
CREATE POLICY user_create ON task_assignments FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_assignments.task_id AND par.workspace_id=task_assignments.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager') AND assigned_by=ctx_user());
GRANT UPDATE ON task_assignments TO orchestra_app;
CREATE POLICY user_update ON task_assignments FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_assignments.task_id AND par.workspace_id=task_assignments.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_assignments.task_id AND par.workspace_id=task_assignments.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));

ALTER TABLE task_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_dependencies FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON task_dependencies TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON task_dependencies TO orchestra_app;
CREATE POLICY user_read ON task_dependencies FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_dependencies.task_id AND par.workspace_id=task_dependencies.workspace_id));
GRANT INSERT ON task_dependencies TO orchestra_app;
CREATE POLICY user_create ON task_dependencies FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_dependencies.task_id AND par.workspace_id=task_dependencies.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT UPDATE ON task_dependencies TO orchestra_app;
CREATE POLICY user_update ON task_dependencies FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_dependencies.task_id AND par.workspace_id=task_dependencies.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_dependencies.task_id AND par.workspace_id=task_dependencies.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT DELETE ON task_dependencies TO orchestra_app;
CREATE POLICY user_delete ON task_dependencies FOR DELETE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_dependencies.task_id AND par.workspace_id=task_dependencies.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));

ALTER TABLE task_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_collaborators FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON task_collaborators TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON task_collaborators TO orchestra_app;
CREATE POLICY user_read ON task_collaborators FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_collaborators.task_id AND par.workspace_id=task_collaborators.workspace_id));
GRANT INSERT ON task_collaborators TO orchestra_app;
CREATE POLICY user_create ON task_collaborators FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_collaborators.task_id AND par.workspace_id=task_collaborators.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT UPDATE ON task_collaborators TO orchestra_app;
CREATE POLICY user_update ON task_collaborators FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_collaborators.task_id AND par.workspace_id=task_collaborators.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_collaborators.task_id AND par.workspace_id=task_collaborators.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT DELETE ON task_collaborators TO orchestra_app;
CREATE POLICY user_delete ON task_collaborators FOR DELETE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_collaborators.task_id AND par.workspace_id=task_collaborators.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));

ALTER TABLE task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON task_events TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON task_events TO orchestra_app;
CREATE POLICY user_read ON task_events FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=task_events.task_id AND par.workspace_id=task_events.workspace_id));
GRANT INSERT ON task_events TO orchestra_app;
CREATE POLICY user_create ON task_events FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=task_events.task_id AND par.workspace_id=task_events.workspace_id) AND (actor_user_id=ctx_user() OR actor_agent_id IS NOT NULL));

ALTER TABLE threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE threads FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON threads TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON threads TO orchestra_app;
CREATE POLICY user_read ON threads FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=threads.task_id AND par.workspace_id=threads.workspace_id));
GRANT INSERT ON threads TO orchestra_app;
CREATE POLICY user_create ON threads FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=threads.task_id AND par.workspace_id=threads.workspace_id));
GRANT UPDATE ON threads TO orchestra_app;
CREATE POLICY user_update ON threads FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=threads.task_id AND par.workspace_id=threads.workspace_id)) WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=threads.task_id AND par.workspace_id=threads.workspace_id));
GRANT DELETE ON threads TO orchestra_app;
CREATE POLICY user_delete ON threads FOR DELETE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=threads.task_id AND par.workspace_id=threads.workspace_id));

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON messages TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON messages TO orchestra_app;
CREATE POLICY user_read ON messages FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM threads par WHERE par.id=messages.thread_id AND par.workspace_id=messages.workspace_id));
GRANT INSERT ON messages TO orchestra_app;
CREATE POLICY user_create ON messages FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM threads par WHERE par.id=messages.thread_id AND par.workspace_id=messages.workspace_id) AND (author_user_id=ctx_user() OR author_agent_id IS NOT NULL));

ALTER TABLE deliverables ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliverables FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON deliverables TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON deliverables TO orchestra_app;
CREATE POLICY user_read ON deliverables FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=deliverables.task_id AND par.workspace_id=deliverables.workspace_id));
GRANT INSERT ON deliverables TO orchestra_app;
CREATE POLICY user_create ON deliverables FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=deliverables.task_id AND par.workspace_id=deliverables.workspace_id));
GRANT UPDATE ON deliverables TO orchestra_app;
CREATE POLICY user_update ON deliverables FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM tasks par WHERE par.id=deliverables.task_id AND par.workspace_id=deliverables.workspace_id)) WITH CHECK (EXISTS(SELECT FROM tasks par WHERE par.id=deliverables.task_id AND par.workspace_id=deliverables.workspace_id));

ALTER TABLE deliverable_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliverable_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON deliverable_versions TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON deliverable_versions TO orchestra_app;
CREATE POLICY user_read ON deliverable_versions FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM deliverables par WHERE par.id=deliverable_versions.deliverable_id AND par.workspace_id=deliverable_versions.workspace_id));
GRANT INSERT ON deliverable_versions TO orchestra_app;
CREATE POLICY user_create ON deliverable_versions FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM deliverables par WHERE par.id=deliverable_versions.deliverable_id AND par.workspace_id=deliverable_versions.workspace_id));
