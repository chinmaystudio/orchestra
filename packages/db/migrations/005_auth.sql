CREATE FUNCTION is_login_eligible(e text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM owner_bootstraps b WHERE lower(b.email)=lower(e) AND b.consumed_at IS NULL AND b.expires_at>now()) OR EXISTS(SELECT 1 FROM invitations i WHERE lower(i.email)=lower(e) AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now())
$$;
CREATE FUNCTION my_workspaces(u uuid) RETURNS TABLE(id uuid,name text,time_zone text,role text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT w.id,w.name,w.time_zone,m.role FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE m.user_id=u AND m.status='active' ORDER BY w.name,w.id
$$;
CREATE FUNCTION consume_owner_bootstrap(u uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE b owner_bootstraps%ROWTYPE; w uuid; BEGIN
 SELECT p.* INTO b FROM owner_bootstraps p JOIN users a ON lower(a.email)=lower(p.email) WHERE a.id=u AND p.consumed_at IS NULL AND p.expires_at>clock_timestamp() ORDER BY p.created_at LIMIT 1 FOR UPDATE OF p;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO workspaces(name) VALUES(b.workspace_name) RETURNING id INTO w;
 INSERT INTO memberships(workspace_id,user_id,role) VALUES(w,u,'owner');
 UPDATE owner_bootstraps SET consumed_at=now() WHERE id=b.id; RETURN w;
END $$;
CREATE FUNCTION accept_invitation(u uuid,digest text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i invitations%ROWTYPE; BEGIN
 SELECT iv.* INTO i FROM invitations iv JOIN users a ON lower(a.email)=lower(iv.email) WHERE a.id=u AND iv.token_hash=digest AND iv.revoked_at IS NULL AND iv.accepted_at IS NULL AND iv.expires_at>clock_timestamp() FOR UPDATE OF iv;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='22023'; END IF;
 INSERT INTO memberships(workspace_id,user_id,role) VALUES(i.workspace_id,u,i.role) ON CONFLICT(workspace_id,user_id) DO NOTHING;
 IF NOT EXISTS (SELECT 1 FROM memberships m WHERE m.workspace_id=i.workspace_id AND m.user_id=u AND m.status='active') THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='22023'; END IF;
 UPDATE invitations SET accepted_at=now() WHERE id=i.id;
 RETURN i.workspace_id;
END $$;
CREATE FUNCTION last_owner_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF OLD.role='owner' AND OLD.status='active' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(OLD.workspace_id::text||':owner',0));
   IF NOT EXISTS (SELECT 1 FROM memberships m WHERE m.workspace_id=OLD.workspace_id AND m.role='owner' AND m.status='active') THEN RAISE EXCEPTION 'A workspace requires an active owner' USING ERRCODE='23514'; END IF;
 END IF; RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER last_owner AFTER UPDATE OR DELETE ON memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION last_owner_guard();
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION is_login_eligible(text) OWNER TO orchestra_gate;
ALTER FUNCTION my_workspaces(uuid) OWNER TO orchestra_gate;
ALTER FUNCTION consume_owner_bootstrap(uuid) OWNER TO orchestra_gate;
ALTER FUNCTION accept_invitation(uuid,text) OWNER TO orchestra_gate;
ALTER FUNCTION last_owner_guard() OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION is_login_eligible(text),my_workspaces(uuid),consume_owner_bootstrap(uuid),accept_invitation(uuid,text),last_owner_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_login_eligible(text),my_workspaces(uuid),consume_owner_bootstrap(uuid),accept_invitation(uuid,text) TO orchestra_auth;