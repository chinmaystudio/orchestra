-- Orchestra baseline. Apply atomically with the migration runner. PostgreSQL 17+.
SET LOCAL search_path = pg_catalog, public;
-- NOLOGIN capability roles: deployment principals are provisioned separately.
DO $$ DECLARE n text; BEGIN
  FOREACH n IN ARRAY ARRAY['orchestra_app','orchestra_auth','orchestra_worker','orchestra_gate','orchestra_bootstrap'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=n) THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT',n); END IF;
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=n AND (rolsuper OR rolbypassrls OR rolcanlogin)) THEN RAISE EXCEPTION 'Unsafe capability role: %',n; END IF;
  END LOOP;
END $$;
-- PG 16+ non-superuser role creators may receive ADMIN without INHERIT/SET.
-- Only the dedicated migration principal may assume the nonlogin gate owner.
DO $$ BEGIN
 IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AND NOT pg_has_role(current_user,'orchestra_gate','USAGE') THEN
   EXECUTE format('GRANT orchestra_gate TO %I WITH INHERIT TRUE, SET TRUE', current_user);
 END IF;
END $$;
SET LOCAL search_path = public, pg_catalog;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO orchestra_app,orchestra_worker,orchestra_auth,orchestra_gate,orchestra_bootstrap;
CREATE TABLE users (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL CHECK (length(email) BETWEEN 3 AND 320), display_name text NOT NULL, avatar_url text, theme text NOT NULL DEFAULT 'system' CHECK(theme IN ('system','light','dark')), created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_uq ON users(lower(email));
CREATE TABLE oauth_identities (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), issuer text NOT NULL, subject text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(issuer,subject)
);

CREATE TABLE oauth_transactions (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), state_hash text NOT NULL UNIQUE, nonce text NOT NULL, pkce_verifier text NOT NULL, browser_hash text NOT NULL, expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), token_hash text NOT NULL UNIQUE, csrf_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz, reauthenticated_at timestamptz
);

CREATE TABLE passkeys (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), credential_id text NOT NULL UNIQUE, public_key bytea NOT NULL, counter bigint NOT NULL DEFAULT 0 CHECK(counter>=0), transports text[], created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recovery_codes (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), code_hash text NOT NULL UNIQUE, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE owner_bootstraps (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL,workspace_name text NOT NULL,expires_at timestamptz NOT NULL,consumed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX pending_owner_email ON owner_bootstraps(lower(email)) WHERE consumed_at IS NULL;
CREATE TABLE workspaces (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160), time_zone text NOT NULL DEFAULT 'UTC', created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  user_id uuid NOT NULL REFERENCES users(id),role text NOT NULL CHECK(role IN ('owner','admin','manager','employee')),status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),hr_access boolean NOT NULL DEFAULT false, UNIQUE(workspace_id,user_id)
);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  email text NOT NULL,role text NOT NULL CHECK(role IN ('admin','manager','employee')),token_hash text UNIQUE NOT NULL, expires_at timestamptz NOT NULL,created_by uuid NOT NULL,accepted_at timestamptz,revoked_at timestamptz, FOREIGN KEY(workspace_id,created_by) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),archived_at timestamptz, UNIQUE(workspace_id,name)
);

CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  user_id uuid,employee_code text NOT NULL,display_name text NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 160),title text NOT NULL DEFAULT '',start_date date NOT NULL DEFAULT current_date,manager_id uuid,active boolean NOT NULL DEFAULT true, UNIQUE(workspace_id,employee_code),UNIQUE(workspace_id,user_id),CHECK(manager_id IS DISTINCT FROM id),FOREIGN KEY (workspace_id,manager_id) REFERENCES employees(workspace_id,id) ,FOREIGN KEY(workspace_id,user_id) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE employee_department_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  employee_id uuid NOT NULL,department_id uuid NOT NULL,starts_on date NOT NULL,ends_on date, CHECK(ends_on IS NULL OR ends_on>starts_on),FOREIGN KEY (workspace_id,employee_id) REFERENCES employees(workspace_id,id) ,FOREIGN KEY (workspace_id,department_id) REFERENCES departments(workspace_id,id) 
);

