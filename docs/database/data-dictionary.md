# Orchestra data dictionary

Generated from the PostgreSQL catalog after the versioned Orchestra migrations, on a synthetic local database. Reproduce with `node test/run-postgres.mjs --dictionary` from `packages/db`. Required excludes nullable columns. Each listed constraint is the database-enforced definition.

[Relationship map and normalization](./README.md)

## agent_tools

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id); UNIQUE (workspace_id, agent_version_id, tool_name); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| agent_version_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id); UNIQUE (workspace_id, agent_version_id, tool_name) |
| tool_name | text | yes | — | UNIQUE (workspace_id, agent_version_id, tool_name) |

## agent_versions

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, agent_id, id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); UNIQUE (workspace_id, agent_id, id); UNIQUE (workspace_id, agent_id, version); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| agent_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); UNIQUE (workspace_id, agent_id, id); UNIQUE (workspace_id, agent_id, version) |
| version | integer | yes | — | CHECK (version > 0); UNIQUE (workspace_id, agent_id, version) |
| instructions | text | yes | — | — |
| model | text | yes | — | — |
| approval_policy | text | yes | 'human_review'::text | — |
| daily_token_limit | integer | yes | 0 | CHECK (daily_token_limit >= 0) |

## agents

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, supervisor_id) REFERENCES employees(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| name | text | yes | — | — |
| department_id | uuid | yes | — | FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id) |
| supervisor_id | uuid | yes | — | FOREIGN KEY (workspace_id, supervisor_id) REFERENCES employees(workspace_id, id) |
| status | text | yes | 'active'::text | CHECK (status = ANY (ARRAY['active'::text, 'paused'::text, 'archived'::text])) |
| purpose | text | yes | ''::text | — |

## attachments

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, approved_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id); FOREIGN KEY (workspace_id, project_id, task_id) REFERENCES tasks(workspace_id, project_id, id); FOREIGN KEY (workspace_id, uploaded_by) REFERENCES memberships(workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| project_id | uuid | yes | — | FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id); FOREIGN KEY (workspace_id, project_id, task_id) REFERENCES tasks(workspace_id, project_id, id) |
| task_id | uuid | no | — | FOREIGN KEY (workspace_id, project_id, task_id) REFERENCES tasks(workspace_id, project_id, id) |
| uploaded_by | uuid | yes | — | FOREIGN KEY (workspace_id, uploaded_by) REFERENCES memberships(workspace_id, user_id) |
| file_name | text | yes | — | — |
| mime_type | text | yes | — | CHECK (mime_type = ANY (ARRAY['text/plain'::text, 'text/markdown'::text])) |
| content | text | yes | — | CHECK (octet_length(content) <= 262144) |
| approved_at | timestamp with time zone | no | — | — |
| approved_by | uuid | no | — | FOREIGN KEY (workspace_id, approved_by) REFERENCES memberships(workspace_id, user_id) |

## audit_events

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, actor_agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id, actor_user_id) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| actor_user_id | uuid | no | — | CHECK (num_nonnulls(actor_user_id, actor_agent_id) <= 1); FOREIGN KEY (workspace_id, actor_user_id) REFERENCES memberships(workspace_id, user_id) |
| actor_agent_id | uuid | no | — | CHECK (num_nonnulls(actor_user_id, actor_agent_id) <= 1); FOREIGN KEY (workspace_id, actor_agent_id) REFERENCES agents(workspace_id, id) |
| event_type | text | yes | — | — |
| details | jsonb | yes | '{}'::jsonb | — |

## auth_security_events

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| user_id | uuid | yes | — | FOREIGN KEY (user_id) REFERENCES users(id) |
| event_type | text | yes | — | CHECK (length(event_type) >= 1 AND length(event_type) <= 100) |
| created_at | timestamp with time zone | yes | now() | — |

## checkpoints

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, deliverable_version_id) REFERENCES deliverable_versions(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, operation_id); FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| run_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| step_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| operation_id | text | yes | — | UNIQUE (workspace_id, operation_id) |
| state | jsonb | yes | '{}'::jsonb | — |
| deliverable_version_id | uuid | no | — | FOREIGN KEY (workspace_id, deliverable_version_id) REFERENCES deliverable_versions(workspace_id, id) |

