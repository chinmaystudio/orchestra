-- Run with psql interactively in a NEW local Orchestra database AFTER migrations.
-- A second run deliberately aborts. Do not use this local script on a managed or production database.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'orchestra_local' OR to_regclass('public.orchestra_migrations') IS NULL THEN RAISE EXCEPTION 'Expected migrated orchestra_local'; END IF; END $$;
BEGIN;
CREATE ROLE orchestra_local_app_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE orchestra_local_auth_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE orchestra_local_work_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE orchestra_local_bootstrap_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT orchestra_app TO orchestra_local_app_login;
GRANT orchestra_auth TO orchestra_local_auth_login;
GRANT orchestra_worker TO orchestra_local_work_login;
GRANT orchestra_bootstrap TO orchestra_local_bootstrap_login;
COMMIT;
-- Use psql's password prompt rather than typed SQL to keep passwords out of history.
\password orchestra_local_app_login
\password orchestra_local_auth_login
\password orchestra_local_work_login
\password orchestra_local_bootstrap_login
