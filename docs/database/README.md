# Orchestra relational design

This package targets PostgreSQL 17 or newer; local proof uses the official PostgreSQL 17 image. The same migrations are designed for a new dedicated Supabase PostgreSQL project with the `btree_gist` extension. No shared company database, real personnel data, or production credentials are required for the demonstration.

**Entry points**: [physical data dictionary](data-dictionary.md) · [versioned DDL](../../packages/db/migrations) · [six reporting queries](../../packages/db/reports/dbms.sql) · [rollback demonstration](../../packages/db/reports/rollback-demo.sql) · [integration tests](../../packages/db/test).

## Relationships and cardinality

```mermaid
erDiagram
  USERS ||--o{ OAUTH_IDENTITIES : authenticates
  USERS ||--o{ SESSIONS : opens
  USERS ||--o{ PASSKEYS : enrolls
  USERS ||--o{ RECOVERY_CODES : holds
  USERS ||--o{ MEMBERSHIPS : joins
  WORKSPACES ||--o{ MEMBERSHIPS : authorizes
  WORKSPACES ||--o{ INVITATIONS : issues
  WORKSPACES ||--o{ DEPARTMENTS : organizes
  DEPARTMENTS ||--o{ DEPARTMENT_MANAGERS : appoints
  EMPLOYEES ||--o{ DEPARTMENT_MANAGERS : manages
  EMPLOYEES ||--o{ EMPLOYEE_DEPARTMENT_HISTORY : transfers
  DEPARTMENTS ||--o{ EMPLOYEE_DEPARTMENT_HISTORY : receives
  EMPLOYEES ||--o{ PRIVATE_EMPLOYEE_FIELDS : protects
  EMPLOYEES o|--o{ EMPLOYEES : supervises
  WORKSPACES ||--o{ PROJECTS : comprises
  PROJECTS ||--o{ PROJECT_MEMBERS : includes
  MEMBERSHIPS ||--o{ PROJECT_MEMBERS : participates
  PROJECTS ||--o{ PROJECT_AGENTS : enables
  AGENTS ||--o{ PROJECT_AGENTS : participates
  DEPARTMENTS ||--o{ AGENTS : contains
  EMPLOYEES ||--o{ AGENTS : supervises
  AGENTS ||--o{ AGENT_VERSIONS : versions
  AGENT_VERSIONS ||--o{ AGENT_TOOLS : allows
  PROJECTS ||--o{ TASKS : tracks
  TASKS o|--o{ TASKS : parents
  TASKS ||--o{ TASK_DEPENDENCIES : relates
  TASKS ||--o{ TASK_ASSIGNMENTS : assigns
  EMPLOYEES o|--o{ TASK_ASSIGNMENTS : performs
  AGENTS o|--o{ TASK_ASSIGNMENTS : performs
  TASKS ||--o{ TASK_COLLABORATORS : includes
  TASKS ||--o{ TASK_EVENTS : records
  TASKS ||--o| THREADS : discusses
  THREADS ||--o{ MESSAGES : contains
  PROJECTS ||--o{ ATTACHMENTS : contains
  TASKS ||--o{ DELIVERABLES : produces
  DELIVERABLES ||--o{ DELIVERABLE_VERSIONS : versions
  DELIVERABLE_VERSIONS ||--o{ REVIEWS : reviewed
  PROJECTS ||--o{ WORKFLOWS : defines
  WORKFLOWS ||--o{ WORKFLOW_STEPS : orders
  TASKS ||--o{ RUNS : executes
  RUNS ||--o{ RUN_STEPS : checkpoints
  RUN_STEPS ||--o{ JOBS : schedules
  RUN_STEPS ||--o{ CHECKPOINTS : commits
  RUN_STEPS ||--o{ TOOL_CALLS : records
  RUN_STEPS ||--o{ USAGE_LEDGER : meters
  WORKSPACES ||--o| WORKSPACE_BUDGETS : limits
  WORKSPACES ||--o{ AUDIT_EVENTS : records
  MEMBERSHIPS ||--o{ NOTIFICATIONS : receives
  MEMBERSHIPS ||--o{ IDEMPOTENCY_KEYS : protects
```

Identity records are global and deliberately inaccessible to the tenant query role. The old OAuth transaction table remains as an unused, backwards-compatible historical schema; deployer-supplied pending owner bootstraps are redeemed only after a verified identity is established. These narrow seed/recovery paths do not join accounts by email.

## Normalization and invariants

* A person, a workspace membership, and a personnel record represent different facts. A real employee may have no login. Email is attached to a user; provider identity is keyed by issuer and subject, not email. Department names, project names and titles aren't copied into assignments.
* Many-to-many participation uses project memberships, project agents, task collaborators and dependencies. Exactly one of employee or agent identifies each assignment; an unassigned task has no open assignment. A partial unique index enforces at most one open primary assignee per task. Reassignment closes the historical record, creates a new one, increments task version and records the event together.
* `employee_department_history` uses half-open date ranges, with a GiST exclusion constraint to prevent overlaps. For current departments query `starts_on <= effective_date AND (ends_on IS NULL OR ends_on > effective_date)`; a future transfer must not appear as today's department. There are no duplicate department names or reporting-chain names stored on employees.
* Workflow definition, pinned agent/model instructions, running step, vendor attempt and output version have different lifecycles. Reviews reference an exact immutable output version; creating a newer version supersedes older pending reviews. A human decision is separate from publishing anything outside Orchestra.
* The relational core models independent facts with keys and join tables, in a 3NF-oriented design. Tenant IDs repeated on references are deliberate security keys, not duplicated business descriptions. Operational JSON describes a confirmed brief, bounded checkpoint, redacted event or immutable source references; do not use it as the canonical employee or project directory.
* Assignment/management cycles and overlapping date ranges are rejected by the database. An app-layer task dependency preview is not a substitute for SQL integrity. A deferred membership trigger protects the last active owner. Business action policies remain the API's responsibility; RLS is defense in depth.