## deliverable_versions

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, deliverable_id) REFERENCES deliverables(workspace_id, id); UNIQUE (workspace_id, deliverable_id, version); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| deliverable_id | uuid | yes | — | FOREIGN KEY (workspace_id, deliverable_id) REFERENCES deliverables(workspace_id, id); UNIQUE (workspace_id, deliverable_id, version) |
| version | integer | yes | — | CHECK (version > 0); UNIQUE (workspace_id, deliverable_id, version) |
| body | text | yes | — | — |
| source_refs | jsonb | yes | '[]'::jsonb | — |

## deliverables

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| task_id | uuid | yes | — | FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| title | text | yes | — | — |

## department_managers

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | UNIQUE (workspace_id, department_id, employee_id); FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| department_id | uuid | yes | — | UNIQUE (workspace_id, department_id, employee_id); FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id) |
| employee_id | uuid | yes | — | UNIQUE (workspace_id, department_id, employee_id); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id) |

## departments

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, name) |
| created_at | timestamp with time zone | yes | now() | — |
| name | text | yes | — | CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 160); UNIQUE (workspace_id, name) |
| archived_at | timestamp with time zone | no | — | — |

## employee_department_history

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | EXCLUDE USING gist (workspace_id WITH =, employee_id WITH =, daterange(starts_on, ends_on, '[)'::text) WITH &&); FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| employee_id | uuid | yes | — | EXCLUDE USING gist (workspace_id WITH =, employee_id WITH =, daterange(starts_on, ends_on, '[)'::text) WITH &&); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id) |
| department_id | uuid | yes | — | FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id) |
| starts_on | date | yes | — | CHECK (ends_on IS NULL OR ends_on > starts_on) |
| ends_on | date | no | — | CHECK (ends_on IS NULL OR ends_on > starts_on) |

## employees

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | CHECK (manager_id IS DISTINCT FROM id); PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | UNIQUE (workspace_id, employee_code); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, manager_id) REFERENCES employees(workspace_id, id); FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id); UNIQUE (workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| user_id | uuid | no | — | FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id); UNIQUE (workspace_id, user_id) |
| employee_code | text | yes | — | UNIQUE (workspace_id, employee_code) |
| display_name | text | yes | — | CHECK (length(TRIM(BOTH FROM display_name)) >= 1 AND length(TRIM(BOTH FROM display_name)) <= 160) |
| title | text | yes | ''::text | — |
| start_date | date | yes | CURRENT_DATE | — |
| manager_id | uuid | no | — | CHECK (manager_id IS DISTINCT FROM id); FOREIGN KEY (workspace_id, manager_id) REFERENCES employees(workspace_id, id) |
| active | boolean | yes | true | — |

## idempotency_keys

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id); UNIQUE (workspace_id, user_id, route, key) |
| created_at | timestamp with time zone | yes | now() | — |
| user_id | uuid | yes | — | FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id); UNIQUE (workspace_id, user_id, route, key) |
| route | text | yes | — | UNIQUE (workspace_id, user_id, route, key) |
| key | text | yes | — | UNIQUE (workspace_id, user_id, route, key) |
| request_hash | text | yes | — | — |
| response | jsonb | no | — | — |
| expires_at | timestamp with time zone | yes | — | — |

## invitations

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| email | text | yes | — | — |
| role | text | yes | — | CHECK (role = ANY (ARRAY['admin'::text, 'manager'::text, 'employee'::text])) |
| token_hash | text | yes | — | UNIQUE (token_hash) |
| expires_at | timestamp with time zone | yes | — | — |
| created_by | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id) |
| accepted_at | timestamp with time zone | no | — | — |
| revoked_at | timestamp with time zone | no | — | — |

## jobs

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, operation_id); FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| run_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| step_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| operation_id | text | yes | — | UNIQUE (workspace_id, operation_id) |
| status | text | yes | 'queued'::text | CHECK ((status = 'leased'::text) = (lease_until IS NOT NULL)); CHECK (status = ANY (ARRAY['queued'::text, 'leased'::text, 'complete'::text, 'dead_letter'::text, 'cancelled'::text])) |
| available_at | timestamp with time zone | yes | now() | — |
| lease_until | timestamp with time zone | no | — | CHECK ((status = 'leased'::text) = (lease_until IS NOT NULL)) |
| fence | bigint | yes | 0 | — |
| attempt_no | integer | yes | 0 | CHECK (attempt_no >= 0) |
| max_attempts | integer | yes | 4 | CHECK (max_attempts >= 1 AND max_attempts <= 8) |
| error_code | text | no | — | — |

