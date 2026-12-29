-- This project must own its database. Harden only the CURRENT migrator's object defaults.
-- Defaults can be global or per-schema; a per-schema REVOKE alone cannot cancel a global grant.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
DO $$ DECLARE r text; k text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE CREATE ON SCHEMA public FROM %I',r);
     IF has_schema_privilege(r,'public','CREATE') THEN RAISE EXCEPTION 'Data API role % retains CREATE on public',r;END IF;
     FOREACH k IN ARRAY ARRAY['TABLES','SEQUENCES','FUNCTIONS'] LOOP
       EXECUTE format('ALTER DEFAULT PRIVILEGES REVOKE ALL ON %s FROM %I',k,r);
       EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON %s FROM %I',k,r);
     END LOOP;
   END IF;
 END LOOP;
END $$;