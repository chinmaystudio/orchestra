# Dedicated Supabase PostgreSQL: deployment boundary

Use a **new Supabase project dedicated to Orchestra**, independently for staging and production. Supabase is the PostgreSQL and verified email/password identity provider; the Vercel API validates provider identity and independently stores Orchestra browser sessions. The web bundle uses neither a Supabase client nor a database/Data API key. Do not reuse an existing project or start with production employee data.

## Before any SQL

1. In the new project, verify the reference displayed in the project's General settings and Connect dialog; save just that reference to ORCHESTRA_SUPABASE_PROJECT_REF. Verify PostgreSQL 17 or later. Use the provider backup/restore plan appropriate for the environment. No paid upgrade is assumed.
2. In the **Data API** settings disable the Data API for this project. Do not add Orchestra's `public` tables or routines as exposed REST/GraphQL resources, and do not add them to a Realtime publication. Do not use Supabase Auth for this app. If the deployment team cannot verify Data API is disabled, stop before migrating. A local setting is only your explicit acknowledgment, not an independent read of the hosted dashboard.
3. Obtain the project CA chain and strict TLS settings from the official Connect/SSL panel. For migrations use the direct `db.<ref>.supabase.co:5432` endpoint, or the Supavisor **session mode** connection from the project's Connect panel (port 5432). Use the role-qualified pooler username `<migration_role>.<ref>`. The transaction-mode port 6543 is intentionally rejected by the migration runner: its advisory lock must persist between transactions. If IPv6 is unavailable, use the verified session-pooler alternative; do not turn off TLS validation.
4. Use a dedicated, separate **migration principal** with ownership or appropriate creation permissions on this one empty application schema/database, `CREATEROLE`, ability to install the trusted `btree_gist` extension or a provider-preinstalled extension, and the ability to assume the nonlogin `orchestra_gate` role for reviewed function ownership. No migration requires PostgreSQL superuser or BYPASSRLS. Hosted `postgres` is not equivalent to unrestricted local superuser. If managed permissions prevent the process, request a dedicated supported role/extension configuration from the owner; **do not weaken** the platform roles, RLS, or certificate settings.

## Migration variables

| variable | meaning |
| --- | --- |
| MIGRATION_DATABASE_URL | secret, verified direct/session URL; remote connections must explicitly set `sslmode=verify-full` |
| ORCHESTRA_SUPABASE_PROJECT_REF | exact 20-character lowercase alphanumeric reference verified in the intended new project |
| ORCHESTRA_MIGRATION_CONFIRM | exact database name from the connection URL, normally `postgres`; not enough by itself to identify a project |
| ORCHESTRA_DATA_API_DISABLED | set to `confirmed` only **after** checking the Data API setting in that particular project |

Keep all secrets in a private deployment secret store, never browser variables or chat. The migration runner validates the project-specific host (or session-pooler host plus role suffix), port, TLS and confirmation, refuses to initialize an unknown non-empty public schema, acquires an advisory lock and checks the SHA-256 migration ledger. Run `pnpm --filter @orchestra/db migrate` once per environment, not on every API request. Creating a Supabase project or setting an environment variable by itself does not prove the remote setup worked.

## Why both grants and RLS

The actual migration owner's **global and public-schema-specific** default grants for the three Data API roles are removed in the dedicated database, including function execution and new sequences. The baseline removes default PUBLIC function execution. A transaction-end **allowlist of Orchestra relations, views and routines** removes and checks effective privileges for `anon`, `authenticated` and `service_role` before each migration commits. This includes the migration ledger and catches role inheritance or lingering column grants. Existing Auth/Storage/platform-managed schemas are untouched. No Orchestra-owned sequence is currently used; UUIDs are generated without shared sequence ACLs.

The nonlogin runtime roles are independent of platform Data API roles. Never grant any runtime capability to a Data API role or use a service-role key. A bypass-RLS role must still lack *all* object privileges. FORCE RLS covers business and global identity tables; the global identity tables grant access only to narrow app-owned service roles. The migration ledger is private by table ACL and deliberately has no runtime privileges. Security-definer routines pin trusted schema lookups with temporary schema last. Do not put secrets, private files, or personnel records into agent prompts or demos.

After installation, execute [the read-only effective privilege audit](../../packages/db/reports/data-api-audit.sql) as an authorized inspection/migration role. **Zero rows required** on the dedicated configured Supabase database. A clean privilege result does not prove the Data API is disabled in the dashboard, and does not prove Vercel has correct runtime credentials. Audit default privileges after any manual role grant or new DB integration.

## Runtime credentials and pooling

Use a distinct login principal for each of `orchestra_app` (tenant), `orchestra_auth` (identity/session), `orchestra_worker` (claim-only) and `orchestra_bootstrap` (operator, never delivered to Vercel clients). Never give these login roles any other Orchestra capability, table ownership, CREATEROLE, superuser, BYPASSRLS, or membership in `orchestra_gate`. Never reuse the migration login in app or worker pools. Execute the [read-only runtime-principal check](../../packages/db/reports/runtime-principal.sql) under each login and verify the expected capability only. The application DSN can use the appropriate verified transaction pooler for serverless Vercel functions with parameterized, unnamed queries. On each transaction the server binds the authenticated principal and workspace with transaction-local settings, and explicitly releases or discards the connection. Do not use session-scoped variables, named prepared statements, or session advisory locks on a transaction pooler.

## Proof and limitations

Local proof uses stock PostgreSQL 17 with a dedicated **non-superuser** migration principal, broad simulated default grants and the three simulated Supabase roles (including a role with BYPASSRLS). Reproduce with `node test/provider-postgres.mjs` from `packages/db`. This isolation test is not a hosted Supabase test. Staging is not deployment-ready until the real dedicated project/CA, role privileges, Data API exposure status, dashboard environment, provider backup/restore and browser-to-API-to-database flows are verified. Leave the release held if the remote evidence is absent.

Primary references: [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api), [connection options](https://supabase.com/docs/guides/database/connecting-to-postgres), [PostgreSQL roles](https://supabase.com/docs/guides/database/postgres/roles), [PostgreSQL CREATE ROLE](https://www.postgresql.org/docs/current/sql-createrole.html) and [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
