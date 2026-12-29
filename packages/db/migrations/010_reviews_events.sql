CREATE TABLE auth_security_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES users(id),event_type text NOT NULL CHECK(length(event_type) BETWEEN 1 AND 100),created_at timestamptz NOT NULL DEFAULT now());
GRANT INSERT(user_id,event_type) ON auth_security_events TO orchestra_auth;
CREATE TRIGGER auth_events_immutable BEFORE UPDATE OR DELETE ON auth_security_events FOR EACH ROW EXECUTE FUNCTION audit_immutable();
-- Each deliverable owns a serial sequence of immutable content versions.
GRANT SELECT,UPDATE(id) ON deliverables TO orchestra_gate;
CREATE FUNCTION sequential_version() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE expected integer;BEGIN
 PERFORM 1 FROM deliverables WHERE workspace_id=NEW.workspace_id AND id=NEW.deliverable_id FOR UPDATE;
 SELECT coalesce(max(version),0)+1 INTO expected FROM deliverable_versions WHERE workspace_id=NEW.workspace_id AND deliverable_id=NEW.deliverable_id;
 IF NEW.version<>expected THEN RAISE EXCEPTION 'Output version conflict' USING ERRCODE='40001';END IF;RETURN NEW;
END $$;
CREATE TRIGGER monotonic_version BEFORE INSERT ON deliverable_versions FOR EACH ROW EXECUTE FUNCTION sequential_version();
CREATE FUNCTION guard_review_transition() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d uuid;ver integer;latest integer; BEGIN
 IF TG_OP='UPDATE' THEN
   IF OLD.workspace_id<>NEW.workspace_id OR OLD.deliverable_version_id<>NEW.deliverable_version_id OR OLD.reviewer_id<>NEW.reviewer_id OR OLD.requested_by<>NEW.requested_by OR OLD.status<>'pending' THEN RAISE EXCEPTION 'Invalid review transition' USING ERRCODE='23514';END IF;
   IF NEW.status='superseded' THEN RETURN NEW;END IF;
 ELSIF NEW.status<>'pending' THEN RAISE EXCEPTION 'New review must be pending' USING ERRCODE='23514';END IF;
 SELECT deliverable_id,version INTO d,ver FROM deliverable_versions WHERE id=NEW.deliverable_version_id AND workspace_id=NEW.workspace_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown version' USING ERRCODE='23503';END IF;
 PERFORM 1 FROM deliverables WHERE workspace_id=NEW.workspace_id AND id=d FOR UPDATE;
 SELECT max(version) INTO latest FROM deliverable_versions WHERE workspace_id=NEW.workspace_id AND deliverable_id=d;
 IF latest IS DISTINCT FROM ver THEN RAISE EXCEPTION 'Review refers to obsolete version' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER review_must_match_version BEFORE INSERT OR UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION guard_review_transition();
CREATE FUNCTION require_task_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.status='done' AND OLD.status IS DISTINCT FROM 'done' THEN
 IF NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id THEN RAISE EXCEPTION 'Cannot change reviewer and complete together' USING ERRCODE='23514';END IF;
 IF EXISTS(SELECT 1 FROM deliverables d JOIN deliverable_versions v ON d.id=v.deliverable_id AND d.workspace_id=v.workspace_id JOIN reviews r ON r.deliverable_version_id=v.id AND r.workspace_id=v.workspace_id WHERE d.task_id=NEW.id AND d.workspace_id=NEW.workspace_id AND r.status IN ('pending','rejected','changes_requested') AND v.version=(SELECT max(v2.version) FROM deliverable_versions v2 WHERE v2.workspace_id=v.workspace_id AND v2.deliverable_id=d.id)) THEN RAISE EXCEPTION 'Resolve current review before completion' USING ERRCODE='23514';END IF;
 IF NEW.reviewer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM deliverables d JOIN deliverable_versions v ON d.id=v.deliverable_id AND d.workspace_id=v.workspace_id JOIN reviews r ON r.deliverable_version_id=v.id AND r.workspace_id=v.workspace_id WHERE d.task_id=NEW.id AND d.workspace_id=NEW.workspace_id AND r.status='approved' AND r.reviewer_id=NEW.reviewer_id AND v.version=(SELECT max(v2.version) FROM deliverable_versions v2 WHERE v2.workspace_id=v.workspace_id AND v2.deliverable_id=d.id)) THEN RAISE EXCEPTION 'Current approved output required' USING ERRCODE='23514';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER reviewed_task_completion BEFORE UPDATE OF status ON tasks FOR EACH ROW EXECUTE FUNCTION require_task_review();
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION sequential_version() OWNER TO orchestra_gate;
ALTER FUNCTION guard_review_transition() OWNER TO orchestra_gate;
ALTER FUNCTION require_task_review() OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION sequential_version(),guard_review_transition(),require_task_review() FROM PUBLIC;