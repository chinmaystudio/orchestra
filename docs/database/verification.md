# Database verification record

**Environment:** disposable local PostgreSQL 17 Docker containers on the development machine. Synthetic data only. No provider account, production records, remote migration, or live model call was used.

| Check | Evidence |
|---|---|
| Actual schema | 19 ordered SQL migrations applied to a new database. A live catalog produced 46 relations and 341 physical fields for the [dictionary](data-dictionary.md). |
| Isolation | Missing context denied. The fixture owner saw six project tasks in the authorized workspace and none in the other workspace. After committing, the next transaction on the same physical connection had no tenant context. |
| Relational integrity | Test cases verified tenant-scoped foreign keys, exactly one assignment target, at most one open primary assignment, non-overlapping employee terms, acyclic reporting and task dependencies, and last-active-owner protection. |
| Concurrent assignments | Two separate PostgreSQL clients attempted the same task version. One committed, one received a version conflict. Exactly one primary assignment remained. |
| Authentication | Pending owner bootstrap consumed once, matching-email invitation consumed once, and a mismatched identity was denied. Fresh passkey verification was required for an elevated role change. Changing the member role revoked the affected sessions. These tests are not a real hardware passkey or hosted identity-provider browser session. |
| Agent accounting | Two independent claimers competed for one job, and two concurrent client budget reservations respected the same ceiling. A queued job was claimed once. A stale fence was refused. Token reservations respected the configured limit; repeat identical settlement was idempotent. No inference ran in this test. |
| Human review | Inserting a new content version superseded the prior pending review; outdated versions could not be submitted for approval. A task requiring review could only complete after the latest output had an approved review; finished decisions were immutable. |
| Reports | Six SQL reporting queries and the rollback demonstration executed under the application RLS role. A small, six-row query-plan exercise completed; it is not a load benchmark. |
| Backup / restore | A custom-format `pg_dump` was restored by `pg_restore --exit-on-error` into a second empty logical database in the same disposable cluster. Both task and assignment counts were six and forced task RLS remained enabled. This does not verify production backups. |
| Driver / runtime fault | Real pg + Drizzle selected six tasks with correct context. The bound context cleared on reuse. Terminating only that test process's idle backend produced a redacted event and the following transaction reconnected successfully. |
| Build / migrations | DB TypeScript checks passed; six schema/ACL/target tests passed. The actual Node migration entrypoint initialized the checksum ledger, reapplied cleanly without duplicate DDL, and preserved the seeded tasks. |

**Reproduce from the repository root:**

```sh
corepack pnpm --filter @orchestra/db typecheck
corepack pnpm --filter @orchestra/db test
corepack pnpm --filter @orchestra/db test:postgres
cd packages/db
node --import tsx test/client-postgres.mjs
```

The first Docker suite uses an unexposed, network-disabled container. The separate client integration test binds a randomized loopback port on `127.0.0.1` with fresh disposable passwords and removes its container on exit. An installed Docker engine and the official `postgres:17` image are required. No production DSN is required or read by these integration helpers.

The separate `node test/provider-postgres.mjs` test passed with a real PostgreSQL 17 non-superuser CREATEROLE migrator, intentionally permissive provider ACL defaults and three simulated Data API roles. The post-migration effective grant audit returned zero rows. This is not a hosted Supabase test.

**Not proven here:** provider backup retention and point-in-time recovery, hosted Supabase project provisioning, Data API closure, runtime grants and TLS, commercial traffic performance, end-to-end live identity provider or AI model behavior, production billing, or incident alerting. Do not infer any of those outcomes from the local tests.
