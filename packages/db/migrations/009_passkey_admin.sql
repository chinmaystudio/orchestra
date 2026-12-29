ALTER TABLE sessions ADD COLUMN passkey_verified_at timestamptz;
CREATE TABLE webauthn_challenges(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,purpose text NOT NULL CHECK(purpose IN('register','authenticate')),challenge text NOT NULL,expires_at timestamptz NOT NULL,UNIQUE(session_id,purpose));
GRANT SELECT,INSERT,UPDATE,DELETE ON webauthn_challenges TO orchestra_auth;
GRANT SELECT,UPDATE(revoked_at) ON sessions TO orchestra_gate;
GRANT UPDATE(role) ON memberships TO orchestra_gate;
GRANT INSERT ON audit_events TO orchestra_gate;
CREATE FUNCTION change_workspace_role(w uuid,target uuid,new_role text,verified_session uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor uuid; ar text; tr text;BEGIN
 IF new_role IS NULL OR new_role NOT IN('admin','manager','employee') THEN RAISE EXCEPTION 'Role change unavailable' USING ERRCODE='42501';END IF;
 SELECT s.user_id INTO actor FROM sessions s WHERE s.id=verified_session AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes' AND s.passkey_verified_at BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp() FOR SHARE;
 IF actor IS NULL OR actor=target THEN RAISE EXCEPTION 'Role change unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(w::text||':role',0));
 SELECT role INTO ar FROM memberships WHERE workspace_id=w AND user_id=actor AND status='active' FOR UPDATE;
 SELECT role INTO tr FROM memberships WHERE workspace_id=w AND user_id=target AND status='active' FOR UPDATE;
 IF ar IS NULL OR tr IS NULL OR ar NOT IN('owner','admin') OR tr='owner' OR (ar='admin' AND (tr='admin' OR new_role='admin')) THEN RAISE EXCEPTION 'Role change unavailable' USING ERRCODE='42501';END IF;
 IF tr=new_role THEN RETURN;END IF;
 UPDATE memberships SET role=new_role WHERE workspace_id=w AND user_id=target;
 UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=target AND revoked_at IS NULL;
 INSERT INTO audit_events(workspace_id,actor_user_id,event_type,details) VALUES(w,actor,'membership.role_changed',jsonb_build_object('targetUserId',target,'previousRole',tr,'newRole',new_role));
END $$;
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION change_workspace_role(uuid,uuid,text,uuid) OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION change_workspace_role(uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION change_workspace_role(uuid,uuid,text,uuid) TO orchestra_auth;