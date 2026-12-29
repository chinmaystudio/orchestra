-- Check current grants and keep them stable while a *local* effect commits.
-- The owner role can lock necessary rows; application principals never gain broad UPDATE privileges.
GRANT SELECT ON project_agents,agent_tools TO orchestra_gate;
GRANT UPDATE(id) ON memberships,projects,project_members,agents,project_agents,agent_versions,run_steps,agent_tools TO orchestra_gate;
CREATE OR REPLACE FUNCTION assert_job_lease(jid uuid,epoch bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w uuid:=ctx_workspace(); uid uuid:=ctx_user(); j jobs%ROWTYPE; r runs%ROWTYPE; step_agent uuid; ver uuid; m text; BEGIN
 SELECT * INTO j FROM jobs WHERE id=jid AND workspace_id=w AND fence=epoch AND status='leased' AND lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Lease unavailable' USING ERRCODE='40001'; END IF;
 SELECT * INTO r FROM runs WHERE id=j.run_id AND workspace_id=w AND initiator_id=uid AND status IN('queued','running') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run unavailable' USING ERRCODE='40001'; END IF;
 SELECT role INTO m FROM memberships WHERE workspace_id=w AND user_id=uid AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Membership unavailable' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM projects WHERE workspace_id=w AND id=r.project_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project unavailable' USING ERRCODE='42501'; END IF;
 IF m NOT IN('owner','admin') THEN PERFORM 1 FROM project_members WHERE workspace_id=w AND project_id=r.project_id AND user_id=uid FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project unavailable' USING ERRCODE='42501'; END IF; END IF;
 SELECT v.agent_id,v.id INTO step_agent,ver FROM run_steps s JOIN agent_versions v ON s.workspace_id=v.workspace_id AND s.agent_version_id=v.id WHERE s.workspace_id=w AND s.id=j.step_id AND s.run_id=r.id FOR SHARE OF s,v;
 IF NOT FOUND THEN RAISE EXCEPTION 'Version unavailable' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM agents a WHERE a.workspace_id=w AND a.id=r.agent_id AND a.status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Run agent unavailable' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM agents a JOIN project_agents pa ON a.id=pa.agent_id AND a.workspace_id=pa.workspace_id WHERE a.workspace_id=w AND a.id=step_agent AND a.status='active' AND pa.project_id=r.project_id FOR SHARE OF a,pa;
 IF NOT FOUND THEN RAISE EXCEPTION 'Step agent unavailable' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM agent_tools WHERE workspace_id=w AND agent_version_id=ver FOR SHARE;
 IF j.lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'Lease expired while checking access' USING ERRCODE='40001'; END IF;
END $$;
GRANT CREATE ON SCHEMA public TO orchestra_gate; ALTER FUNCTION assert_job_lease(uuid,bigint) OWNER TO orchestra_gate; REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION assert_job_lease(uuid,bigint) FROM PUBLIC; GRANT EXECUTE ON FUNCTION assert_job_lease(uuid,bigint) TO orchestra_app;