## Reproducible classroom demo

From the repository root:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @orchestra/db test
corepack pnpm --filter @orchestra/db typecheck
corepack pnpm --filter @orchestra/db test:postgres
```

Use the local Docker engine with the official `postgres:17` image previously pulled. The integration harness generates a new named container, disables networking (no host ports), applies PostgreSQL migrations, inserts only synthetic fixture data, exercises job and tenant operations, races independent clients, runs reports, and restores a synthetic dump inside that disposable instance. Cleanup addresses only the container the harness created. To regenerate the physical dictionary, run `node test/run-postgres.mjs --dictionary` inside `packages/db`.

For interactive demonstration, provision a separate local DB, apply the migrations and then apply `packages/db/fixtures/dev.sql` **only to that empty local test DB**, using the dedicated fixture administrator. The fixture includes the six BrightDesk tasks; the API may also offer a separate browser-only visual fixture. Seed SQL is not executed by migrations. Provide a synthetic workspace transaction in psql as follows:

```sql
BEGIN;
SET LOCAL ROLE orchestra_app;
SELECT set_config('app.user_id','20000000-0000-4000-8000-000000000001',true),
       set_config('app.workspace_id','10000000-0000-4000-8000-000000000001',true);
-- e.g., execute packages/db/reports/dbms.sql from this session
ROLLBACK;
```

The test fixture UUIDs are identifiers, **not** proof of identity; APIs must derive context from a verified session. An initial six-row sample may favor sequential scan and sort instead of the larger-data indexes. Refresh table statistics and rerun `EXPLAIN (ANALYZE, BUFFERS)` with representative synthetic production-sized data before asserting throughput.

## Deployment, permission split and operations

Follow the [dedicated Supabase release preflight](supabase.md) before any hosted SQL.

1. Use a **dedicated empty** PostgreSQL database per environment. Verify backup and rollback capability before any real migration. PostgreSQL 17+, `btree_gist`, schema ownership, role creation and the ability to transfer reviewed routine ownership are prerequisites. Capability roles named `orchestra_*` are cluster-global; use independent clusters (a separate dedicated Supabase project per environment) for production versus staging.
2. Apply `pnpm --filter @orchestra/db migrate` outside application request handling, using **MIGRATION_DATABASE_URL** and **ORCHESTRA_MIGRATION_CONFIRM** set to the exact database name. Use a direct TLS connection for migrations; use a pooled runtime connection for requests. The runner locks concurrent migrations, rejects a nonempty unrecognized database, stores checksums, and rolls back each failed migration.
3. Map dedicated DB login principals to **only one** NOLOGIN capability each. `orchestra_app`: authenticated tenant queries; `orchestra_auth`: verified login identity/session management and narrow onboarding routines; `orchestra_worker`: claim-only, no table-wide job reads; `orchestra_bootstrap`: insert pending owner email only. Never grant runtime access to `orchestra_gate`: it is a nonlogin owner of pinned-search-path functions. Never use table owners, superusers, or BYPASSRLS at runtime.
4. `pnpm --filter @orchestra/db bootstrap` accepts BOOTSTRAP_DATABASE_URL, ORCHESTRA_OWNER_EMAIL, ORCHESTRA_WORKSPACE_NAME. It creates an expiring one-use intent. The Supabase email/password flow must verify email and stable provider identity, then call `consume_owner_bootstrap(user_id)` using the auth pool. Other users redeem a workspace/role-bound invitation only after sign-in and confirmation.
5. All request writes are authorized before they reach this package. `withTenant` uses a single checked-out physical client and `set_config(..., true)` inside a transaction; missing active membership fails closed. Never permit arbitrary SQL or permit clients to choose their own authenticated user. Non-local DSNs in the package helpers require TLS `sslmode=verify-full`.
6. A job claimant cannot request a particular tenant. A successful claim carries a fresh fence and a two-minute lease. The executor checks per-user/per-project permissions again before each step and before commit. Keep model calls outside database transactions. Close the step and enqueue any successor atomically; unique operation IDs plus the fence protect duplicate writes. Expired reservations count as fully used pending explicit reconciliation. The API must bound model call duration and output to fit the lease/reservation.
7. Access to sensitive employee fields is separate from workspace role and requires `hr_access`; store only encrypted values and keep encryption keys outside the DB. Hosted bootstrap also runs the same project/reference and Data API confirmation preflight as migrations. The schema requires active project access for tasks/threads/files. Redact logs and never record model reasoning. Apply operational retention to legacy expired OAuth transactions (if any), revoked sessions, idempotency keys and resolved notifications using a separate narrowly reviewed maintenance principal; job, model and quota audit trails need a documented retention period. Anonymize a departed employee's display data only after a verified request and policy review, retaining stable IDs and historical attribution. Do not automatically delete personnel records, jobs or artifacts.
8. For production, rehearse restoring a provider snapshot into an isolated environment, apply incremental migrations there, validate row counts, authorization policies, immutable history and job recovery. Use an expand/contract schema change process and compatible API release; roll back binaries first. The local synthetic dump/restore test is not proof of an operational production backup. Never print or commit DSNs, bootstrap emails, passwords or token values.

### Evidence and documentation

PostgreSQL [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) and [SELECT locking clauses](https://www.postgresql.org/docs/current/sql-select.html); [Supabase pooled connections](https://supabase.com/docs/guides/database/connecting-to-postgres). Schema changes are explicit and reviewed; Drizzle mappings cover common typed application queries, while SQL is authoritative for special constraints, security policies and routines.
