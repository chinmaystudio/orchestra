BEGIN;
INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at) VALUES('c1000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',repeat('8',64),repeat('9',64),now()+interval '30 minutes'),('c1000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',repeat('a',64),repeat('c',64),now()+interval '30 minutes');
SET LOCAL ROLE orchestra_auth;
DO $$ DECLARE w uuid:='10000000-0000-4000-8000-000000000001';target uuid:='20000000-0000-4000-8000-000000000002';s uuid:='c1000000-0000-4000-8000-000000000001';BEGIN
 BEGIN PERFORM change_workspace_role(w,target,'manager',s);RAISE EXCEPTION 'Allowed without fresh passkey';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 UPDATE sessions SET passkey_verified_at=clock_timestamp() WHERE id=s;
 PERFORM change_workspace_role(w,target,'manager',s);
 IF NOT EXISTS(SELECT 1 FROM my_workspaces(target) m WHERE m.id=w AND m.role='manager') OR NOT EXISTS(SELECT 1 FROM sessions WHERE user_id=target AND revoked_at IS NOT NULL) THEN RAISE EXCEPTION 'Role/rotation did not persist';END IF;
 BEGIN PERFORM change_workspace_role(w,target,'owner',s);RAISE EXCEPTION 'Arbitrary owner grant';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
ROLLBACK;