## memberships

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| user_id | uuid | yes | — | FOREIGN KEY (user_id) REFERENCES users(id); UNIQUE (workspace_id, user_id) |
| role | text | yes | — | CHECK (role = ANY (ARRAY['owner'::text, 'admin'::text, 'manager'::text, 'employee'::text])) |
| status | text | yes | 'active'::text | CHECK (status = ANY (ARRAY['active'::text, 'suspended'::text])) |
| hr_access | boolean | yes | false | — |

## messages

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, author_agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id, author_user_id) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, thread_id) REFERENCES threads(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| thread_id | uuid | yes | — | FOREIGN KEY (workspace_id, thread_id) REFERENCES threads(workspace_id, id) |
| author_user_id | uuid | no | — | CHECK (num_nonnulls(author_user_id, author_agent_id) = 1); FOREIGN KEY (workspace_id, author_user_id) REFERENCES memberships(workspace_id, user_id) |
| author_agent_id | uuid | no | — | CHECK (num_nonnulls(author_user_id, author_agent_id) = 1); FOREIGN KEY (workspace_id, author_agent_id) REFERENCES agents(workspace_id, id) |
| body | text | yes | — | CHECK (length(body) >= 1 AND length(body) <= 65536) |

## notifications

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id); FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| user_id | uuid | yes | — | FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id) |
| task_id | uuid | no | — | FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| event_type | text | yes | — | — |
| read_at | timestamp with time zone | no | — | — |

## oauth_identities

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| user_id | uuid | yes | — | FOREIGN KEY (user_id) REFERENCES users(id) |
| issuer | text | yes | — | UNIQUE (issuer, subject) |
| subject | text | yes | — | UNIQUE (issuer, subject) |
| created_at | timestamp with time zone | yes | now() | — |

## oauth_transactions

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| state_hash | text | yes | — | UNIQUE (state_hash) |
| nonce | text | yes | — | — |
| pkce_verifier | text | yes | — | — |
| browser_hash | text | yes | — | — |
| expires_at | timestamp with time zone | yes | — | — |
| consumed_at | timestamp with time zone | no | — | — |
| created_at | timestamp with time zone | yes | now() | — |

## owner_bootstraps

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| email | text | yes | — | — |
| workspace_name | text | yes | — | — |
| expires_at | timestamp with time zone | yes | — | — |
| consumed_at | timestamp with time zone | no | — | — |
| created_at | timestamp with time zone | yes | now() | — |

## passkeys

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| user_id | uuid | yes | — | FOREIGN KEY (user_id) REFERENCES users(id) |
| credential_id | text | yes | — | UNIQUE (credential_id) |
| public_key | bytea | yes | — | — |
| counter | bigint | yes | 0 | CHECK (counter >= 0) |
| transports | text[] | no | — | — |
| created_at | timestamp with time zone | yes | now() | — |

## private_employee_fields

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | UNIQUE (workspace_id, employee_id, field_key); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| employee_id | uuid | yes | — | UNIQUE (workspace_id, employee_id, field_key); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id) |
| field_key | text | yes | — | UNIQUE (workspace_id, employee_id, field_key) |
| encrypted_value | bytea | yes | — | — |
| key_version | integer | yes | 1 | — |

## project_agents

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, project_id, agent_id); FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| project_id | uuid | yes | — | UNIQUE (workspace_id, project_id, agent_id); FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) |
| agent_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); UNIQUE (workspace_id, project_id, agent_id) |

## project_members

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id); UNIQUE (workspace_id, project_id, user_id); FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| project_id | uuid | yes | — | FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id); UNIQUE (workspace_id, project_id, user_id) |
| user_id | uuid | yes | — | UNIQUE (workspace_id, project_id, user_id); FOREIGN KEY (workspace_id, user_id) REFERENCES memberships(workspace_id, user_id) |

## projects

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| name | text | yes | — | CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 200) |
| description | text | yes | ''::text | — |
| archived_at | timestamp with time zone | no | — | — |
| created_by | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id) |

## recovery_codes

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| user_id | uuid | yes | — | FOREIGN KEY (user_id) REFERENCES users(id) |
| code_hash | text | yes | — | UNIQUE (code_hash) |
| used_at | timestamp with time zone | no | — | — |
| created_at | timestamp with time zone | yes | now() | — |