CREATE UNIQUE INDEX employee_open_department ON employee_department_history(workspace_id,employee_id) WHERE ends_on IS NULL;
CREATE TABLE department_managers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  department_id uuid NOT NULL,employee_id uuid NOT NULL, UNIQUE(workspace_id,department_id,employee_id),FOREIGN KEY (workspace_id,department_id) REFERENCES departments(workspace_id,id) , FOREIGN KEY (workspace_id,employee_id) REFERENCES employees(workspace_id,id) 
);

CREATE TABLE private_employee_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  employee_id uuid NOT NULL, field_key text NOT NULL,encrypted_value bytea NOT NULL,key_version integer NOT NULL DEFAULT 1, UNIQUE(workspace_id,employee_id,field_key), FOREIGN KEY (workspace_id,employee_id) REFERENCES employees(workspace_id,id) 
);

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),description text NOT NULL DEFAULT '',archived_at timestamptz,created_by uuid NOT NULL, FOREIGN KEY(workspace_id,created_by) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  project_id uuid NOT NULL,user_id uuid NOT NULL, UNIQUE(workspace_id,project_id,user_id),FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ,FOREIGN KEY(workspace_id,user_id) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  name text NOT NULL,department_id uuid NOT NULL,supervisor_id uuid NOT NULL,status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','archived')),purpose text NOT NULL DEFAULT '',FOREIGN KEY (workspace_id,department_id) REFERENCES departments(workspace_id,id) ,FOREIGN KEY (workspace_id,supervisor_id) REFERENCES employees(workspace_id,id) 
);

CREATE TABLE agent_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  agent_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),instructions text NOT NULL,model text NOT NULL,approval_policy text NOT NULL DEFAULT 'human_review',daily_token_limit integer NOT NULL DEFAULT 0 CHECK(daily_token_limit>=0), UNIQUE(workspace_id,agent_id,version),FOREIGN KEY (workspace_id,agent_id) REFERENCES agents(workspace_id,id) 
);

CREATE TABLE agent_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  agent_version_id uuid NOT NULL,tool_name text NOT NULL,UNIQUE(workspace_id,agent_version_id,tool_name),FOREIGN KEY (workspace_id,agent_version_id) REFERENCES agent_versions(workspace_id,id) 
);

CREATE TABLE project_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  project_id uuid NOT NULL,agent_id uuid NOT NULL,UNIQUE(workspace_id,project_id,agent_id),FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ,FOREIGN KEY (workspace_id,agent_id) REFERENCES agents(workspace_id,id) 
);

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  project_id uuid NOT NULL, department_id uuid, parent_id uuid, reviewer_id uuid, title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 300),description text NOT NULL DEFAULT '',status text NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','in_progress','blocked','in_review','done')),priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),due_date date,version integer NOT NULL DEFAULT 1 CHECK(version>=1),created_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,project_id,id), CHECK(parent_id IS DISTINCT FROM id),FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ,FOREIGN KEY (workspace_id,department_id) REFERENCES departments(workspace_id,id) ,FOREIGN KEY(workspace_id,project_id,parent_id) REFERENCES tasks(workspace_id,project_id,id),FOREIGN KEY(workspace_id,reviewer_id) REFERENCES memberships(workspace_id,user_id),FOREIGN KEY(workspace_id,created_by) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE task_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  task_id uuid NOT NULL,employee_id uuid,agent_id uuid,assigned_by uuid NOT NULL,started_at timestamptz NOT NULL DEFAULT now(),ended_at timestamptz, CHECK(num_nonnulls(employee_id,agent_id)=1),CHECK(ended_at IS NULL OR ended_at>=started_at),FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) ,FOREIGN KEY (workspace_id,agent_id) REFERENCES agents(workspace_id,id) ,FOREIGN KEY (workspace_id,employee_id) REFERENCES employees(workspace_id,id) ,FOREIGN KEY(workspace_id,assigned_by) REFERENCES memberships(workspace_id,user_id)
);

