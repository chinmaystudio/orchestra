ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON reviews TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON reviews TO orchestra_app;
CREATE POLICY user_read ON reviews FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM deliverable_versions par WHERE par.id=reviews.deliverable_version_id AND par.workspace_id=reviews.workspace_id));
GRANT INSERT ON reviews TO orchestra_app;
CREATE POLICY user_create ON reviews FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM deliverable_versions par WHERE par.id=reviews.deliverable_version_id AND par.workspace_id=reviews.workspace_id) AND requested_by=ctx_user());
GRANT UPDATE ON reviews TO orchestra_app;
CREATE POLICY user_update ON reviews FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM deliverable_versions par WHERE par.id=reviews.deliverable_version_id AND par.workspace_id=reviews.workspace_id) AND (reviewer_id=ctx_user() OR member_role(workspace_id) IN ('owner','admin','manager'))) WITH CHECK (EXISTS(SELECT FROM deliverable_versions par WHERE par.id=reviews.deliverable_version_id AND par.workspace_id=reviews.workspace_id) AND (reviewer_id=ctx_user() OR member_role(workspace_id) IN ('owner','admin','manager')));

ALTER TABLE workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON workflow_steps TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON workflow_steps TO orchestra_app;
CREATE POLICY user_read ON workflow_steps FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM workflows par WHERE par.id=workflow_steps.workflow_id AND par.workspace_id=workflow_steps.workspace_id));
GRANT INSERT ON workflow_steps TO orchestra_app;
CREATE POLICY user_create ON workflow_steps FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM workflows par WHERE par.id=workflow_steps.workflow_id AND par.workspace_id=workflow_steps.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT UPDATE ON workflow_steps TO orchestra_app;
CREATE POLICY user_update ON workflow_steps FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM workflows par WHERE par.id=workflow_steps.workflow_id AND par.workspace_id=workflow_steps.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (EXISTS(SELECT FROM workflows par WHERE par.id=workflow_steps.workflow_id AND par.workspace_id=workflow_steps.workspace_id) AND member_role(workspace_id) IN ('owner','admin','manager'));

ALTER TABLE run_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE run_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON run_steps TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON run_steps TO orchestra_app;
CREATE POLICY user_read ON run_steps FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM runs par WHERE par.id=run_steps.run_id AND par.workspace_id=run_steps.workspace_id));
GRANT INSERT ON run_steps TO orchestra_app;
CREATE POLICY user_create ON run_steps FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM runs par WHERE par.id=run_steps.run_id AND par.workspace_id=run_steps.workspace_id));
GRANT UPDATE ON run_steps TO orchestra_app;
CREATE POLICY user_update ON run_steps FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM runs par WHERE par.id=run_steps.run_id AND par.workspace_id=run_steps.workspace_id)) WITH CHECK (EXISTS(SELECT FROM runs par WHERE par.id=run_steps.run_id AND par.workspace_id=run_steps.workspace_id));

ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON jobs TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON jobs TO orchestra_app;
CREATE POLICY user_read ON jobs FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM runs par WHERE par.id=jobs.run_id AND par.workspace_id=jobs.workspace_id));
GRANT INSERT ON jobs TO orchestra_app;
CREATE POLICY user_create ON jobs FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM runs par WHERE par.id=jobs.run_id AND par.workspace_id=jobs.workspace_id));
GRANT UPDATE ON jobs TO orchestra_app;
CREATE POLICY user_update ON jobs FOR UPDATE TO orchestra_app USING (EXISTS(SELECT FROM runs par WHERE par.id=jobs.run_id AND par.workspace_id=jobs.workspace_id)) WITH CHECK (EXISTS(SELECT FROM runs par WHERE par.id=jobs.run_id AND par.workspace_id=jobs.workspace_id));

ALTER TABLE checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkpoints FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON checkpoints TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON checkpoints TO orchestra_app;
CREATE POLICY user_read ON checkpoints FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM runs par WHERE par.id=checkpoints.run_id AND par.workspace_id=checkpoints.workspace_id));
GRANT INSERT ON checkpoints TO orchestra_app;
CREATE POLICY user_create ON checkpoints FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM runs par WHERE par.id=checkpoints.run_id AND par.workspace_id=checkpoints.workspace_id));

ALTER TABLE tool_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE tool_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON tool_calls TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON tool_calls TO orchestra_app;
CREATE POLICY user_read ON tool_calls FOR SELECT TO orchestra_app USING (EXISTS(SELECT FROM runs par WHERE par.id=tool_calls.run_id AND par.workspace_id=tool_calls.workspace_id));
GRANT INSERT ON tool_calls TO orchestra_app;
CREATE POLICY user_create ON tool_calls FOR INSERT TO orchestra_app WITH CHECK (EXISTS(SELECT FROM runs par WHERE par.id=tool_calls.run_id AND par.workspace_id=tool_calls.workspace_id));

ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_routine ON attachments TO orchestra_gate USING (true) WITH CHECK(true);
GRANT SELECT ON attachments TO orchestra_app;
CREATE POLICY user_read ON attachments FOR SELECT TO orchestra_app USING (can_read_project(workspace_id,project_id));
GRANT INSERT ON attachments TO orchestra_app;
CREATE POLICY user_create ON attachments FOR INSERT TO orchestra_app WITH CHECK (can_read_project(workspace_id,project_id) AND uploaded_by=ctx_user());
GRANT UPDATE ON attachments TO orchestra_app;
CREATE POLICY user_update ON attachments FOR UPDATE TO orchestra_app USING (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager')) WITH CHECK (can_read_project(workspace_id,project_id) AND member_role(workspace_id) IN ('owner','admin','manager'));
GRANT DELETE ON attachments TO orchestra_app;
CREATE POLICY user_delete ON attachments FOR DELETE TO orchestra_app USING (can_read_project(workspace_id,project_id));

GRANT SELECT ON current_assignments TO orchestra_app;
ALTER TABLE runs ADD COLUMN input jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(input)='object' AND octet_length(input::text)<=262144);