## reviews

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, deliverable_version_id) REFERENCES deliverable_versions(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, requested_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id, reviewer_id) REFERENCES memberships(workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| deliverable_version_id | uuid | yes | — | FOREIGN KEY (workspace_id, deliverable_version_id) REFERENCES deliverable_versions(workspace_id, id) |
| reviewer_id | uuid | yes | — | FOREIGN KEY (workspace_id, reviewer_id) REFERENCES memberships(workspace_id, user_id) |
| requested_by | uuid | yes | — | FOREIGN KEY (workspace_id, requested_by) REFERENCES memberships(workspace_id, user_id) |
| status | text | yes | 'pending'::text | CHECK ((status = 'pending'::text) = (decided_at IS NULL)); CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'changes_requested'::text, 'rejected'::text, 'superseded'::text])) |
| decision_note | text | no | — | — |
| decided_at | timestamp with time zone | no | — | CHECK ((status = 'pending'::text) = (decided_at IS NULL)) |

## run_steps

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, run_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, operation_id); FOREIGN KEY (workspace_id, run_id) REFERENCES runs(workspace_id, id); UNIQUE (workspace_id, run_id, id); UNIQUE (workspace_id, run_id, step_index, iteration); FOREIGN KEY (workspace_id, workflow_step_id) REFERENCES workflow_steps(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| run_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id) REFERENCES runs(workspace_id, id); UNIQUE (workspace_id, run_id, id); UNIQUE (workspace_id, run_id, step_index, iteration) |
| workflow_step_id | uuid | no | — | FOREIGN KEY (workspace_id, workflow_step_id) REFERENCES workflow_steps(workspace_id, id) |
| agent_version_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id) |
| step_index | integer | yes | — | CHECK (step_index >= 0); UNIQUE (workspace_id, run_id, step_index, iteration) |
| iteration | integer | yes | 1 | CHECK (iteration > 0); UNIQUE (workspace_id, run_id, step_index, iteration) |
| status | text | yes | 'queued'::text | CHECK (status = ANY (ARRAY['queued'::text, 'running'::text, 'waiting_for_review'::text, 'failed'::text, 'cancelled'::text, 'complete'::text])) |
| operation_id | text | yes | — | UNIQUE (workspace_id, operation_id) |

## runs

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, project_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id, agent_version_id) REFERENCES agent_versions(workspace_id, agent_id, id); FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, initiator_id) REFERENCES memberships(workspace_id, user_id); UNIQUE (workspace_id, initiator_id, idempotency_key); UNIQUE (workspace_id, project_id, id); FOREIGN KEY (workspace_id, project_id, task_id) REFERENCES tasks(workspace_id, project_id, id); FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| project_id | uuid | yes | — | UNIQUE (workspace_id, project_id, id); FOREIGN KEY (workspace_id, project_id, task_id) REFERENCES tasks(workspace_id, project_id, id) |
| task_id | uuid | yes | — | FOREIGN KEY (workspace_id, project_id, task_id) REFERENCES tasks(workspace_id, project_id, id) |
| initiator_id | uuid | yes | — | FOREIGN KEY (workspace_id, initiator_id) REFERENCES memberships(workspace_id, user_id); UNIQUE (workspace_id, initiator_id, idempotency_key) |
| agent_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id, agent_version_id) REFERENCES agent_versions(workspace_id, agent_id, id); FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) |
| agent_version_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id, agent_version_id) REFERENCES agent_versions(workspace_id, agent_id, id); FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id) |
| workflow_id | uuid | no | — | FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) |
| status | text | yes | 'queued'::text | CHECK (status = ANY (ARRAY['queued'::text, 'running'::text, 'waiting_for_review'::text, 'failed'::text, 'cancelled'::text, 'complete'::text])) |
| updated_at | timestamp with time zone | yes | now() | — |
| error_code | text | no | — | — |
| idempotency_key | text | no | — | UNIQUE (workspace_id, initiator_id, idempotency_key) |
| input | jsonb | yes | '{}'::jsonb | CHECK (jsonb_typeof(input) = 'object'::text AND octet_length(input::text) <= 262144) |

