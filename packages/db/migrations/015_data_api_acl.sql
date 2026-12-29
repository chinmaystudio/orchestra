-- Reusable commit barrier: this file is applied by migrate.mjs within each migration
-- transaction, then checked before commit. It touches only the allowlisted Orchestra objects.
DO $$ DECLARE obj record; r text; rel_names text[] := ARRAY['users','oauth_identities','oauth_transactions','sessions','passkeys','recovery_codes','owner_bootstraps','workspaces','memberships','invitations','departments','employees','employee_department_history','department_managers','private_employee_fields','projects','project_members','agents','agent_versions','agent_tools','project_agents','tasks','task_assignments','task_dependencies','task_collaborators','task_events','threads','messages','attachments','deliverables','deliverable_versions','reviews','notifications','workflows','workflow_steps','runs','run_steps','jobs','checkpoints','tool_calls','workspace_budgets','usage_ledger','idempotency_keys','audit_events','webauthn_challenges','auth_security_events','current_assignments','orchestra_migrations']; fn_names text[] := ARRAY['guard_graph','audit_immutable','ctx_user','ctx_workspace','member_role','can_read_project','has_hr','can_edit_task','is_login_eligible','my_workspaces','consume_owner_bootstrap','accept_invitation','last_owner_guard','claim_job','assert_job_lease','reserve_usage','settle_usage','guard_run_limit','reassign_task','transfer_employee','invalidate_review','change_workspace_role','sequential_version','guard_review_transition','require_task_review','transfer_workspace_owner','set_membership_status','can_manage_department','can_manage_task','decide_review']; BEGIN
 FOR obj IN SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('r','p','v','m') AND c.relname=ANY(rel_names) LOOP
   EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',obj.relname);
   FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
       EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',obj.relname,r);
       IF has_table_privilege(r,obj.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,obj.oid,'SELECT,INSERT,UPDATE,REFERENCES') THEN
         RAISE EXCEPTION 'Data API role % retains effective privilege on %',r,obj.relname;
       END IF;
     END IF;
   END LOOP;
 END LOOP;
 FOR obj IN SELECT p.oid,p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY(fn_names) LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',obj.signature);
   FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
       EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',obj.signature,r);
       IF has_function_privilege(r,obj.oid,'EXECUTE') THEN RAISE EXCEPTION 'Data API role % retains execution on %',r,obj.signature;END IF;
     END IF;
   END LOOP;
 END LOOP;
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname=ANY(ARRAY['anon','authenticated','service_role']) LOOP
   IF EXISTS(SELECT FROM pg_roles p WHERE p.rolname=ANY(ARRAY['orchestra_gate','orchestra_app','orchestra_auth','orchestra_worker','orchestra_bootstrap']) AND pg_has_role(r,p.oid,'MEMBER')) THEN RAISE EXCEPTION 'Data API role inherits an Orchestra capability'; END IF;
 END LOOP;
END $$;