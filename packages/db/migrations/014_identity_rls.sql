-- Global identity is accessible only to explicit narrowly authorized service roles.
-- Forced RLS covers global tables too; no policy ever grants a browser-facing Data API role.
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['users','oauth_identities','oauth_transactions','sessions','passkeys','recovery_codes','owner_bootstraps','webauthn_challenges','auth_security_events'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',n);
   EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',n);
   EXECUTE format('CREATE POLICY internal_identity_routine ON public.%I TO orchestra_gate USING(true) WITH CHECK(true)',n);
   IF n<>'owner_bootstraps' THEN EXECUTE format('CREATE POLICY trusted_identity_service ON public.%I TO orchestra_auth USING(true) WITH CHECK(true)',n); END IF;
 END LOOP;
END $$;
CREATE POLICY bootstrap_email_only ON owner_bootstraps FOR INSERT TO orchestra_bootstrap WITH CHECK(expires_at>now() AND expires_at<=now()+interval '24 hours 1 minute');
GRANT EXECUTE ON FUNCTION ctx_user(),ctx_workspace() TO orchestra_app,orchestra_gate;