## sessions

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| user_id | uuid | yes | — | FOREIGN KEY (user_id) REFERENCES users(id) |
| token_hash | text | yes | — | UNIQUE (token_hash) |
| csrf_hash | text | yes | — | — |
| created_at | timestamp with time zone | yes | now() | — |
| last_seen_at | timestamp with time zone | yes | now() | — |
| expires_at | timestamp with time zone | yes | — | — |
| revoked_at | timestamp with time zone | no | — | — |
| reauthenticated_at | timestamp with time zone | no | — | — |
| passkey_verified_at | timestamp with time zone | no | — | — |

## task_assignments

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id, assigned_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| task_id | uuid | yes | — | FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| employee_id | uuid | no | — | CHECK (num_nonnulls(employee_id, agent_id) = 1); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id) |
| agent_id | uuid | no | — | CHECK (num_nonnulls(employee_id, agent_id) = 1); FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) |
| assigned_by | uuid | yes | — | FOREIGN KEY (workspace_id, assigned_by) REFERENCES memberships(workspace_id, user_id) |
| started_at | timestamp with time zone | yes | now() | CHECK (ended_at IS NULL OR ended_at >= started_at) |
| ended_at | timestamp with time zone | no | — | CHECK (ended_at IS NULL OR ended_at >= started_at) |

## task_collaborators

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE NULLS NOT DISTINCT (workspace_id, task_id, employee_id, agent_id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| task_id | uuid | yes | — | UNIQUE NULLS NOT DISTINCT (workspace_id, task_id, employee_id, agent_id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| employee_id | uuid | no | — | CHECK (num_nonnulls(employee_id, agent_id) = 1); FOREIGN KEY (workspace_id, employee_id) REFERENCES employees(workspace_id, id); UNIQUE NULLS NOT DISTINCT (workspace_id, task_id, employee_id, agent_id) |
| agent_id | uuid | no | — | CHECK (num_nonnulls(employee_id, agent_id) = 1); FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id); UNIQUE NULLS NOT DISTINCT (workspace_id, task_id, employee_id, agent_id) |

## task_dependencies

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, depends_on_id) REFERENCES tasks(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, task_id, depends_on_id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| task_id | uuid | yes | — | CHECK (task_id <> depends_on_id); UNIQUE (workspace_id, task_id, depends_on_id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| depends_on_id | uuid | yes | — | CHECK (task_id <> depends_on_id); FOREIGN KEY (workspace_id, depends_on_id) REFERENCES tasks(workspace_id, id); UNIQUE (workspace_id, task_id, depends_on_id) |

## task_events

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, actor_agent_id) REFERENCES agents(workspace_id, id); FOREIGN KEY (workspace_id, actor_user_id) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| task_id | uuid | yes | — | FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) |
| actor_user_id | uuid | no | — | CHECK (num_nonnulls(actor_user_id, actor_agent_id) = 1); FOREIGN KEY (workspace_id, actor_user_id) REFERENCES memberships(workspace_id, user_id) |
| actor_agent_id | uuid | no | — | CHECK (num_nonnulls(actor_user_id, actor_agent_id) = 1); FOREIGN KEY (workspace_id, actor_agent_id) REFERENCES agents(workspace_id, id) |
| event_type | text | yes | — | — |
| payload | jsonb | yes | '{}'::jsonb | — |

## tasks

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | CHECK (parent_id IS DISTINCT FROM id); PRIMARY KEY (id); UNIQUE (workspace_id, id); UNIQUE (workspace_id, project_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id); UNIQUE (workspace_id, project_id, id); FOREIGN KEY (workspace_id, project_id, parent_id) REFERENCES tasks(workspace_id, project_id, id); FOREIGN KEY (workspace_id, reviewer_id) REFERENCES memberships(workspace_id, user_id) |
| created_at | timestamp with time zone | yes | now() | — |
| project_id | uuid | yes | — | FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id); UNIQUE (workspace_id, project_id, id); FOREIGN KEY (workspace_id, project_id, parent_id) REFERENCES tasks(workspace_id, project_id, id) |
| department_id | uuid | no | — | FOREIGN KEY (workspace_id, department_id) REFERENCES departments(workspace_id, id) |
| parent_id | uuid | no | — | CHECK (parent_id IS DISTINCT FROM id); FOREIGN KEY (workspace_id, project_id, parent_id) REFERENCES tasks(workspace_id, project_id, id) |
| reviewer_id | uuid | no | — | FOREIGN KEY (workspace_id, reviewer_id) REFERENCES memberships(workspace_id, user_id) |
| title | text | yes | — | CHECK (length(TRIM(BOTH FROM title)) >= 1 AND length(TRIM(BOTH FROM title)) <= 300) |
| description | text | yes | ''::text | — |
| status | text | yes | 'todo'::text | CHECK (status = ANY (ARRAY['todo'::text, 'in_progress'::text, 'blocked'::text, 'in_review'::text, 'done'::text])) |
| priority | text | yes | 'normal'::text | CHECK (priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'urgent'::text])) |
| due_date | date | no | — | — |
| version | integer | yes | 1 | CHECK (version >= 1) |
| created_by | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id) |
| updated_at | timestamp with time zone | yes | now() | — |

