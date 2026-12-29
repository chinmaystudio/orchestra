# Orchestra API

A private Node.js Fetch application for Vercel. Use the Cloudflare Worker as the only browser entry; direct calls to any origin/deployment are not a supported client path.

## Local setup and commands

From the workspace root, install the frozen lockfile, start the private development services in the root setup guide, apply the reviewed PostgreSQL migrations in order, and provision dedicated **non-owner** application, authentication and job-claim logins. They must not be superusers, own application tables, or have BYPASSRLS. Do not copy a production database or use a database owner's URL. The database package supplies the local bootstrap procedure; the first actual person still signs in via the approved issuer.

- `corepack pnpm --filter @orchestra/api dev`: runs the loopback-only origin on 127.0.0.1:3000 (override PORT). It remains gateway-protected on localhost.
- `corepack pnpm --filter @orchestra/api typecheck` and `corepack pnpm --filter @orchestra/api test`: strict TypeScript + local request/session/config boundary checks. These use injected test doubles for external authentication, SQL and queue state unless the separate integration harness runs.
- Run the independent QA harness in the root README for real PostgreSQL, Redis, edge and browser tests. Wrapped identity claims from a test issuer are **not** proof of Google OAuth or a physical passkey ceremony.
- Vercel project root: apps/api, Node runtime. See vercel.json. Runtime handler: api/index.ts. The public callback URL is PUBLIC_ORIGIN + /api/v1/auth/google/callback, never the Vercel preview host.

## Service configuration

| Setting                                                 | Purpose                                                                                                                                                                                                                                                        |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PUBLIC_ORIGIN                                           | Exact HTTPS origin of the public Worker, no trailing slash/path. HTTP is allowed only on loopback outside Vercel and production.                                                                                                                               |
| DATABASE_URL                                            | Dedicated tenant data login with orchestra_app capability.                                                                                                                                                                                                     |
| ORCHESTRA_SUPABASE_PROJECT_REF                          | Required in production/Vercel. Runtime pools must target the corresponding separate Supavisor host on port 6543 with verify-full, a dedicated Orchestra login and password.                                                                                    |
| ORCHESTRA_DB_CA_PEM                                     | Optional trusted Supabase PostgreSQL CA PEM (server-only). TLS verification and hostname checks remain enabled. Supavisor transaction pool endpoints must use separate least-privilege DB roles; do not use a service-role key or enable the browser Data API. |
| AUTH_DATABASE_URL                                       | Distinct login with orchestra_auth capability. No tenant business-data queries through this pool.                                                                                                                                                              |
| WORKER_DATABASE_URL                                     | Separate job-claim-only login with orchestra_worker capability. Worker reruns business queries using the initiated user's tenant context.                                                                                                                      |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET                  | Server-side Google web client. Register each environment's exact callback separately.                                                                                                                                                                          |
| GATEWAY_PUBLIC_KEYS_JSON, JOBS_PUBLIC_KEYS_JSON         | Separate verification-key maps keyed by kid. Private keys stay in the Worker. Rotation may publish a previous verification key for a bounded period.                                                                                                           |
| UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN        | Authenticated TLS REST endpoint for atomic nonce and rate-limit operations in production. Failures are fail-closed.                                                                                                                                            |
| REDIS_URL                                               | Alternative loopback development/test Redis only; disabled on Vercel/production.                                                                                                                                                                               |
| ORCHESTRA_DAILY_TOKEN_CEILING                           | Server hard upper bound used by agents; defaults to zero. Configure individual agent and workspace budgets separately.                                                                                                                                         |
| ORCHESTRA_MODEL_PROVIDER and provider-specific settings | See agents package. Never expose keys in the browser, prompts, logs, or commits. No provider fallbacks.                                                                                                                                                        |

OIDC uses signed issuer responses verified by openid-client with PKCE S256, state, nonce, verified email and explicit JWS signature verification. A verified email is not an account-linking rule: new issuer subjects require a pending invitation/bootstrap. Sessions use opaque 256-bit tokens, digest storage, a 30-minute idle limit, 12-hour absolute expiry, an HttpOnly/Secure host-only cookie, same-origin mutation checks and CSRF. Invitees without active membership cannot read tenant data. Privileged support/admin actions do not read credential values.

The API works with bounded, authenticated UTF-8 source attachments instead of public URLs. Assignments and review decisions are transactional. Run creation stores the task's explicit inputs, pinned steps and first queue job in one transaction. A confirmed run starts a bounded, post-commit attempt; a machine-signed scheduled wake can recover pending work. No external email or social posts are sent. Authentication failures/rate limits are structured and redacted.

## Important boundaries

- Public routing does not mean Vercel is on a private network. Validate gateway behavior (including authority/path preservation by real Vercel routing), Redis outages, provider deployment protection, managed PostgreSQL privileges and the actual public OAuth redirect in isolated staging **before release**.
- Configure provider quotas and account-level billing safely before using Workers AI. Zero internal quota is not a claim of unlimited free hosting or inference.
- WebAuthn changes, recovery, elevated invitations, ownership transfers and exports need their live browser and operational checks. Test them first in a synthetic workspace. Security recovery invalidates all of that user's credentials/sessions and requires fresh OIDC before enrollment.
- Worker and UI errors must never fall back to simulated employee data. Fixture providers are passed at test composition only; the runtime refuses test mode on deployed environments.
- Agents cannot make autonomous personnel decisions, publish press releases, send email campaigns, or change provider accounts.

## Implementation references

[Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect), [openid-client authorization code validation](https://github.com/panva/openid-client/blob/main/docs/functions/authorizationCodeGrant.md), [explicit ID-token JWS verification](https://github.com/panva/openid-client/blob/main/docs/functions/enableNonRepudiationChecks.md), [SimpleWebAuthn server](https://simplewebauthn.dev/docs/packages/server), [Vercel Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js).
