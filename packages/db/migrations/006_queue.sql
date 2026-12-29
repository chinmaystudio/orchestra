-- Fencing: acquire the job row in the final transaction; never hold it across inference.
CREATE FUNCTION claim_job() RETURNS TABLE(job_id uuid,workspace_id uuid,project_id uuid,task_id uuid,run_id uuid,step_id uuid,initiator_id uuid,fence bigint,lease_until timestamptz,attempt_no int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 WITH terminal AS (SELECT j.id FROM jobs j WHERE j.status='leased' AND j.lease_until <= now() AND j.attempt_no>=j.max_attempts ORDER BY j.lease_until LIMIT 8 FOR UPDATE SKIP LOCKED),
 retired AS (UPDATE jobs j SET status='dead_letter',lease_until=NULL,error_code='attempts_expired' FROM terminal q WHERE j.id=q.id RETURNING j.run_id)
 UPDATE runs r SET status='failed',error_code='attempts_expired',updated_at=now() WHERE r.id IN(SELECT retired.run_id FROM retired) AND r.status IN ('running','queued');
 RETURN QUERY WITH candidate AS (SELECT j.id FROM jobs j JOIN runs r ON r.id=j.run_id AND r.workspace_id=j.workspace_id
 WHERE r.status IN ('running','queued') AND j.attempt_no<j.max_attempts AND ((j.status='queued' AND j.available_at<=now()) OR (j.status='leased' AND j.lease_until<=now()))
 ORDER BY j.available_at,j.created_at,j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED),
 got AS (UPDATE jobs j SET status='leased',attempt_no=j.attempt_no+1,fence=j.fence+1,lease_until=clock_timestamp()+interval '2 minutes' FROM candidate q WHERE j.id=q.id RETURNING j.*)
 SELECT g.id,g.workspace_id,r.project_id,r.task_id,g.run_id,g.step_id,r.initiator_id,g.fence,g.lease_until,g.attempt_no FROM got g JOIN runs r ON r.id=g.run_id;
END $$;
CREATE FUNCTION assert_job_lease(jid uuid,epoch bigint) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE j jobs%ROWTYPE;BEGIN
 SELECT * INTO j FROM jobs WHERE id=jid AND workspace_id=ctx_workspace() AND fence=epoch AND status='leased' AND lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM runs r JOIN agents a ON r.agent_id=a.id WHERE r.id=j.run_id AND r.workspace_id=j.workspace_id AND r.initiator_id=ctx_user() AND r.status IN ('running','queued') AND a.status='active') THEN RAISE EXCEPTION 'Lease unavailable' USING ERRCODE='40001'; END IF;
END $$;
CREATE FUNCTION reserve_usage(rid uuid,sid uuid,attempt uuid,units integer,configured_limit bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w uuid := ctx_workspace(); lim bigint; used bigint; prior usage_ledger%ROWTYPE; project uuid; BEGIN
 IF units IS NULL OR units<1 OR configured_limit IS NULL OR configured_limit<=0 THEN RAISE EXCEPTION 'Budget unavailable' USING ERRCODE='54000'; END IF;
 SELECT r.project_id INTO project FROM runs r JOIN run_steps s ON s.run_id=r.id AND s.workspace_id=r.workspace_id JOIN agents a ON a.workspace_id=r.workspace_id AND a.id=r.agent_id WHERE r.id=rid AND r.workspace_id=w AND s.id=sid AND r.initiator_id=ctx_user() AND r.status IN('queued','running') AND a.status='active';
 IF NOT FOUND OR NOT can_read_project(w,project) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 SELECT daily_token_limit INTO lim FROM workspace_budgets WHERE workspace_id=w FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Budget not configured' USING ERRCODE='54000'; END IF;
 SELECT * INTO prior FROM usage_ledger WHERE workspace_id=w AND attempt_id=attempt;
 IF FOUND THEN RAISE EXCEPTION 'Attempt already reserved; reconcile provider outcome' USING ERRCODE='23505'; END IF;
 SELECT coalesce(sum(coalesce(settled_tokens,reserved_tokens)),0) INTO used FROM usage_ledger WHERE workspace_id=w AND usage_date=(now() AT TIME ZONE 'UTC')::date;
 IF used+units>least(lim,configured_limit) THEN RAISE EXCEPTION 'Workspace budget exhausted' USING ERRCODE='54000'; END IF;
 INSERT INTO usage_ledger(workspace_id,run_id,step_id,attempt_id,reserved_tokens) VALUES(w,rid,sid,attempt,units);
END $$;
CREATE FUNCTION settle_usage(attempt uuid,actual integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE line usage_ledger%ROWTYPE; BEGIN
 IF actual IS NULL OR actual<0 OR member_role(ctx_workspace()) IS NULL THEN RAISE EXCEPTION 'Invalid settlement' USING ERRCODE='22023'; END IF;
 SELECT l.* INTO line FROM usage_ledger l JOIN runs r ON l.run_id=r.id AND l.workspace_id=r.workspace_id WHERE l.workspace_id=ctx_workspace() AND l.attempt_id=attempt AND r.initiator_id=ctx_user() AND can_read_project(r.workspace_id,r.project_id) FOR UPDATE OF l;
 IF NOT FOUND OR actual>line.reserved_tokens OR (line.settled_at IS NOT NULL AND line.settled_tokens<>actual) THEN RAISE EXCEPTION 'Settlement unavailable' USING ERRCODE='22023'; END IF;
 UPDATE usage_ledger SET settled_at=coalesce(settled_at,now()),settled_tokens=actual WHERE id=line.id;
END $$;
CREATE FUNCTION guard_run_limit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE wc integer; uc integer; lim integer; BEGIN
 IF NEW.status NOT IN('queued','running','waiting_for_review') THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN IF OLD.status IN('queued','running','waiting_for_review') THEN RETURN NEW; END IF; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.workspace_id::text||':active-runs',0));
 SELECT count(*),count(*) FILTER(WHERE r.initiator_id=NEW.initiator_id) INTO wc,uc FROM runs r WHERE r.workspace_id=NEW.workspace_id AND r.status IN ('queued','running','waiting_for_review');
 SELECT active_run_limit INTO lim FROM workspace_budgets WHERE workspace_id=NEW.workspace_id;
 IF uc>=2 OR wc>=coalesce(lim,10) THEN RAISE EXCEPTION 'Active run quota exhausted' USING ERRCODE='54000'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER concurrent_run_limit BEFORE INSERT OR UPDATE OF status ON runs FOR EACH ROW EXECUTE FUNCTION guard_run_limit();
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION claim_job() OWNER TO orchestra_gate;
ALTER FUNCTION reserve_usage(uuid,uuid,uuid,integer,bigint) OWNER TO orchestra_gate;
ALTER FUNCTION settle_usage(uuid,integer) OWNER TO orchestra_gate;
ALTER FUNCTION guard_run_limit() OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION claim_job(),assert_job_lease(uuid,bigint),reserve_usage(uuid,uuid,uuid,integer,bigint),settle_usage(uuid,integer),guard_run_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_job() TO orchestra_worker;
GRANT EXECUTE ON FUNCTION assert_job_lease(uuid,bigint),reserve_usage(uuid,uuid,uuid,integer,bigint),settle_usage(uuid,integer) TO orchestra_app;