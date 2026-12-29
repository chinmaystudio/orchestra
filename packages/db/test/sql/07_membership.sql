BEGIN;
INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at,passkey_verified_at) VALUES('c2000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',repeat('1',64),repeat('2',64),now()+interval '30 minutes',clock_timestamp()),('c2000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',repeat('3',64),repeat('4',64),now()+interval '30 minutes',clock_timestamp());
SET LOCAL ROLE orchestra_auth;
DO $$DECLARE w uuid:='10000000-0000-4000-8000-000000000001';owner uuid:='20000000-0000-4000-8000-000000000001';target uuid:='20000000-0000-4000-8000-000000000002';s uuid:='c2000000-0000-4000-8000-000000000001';BEGIN
 BEGIN PERFORM set_membership_status(w,owner,'suspended',s);RAISE EXCEPTION 'Suspended self';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_membership_status(w,target,'suspended',s);
 IF EXISTS(SELECT FROM my_workspaces(target) m WHERE m.id=w) THEN RAISE EXCEPTION 'Suspension not effective';END IF;
 PERFORM set_membership_status(w,target,'active',s);
 IF NOT EXISTS(SELECT FROM my_workspaces(target) m WHERE m.id=w) THEN RAISE EXCEPTION 'Reactivation failed';END IF;
 BEGIN PERFORM transfer_workspace_owner(w,target,s);RAISE EXCEPTION 'Unauthorized target role';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM change_workspace_role(w,target,'admin',s);PERFORM transfer_workspace_owner(w,target,s);
 SET CONSTRAINTS last_owner IMMEDIATE;
 IF NOT EXISTS(SELECT 1 FROM my_workspaces(target) m WHERE m.id=w AND m.role='owner') OR NOT EXISTS(SELECT FROM my_workspaces(owner) m WHERE m.id=w AND m.role='admin') OR EXISTS(SELECT FROM sessions WHERE user_id IN(owner,target) AND revoked_at IS NULL) THEN RAISE EXCEPTION 'Incomplete transfer';END IF;
END $$;ROLLBACK;