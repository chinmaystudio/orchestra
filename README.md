# Orchestra

A multi-tenant employee and AI task management project. Assign work to a person or to an authorized agent in a department; capture tasks, discussions, versioned outputs and review decisions in PostgreSQL.

**This repository is not a certification of production readiness.** The demonstration contains synthetic employee/task fixtures. Live sign-in, remote inference, hosted deployments, provider quotas and rollback/restore require independent verification in the intended environment. Nothing in the setup sends a real invitation, email or social post. Never point tests at a live HR system.

## First run

Requires Node **24.x**, Corepack, and a network connection for the initial dependency installation. On Windows use `corepack.cmd pnpm` if PowerShell restricts command shims. All commands below run from the repository root.

```sh
corepack pnpm install --frozen-lockfile --ignore-scripts
corepack pnpm --filter @orchestra/web dev
```

Open [the desktop design demo](http://127.0.0.1:5173/demo/projects/brightdesk?theme=light) or [the mobile task conversation](http://127.0.0.1:5173/demo/tasks/launch-email?theme=dark). These routes use development-only fixtures for design comparison, not real accounts or inference. The normal private app and a production build do not grant access through demo login.

For the real private application, follow [local private setup](docs/local-private.md) or [hosted deployment and operations](docs/deployment.md). Configure dedicated Supabase email/password Auth with verified users and no public signup, an empty Orchestra PostgreSQL database, the three scoped runtime roles, shared rate/nonce storage and gateway signing keys; use `PUBLIC_ORIGIN` consistently on both services. The local default is **127.0.0.1:8787** for the Worker and **127.0.0.1:3000** for its upstream. A Vite-only view does not exercise this boundary.

## Repository

| Path | Responsibility |
| --- | --- |
| apps/web | Responsive project workspace, global navigation, task conversations, directory and settings, local fonts and themes |
| apps/edge | Same-origin Cloudflare Worker, routing, fixed signed API forwarding, security headers and scheduled wake handler |
| apps/api | Node/Vercel API, identity, sessions, permissions, employee/project/task operations, reviews and durable work |
| packages/contracts | Browser-safe shared DTO definitions and the server-only RFC 9421 gateway module |
| packages/db | PostgreSQL migrations, Drizzle mapping, synthetic fixtures, bootstrap and reporting |
| packages/agents | Bounded LangGraph execution and authorized model adapters |
| docs/database, docs/private | DBMS report/queries and generated core OpenAPI (not a public endpoint) |
| tests | Browser/visual, integration and production-build checks |
| infra/compose.yaml | Dedicated loopback PostgreSQL 17 and Redis for local development |

## Verify

```sh
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm docs:api
corepack pnpm qa:static
corepack pnpm --filter @orchestra/db test:postgres
corepack pnpm exec playwright install chromium
corepack pnpm qa:browser
corepack pnpm edge:dry-run
corepack pnpm audit --prod --audit-level high
```

Outside CI start Vite before `qa:browser`; CI starts its own local server. Browser snapshot comparison can use the original user-supplied `.reference/Orchestra-UI.png` from the design kit. It is excluded from the public repository and production bundle. Consult [QA evidence](docs/qa) before interpreting a green suite. Docker-based database suites require a working Docker daemon; a skipped run, simulated identity or mocked model is not a live integration pass.

## Deployment

Frontend: Cloudflare Workers Static Assets + same-origin Worker. Backend: separate Vercel Node Functions project. Database: a dedicated [Supabase PostgreSQL project](docs/supabase.md) with signed server-side access, separate roles and the Data API disabled. See [step-by-step deployment, rotation, rollback and cost controls](docs/deployment.md) and [.env.example](.env.example). Keep each environment private/invite-only; enable fee-bearing services or change DNS only with an explicit owner decision. Do not deploy development seeds or reference captures to production.
