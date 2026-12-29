BEGIN;
INSERT INTO owner_bootstraps(email,workspace_name,expires_at) VALUES('qa5@orchestra.example','Temporary bootstrap',now()+interval '10 min');
SET LOCAL ROLE orchestra_auth;
DO $$ DECLARE w uuid;u uuid:='20000000-0000-4000-8000-000000000005';BEGIN IF NOT is_login_eligible('QA5@orchestra.example') THEN RAISE EXCEPTION 'Bootstrap eligibility missing';END IF;w:=consume_owner_bootstrap(u);IF w IS NULL OR NOT EXISTS(SELECT FROM my_workspaces(u) a WHERE a.id=w AND a.role='owner') THEN RAISE EXCEPTION 'Bootstrap failed';END IF;IF consume_owner_bootstrap(u) IS NOT NULL THEN RAISE EXCEPTION 'Reused bootstrap';END IF;END $$;
RESET ROLE;
INSERT INTO invitations(workspace_id,email,role,token_hash,expires_at,created_by) VALUES('10000000-0000-4000-8000-000000000001','qa5@orchestra.example','employee',repeat('b',64),now()+interval '5 min','20000000-0000-4000-8000-000000000001');
SET LOCAL ROLE orchestra_auth;
DO $$DECLARE w uuid; BEGIN
 BEGIN PERFORM accept_invitation('20000000-0000-4000-8000-000000000003',repeat('b',64));RAISE EXCEPTION 'Wrong email accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 w:=accept_invitation('20000000-0000-4000-8000-000000000005',repeat('b',64));
 IF w IS DISTINCT FROM '10000000-0000-4000-8000-000000000001'::uuid THEN RAISE EXCEPTION 'Invitation failed';END IF;
 BEGIN PERFORM accept_invitation('20000000-0000-4000-8000-000000000005',repeat('b',64));RAISE EXCEPTION 'Reused invitation';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
END $$;ROLLBACK;