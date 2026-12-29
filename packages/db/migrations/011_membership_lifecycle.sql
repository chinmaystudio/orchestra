GRANT UPDATE(status) ON memberships TO orchestra_gate;
CREATE FUNCTION transfer_workspace_owner(w uuid,target uuid,verified_session uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor uuid; ar text; tr text; BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(w::text||':role',0));
 SELECT s.user_id INTO actor FROM sessions s WHERE s.id=verified_session AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes' AND s.passkey_verified_at BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp() FOR UPDATE;
 IF actor IS NULL OR actor=target THEN RAISE EXCEPTION 'Ownership transfer unavailable' USING ERRCODE='42501';END IF;
 SELECT role INTO ar FROM memberships WHERE workspace_id=w AND user_id=actor AND status='active' FOR UPDATE;
 SELECT role INTO tr FROM memberships WHERE workspace_id=w AND user_id=target AND status='active' FOR UPDATE;
 IF ar IS DISTINCT FROM 'owner' OR tr IS NULL OR tr NOT IN('owner','admin') THEN RAISE EXCEPTION 'Ownership transfer unavailable' USING ERRCODE='42501';END IF;
 UPDATE memberships SET role='owner' WHERE workspace_id=w AND user_id=target;
 UPDATE memberships SET role='admin' WHERE workspace_id=w AND user_id=actor;
 UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id IN(actor,target) AND revoked_at IS NULL;
 INSERT INTO audit_events(workspace_id,actor_user_id,event_type,details) VALUES(w,actor,'workspace.ownership_transferred',jsonb_build_object('fromUserId',actor,'toUserId',target));
END $$;
CREATE FUNCTION set_membership_status(w uuid,target uuid,new_status text,verified_session uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor uuid; ar text; tr text; ts text;BEGIN
 IF new_status IS NULL OR new_status NOT IN('active','suspended') THEN RAISE EXCEPTION 'Status change unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(w::text||':role',0));
 SELECT s.user_id INTO actor FROM sessions s WHERE s.id=verified_session AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes' AND s.passkey_verified_at BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp() FOR SHARE;
 IF actor IS NULL OR actor=target THEN RAISE EXCEPTION 'Status change unavailable' USING ERRCODE='42501';END IF;
 SELECT role INTO ar FROM memberships WHERE workspace_id=w AND user_id=actor AND status='active' FOR UPDATE;
 SELECT role,status INTO tr,ts FROM memberships WHERE workspace_id=w AND user_id=target FOR UPDATE;
 IF ar IS NULL OR ar NOT IN('owner','admin') OR tr IS NULL OR tr='owner' OR (ar='admin' AND tr='admin') THEN RAISE EXCEPTION 'Status change unavailable' USING ERRCODE='42501';END IF;
 IF ts=new_status THEN RETURN;END IF;
 UPDATE memberships SET status=new_status WHERE workspace_id=w AND user_id=target;
 UPDATE sessions SET revoked_at=clock_timestamp() WHERE user_id=target AND revoked_at IS NULL;
 INSERT INTO audit_events(workspace_id,actor_user_id,event_type,details) VALUES(w,actor,'membership.status_changed',jsonb_build_object('targetUserId',target,'previousStatus',ts,'newStatus',new_status));
END $$;
GRANT CREATE ON SCHEMA public TO orchestra_gate;
ALTER FUNCTION transfer_workspace_owner(uuid,uuid,uuid) OWNER TO orchestra_gate;
ALTER FUNCTION set_membership_status(uuid,uuid,text,uuid) OWNER TO orchestra_gate;
REVOKE CREATE ON SCHEMA public FROM orchestra_gate;
REVOKE ALL ON FUNCTION transfer_workspace_owner(uuid,uuid,uuid),set_membership_status(uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION transfer_workspace_owner(uuid,uuid,uuid),set_membership_status(uuid,uuid,text,uuid) TO orchestra_auth;