## threads

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id); UNIQUE (workspace_id, task_id) |
| created_at | timestamp with time zone | yes | now() | — |
| task_id | uuid | yes | — | FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id); UNIQUE (workspace_id, task_id) |

## tool_calls

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| run_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| step_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| tool_name | text | yes | — | — |
| outcome | text | yes | — | — |
| source_ids | uuid[] | yes | '{}'::uuid[] | — |

## usage_ledger

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | UNIQUE (workspace_id, attempt_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| run_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| step_id | uuid | yes | — | FOREIGN KEY (workspace_id, run_id, step_id) REFERENCES run_steps(workspace_id, run_id, id) |
| attempt_id | uuid | yes | — | UNIQUE (workspace_id, attempt_id) |
| reserved_tokens | integer | yes | — | CHECK (settled_tokens >= 0 AND settled_tokens <= reserved_tokens); CHECK (reserved_tokens > 0) |
| settled_tokens | integer | no | — | CHECK (settled_tokens >= 0 AND settled_tokens <= reserved_tokens) |
| usage_date | date | yes | ((now() AT TIME ZONE 'UTC'::text))::date | — |
| settled_at | timestamp with time zone | no | — | — |

## users

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| email | text | yes | — | CHECK (length(email) >= 3 AND length(email) <= 320) |
| display_name | text | yes | — | — |
| avatar_url | text | no | — | — |
| theme | text | yes | 'system'::text | CHECK (theme = ANY (ARRAY['system'::text, 'light'::text, 'dark'::text])) |
| created_at | timestamp with time zone | yes | now() | — |

## webauthn_challenges

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| session_id | uuid | yes | — | FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE; UNIQUE (session_id, purpose) |
| purpose | text | yes | — | CHECK (purpose = ANY (ARRAY['register'::text, 'authenticate'::text])); UNIQUE (session_id, purpose) |
| challenge | text | yes | — | — |
| expires_at | timestamp with time zone | yes | — | — |

## workflow_steps

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id); UNIQUE (workspace_id, workflow_id, step_index) |
| created_at | timestamp with time zone | yes | now() | — |
| workflow_id | uuid | yes | — | FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id); UNIQUE (workspace_id, workflow_id, step_index) |
| step_index | integer | yes | — | CHECK (step_index >= 0); UNIQUE (workspace_id, workflow_id, step_index) |
| agent_version_id | uuid | yes | — | FOREIGN KEY (workspace_id, agent_version_id) REFERENCES agent_versions(workspace_id, id) |
| instructions | text | yes | — | — |
| requires_review | boolean | yes | true | — |

## workflows

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id); FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) |
| created_at | timestamp with time zone | yes | now() | — |
| project_id | uuid | yes | — | FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) |
| name | text | yes | — | — |
| created_by | uuid | yes | — | FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, user_id) |

## workspace_budgets

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id); UNIQUE (workspace_id, id) |
| workspace_id | uuid | yes | — | FOREIGN KEY (workspace_id) REFERENCES workspaces(id); UNIQUE (workspace_id, id); UNIQUE (workspace_id) |
| created_at | timestamp with time zone | yes | now() | — |
| daily_token_limit | bigint | yes | 0 | CHECK (daily_token_limit >= 0) |
| active_run_limit | integer | yes | 10 | CHECK (active_run_limit >= 1 AND active_run_limit <= 10) |

## workspaces

| Column | PostgreSQL type | Required | Default | Keys and checks |
|---|---|---|---|---|
| id | uuid | yes | gen_random_uuid() | PRIMARY KEY (id) |
| name | text | yes | — | CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 160) |
| time_zone | text | yes | 'UTC'::text | — |
| created_at | timestamp with time zone | yes | now() | — |