CREATE UNIQUE INDEX one_current_assignee ON task_assignments(workspace_id,task_id) WHERE ended_at IS NULL;
CREATE TABLE task_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  task_id uuid NOT NULL,depends_on_id uuid NOT NULL, CHECK(task_id<>depends_on_id),UNIQUE(workspace_id,task_id,depends_on_id),FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) ,FOREIGN KEY (workspace_id,depends_on_id) REFERENCES tasks(workspace_id,id) 
);

CREATE TABLE task_collaborators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  task_id uuid NOT NULL,employee_id uuid,agent_id uuid,CHECK(num_nonnulls(employee_id,agent_id)=1), UNIQUE NULLS NOT DISTINCT(workspace_id,task_id,employee_id,agent_id),FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) ,FOREIGN KEY (workspace_id,employee_id) REFERENCES employees(workspace_id,id) ,FOREIGN KEY (workspace_id,agent_id) REFERENCES agents(workspace_id,id) 
);

CREATE TABLE task_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  task_id uuid NOT NULL,actor_user_id uuid,actor_agent_id uuid,event_type text NOT NULL,payload jsonb NOT NULL DEFAULT '{}', CHECK(num_nonnulls(actor_user_id,actor_agent_id)=1), FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) ,FOREIGN KEY (workspace_id,actor_agent_id) REFERENCES agents(workspace_id,id) ,FOREIGN KEY(workspace_id,actor_user_id) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  task_id uuid NOT NULL, UNIQUE(workspace_id,task_id), FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) 
);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  thread_id uuid NOT NULL,author_user_id uuid,author_agent_id uuid, body text NOT NULL CHECK(length(body) BETWEEN 1 AND 65536), CHECK(num_nonnulls(author_user_id,author_agent_id)=1),FOREIGN KEY (workspace_id,thread_id) REFERENCES threads(workspace_id,id) ,FOREIGN KEY (workspace_id,author_agent_id) REFERENCES agents(workspace_id,id) ,FOREIGN KEY(workspace_id,author_user_id) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  project_id uuid NOT NULL,task_id uuid,uploaded_by uuid NOT NULL,file_name text NOT NULL,mime_type text NOT NULL CHECK(mime_type IN ('text/plain','text/markdown')),content text NOT NULL CHECK(octet_length(content)<=262144),approved_at timestamptz,approved_by uuid,FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ,FOREIGN KEY(workspace_id,project_id,task_id) REFERENCES tasks(workspace_id,project_id,id),FOREIGN KEY(workspace_id,uploaded_by) REFERENCES memberships(workspace_id,user_id),FOREIGN KEY(workspace_id,approved_by) REFERENCES memberships(workspace_id,user_id)
);

CREATE TABLE deliverables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  task_id uuid NOT NULL,title text NOT NULL, FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) 
);

CREATE TABLE deliverable_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  deliverable_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),body text NOT NULL,source_refs jsonb NOT NULL DEFAULT '[]',UNIQUE(workspace_id,deliverable_id,version),FOREIGN KEY (workspace_id,deliverable_id) REFERENCES deliverables(workspace_id,id) 
);

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  deliverable_version_id uuid NOT NULL,reviewer_id uuid NOT NULL,requested_by uuid NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','changes_requested','rejected','superseded')),decision_note text,decided_at timestamptz, FOREIGN KEY (workspace_id,deliverable_version_id) REFERENCES deliverable_versions(workspace_id,id) ,FOREIGN KEY(workspace_id,reviewer_id) REFERENCES memberships(workspace_id,user_id),FOREIGN KEY(workspace_id,requested_by) REFERENCES memberships(workspace_id,user_id),CHECK((status='pending')=(decided_at IS NULL))
);

CREATE UNIQUE INDEX pending_version_review ON reviews(workspace_id,deliverable_version_id) WHERE status='pending';
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,id),
  user_id uuid NOT NULL,task_id uuid,event_type text NOT NULL,read_at timestamptz,FOREIGN KEY (workspace_id,task_id) REFERENCES tasks(workspace_id,id) ,FOREIGN KEY(workspace_id,user_id) REFERENCES memberships(workspace_id,user_id)
);
