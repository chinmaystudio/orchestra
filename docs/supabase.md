# Hosted database: Supabase PostgreSQL

**Choice and scope.** Supabase supplies a new managed PostgreSQL database. Google OIDC, sessions, invitations, business authorization, AI and signed API traffic remain on Vercel. The browser only calls the same-origin Worker. Do not embed a Supabase URL, publishable/anon key, service-role key or database password in the SPA. Do not connect to an existing project's data. No hosted project or credential is created by this repository.

## 1. Prepare a dedicated target

Create a **separate Orchestra project** in the intended environment only with the owner's authorization and available plan capacity. Do not delete, pause, move or repurpose another project to make room. Pick the appropriate region and a PostgreSQL 17+ instance. Record its exact project reference. Use distinct staging and production databases, secrets and redirect origins. If there is no free project slot, keep using local validation; do not upgrade automatically.

Before any schema is created, turn **Enable Data API** off in the project's Data API settings and verify the change. Leave automatic exposure of new tables off. Do not expose new RPCs, Realtime publications, public storage or public-signup integrations. Turning off an exposure toggle does not remove existing/default grants: confirm `anon`, `authenticated`, `service_role` and `PUBLIC` cannot directly access application data/functions. Keep these identities separate from Orchestra runtime capability roles. Do not revoke grants, edit security or install extensions inside Supabase-managed `auth`, `storage`, `realtime` or other platform schemas.

## 2. Select the right connection

Use the dashboard **Connect** panel; region and pooler host must match that specific project. Set server-only `ORCHESTRA_SUPABASE_PROJECT_REF` to its actual 20-character ref. Never identify a target by the database name alone: different projects normally all use `postgres`. Percent-encode special password characters and use verified TLS. Never log a connection string.

| Use | Shape (illustrative, **not** a usable credential) | Notes |
|---|---|---|
| Vercel application, auth, job claim | `postgresql://<scoped-login>.<ref>:<password>@<dashboard-pooler>:6543/postgres?sslmode=verify-full` | **Supavisor transaction mode** for serverless functions. Three different logins/URLs. No named prepared statements, persistent session state, cross-transaction temp tables or session-level locks. All tenant context is set inside each transaction. |
| Migration CLI | `postgresql://<migrator>:<password>@db.<ref>.supabase.co:5432/postgres?sslmode=verify-full` | Direct/session-capable connection is essential because the runner holds a session advisory lock. Use a separate narrowly delegated migration login. Never use the app credentials. |
| IPv4-only migration workstation | `postgresql://<migrator>.<ref>:<password>@<dashboard-pooler>:5432/postgres?sslmode=verify-full` | Shared **session** mode, not port 6543, avoids buying an IPv4 add-on solely for migrations. |
| One-time owner bootstrap | Direct or session-mode TLS URL with only the dedicated bootstrap capability. | Not an application runtime secret. Explicit Google sign-in still required. |

Request/role pooling is bounded by the provider connection limits. Size the node-postgres pools and Vercel concurrency together; set timeouts. The Connect panel and the exact deployment must confirm that the custom logins can authenticate via the chosen pooler. Supply a verified provider CA chain where the runtime does not already trust it; see the API and migration docs. Keep hostname checks active, and never set `NODE_TLS_REJECT_UNAUTHORIZED=0`.

## 3. Provision minimally, then verify

- A managed `postgres` login has administrative privileges but is **not a true PostgreSQL superuser**. Roles/groups, extension installation, schema creation permissions and the ability to transfer function ownership must be checked on a new disposable staging project first. Any one-time provider administrator step is separate from the deployer's or application's runtime identity; never grant BYPASSRLS to ordinary logins. Do not weaken the database or skip failed migrations to make deployment pass.
- Migrate with the dedicated TLS connection, `ORCHESTRA_MIGRATION_CONFIRM=postgres`, matching `ORCHESTRA_SUPABASE_PROJECT_REF` and `ORCHESTRA_DATA_API_DISABLED=confirmed` **only after independent dashboard verification**. The flag is a human attestation, not evidence of an actual setting. For database-specific role ownership, default privileges and migrations, see [database instructions](database/README.md).
- Grant each runtime login only its matching capability: app, auth or job claim. Do not supply platform owner, service role, Supabase JWT or project API keys. Verify these four surfaces independently: ordinary SQL grants; forced row-level security; disabled REST/GraphQL Data API; and the signed/private Vercel origin. The app's RLS policies rely on tenant/user context from server authorization, not on `auth.uid()`.
- A **no-network configuration check** is available: `node scripts/check-supabase-config.mjs runtime` with only runtime vars or `... migration` with migration vars in that operator's shell. It does not establish a database connection, read tables, probe a third party or claim that Supabase is configured. Run it in each appropriate secret context; never put the migration password in Vercel merely to run both checks together.
- Verify app/auth/worker/bootstrapping roles on a fresh staging project; run empty migrations, cross-tenant access checks, transactions and simple rollback tests. Verify unauthenticated Data API access cannot return app records/RPCs; keep production records out of all checks. Test provider offboarding and revoke-through-session behavior.
- Before production, take an operator-approved encrypted backup to separately controlled storage, restore into an isolated target and verify DBMS counts/constraints and test flows. Supabase Free does not include automated backups. The local synthetic restore does not prove a hosted backup exists.

## Costs and sources (29 December 2026)

Supabase Free lists two active projects, 500 MB database per project and 5 GB uncached egress; cached egress is separately metered. A low-activity free project may pause after seven days. Automatic backups are not included. This is suitable for a bounded DBMS pilot, not a promise of always-on service. Database hosting does not remove separate Vercel, Cloudflare, inference and rate-store limits. Confirm current plan/limits in the intended organization before enabling live traffic. No purchase or account changes were performed for this change.

Official sources: [Connection choices and ports](https://supabase.com/docs/guides/database/connecting-to-postgres), [pool limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits), [Data API hardening](https://supabase.com/docs/guides/api/securing-your-api), [role permissions](https://supabase.com/docs/guides/database/postgres/roles), [managed superuser restrictions](https://supabase.com/docs/guides/database/postgres/roles-superuser), [pricing](https://supabase.com/pricing), [free-project inactivity](https://supabase.com/docs/guides/platform/free-project-pausing), [free backup limitations](https://supabase.com/kb/faqs/platform/free-plan-backups).
