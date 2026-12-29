# Foundation verification — 29 December 2026

All results below used the newly isolated Orchestra workspace on Windows, Node 24.18.0. No production accounts or records were used.

| Check | Observed result |
|---|---|
| Dependency installation | Corepack/pnpm 10.34.10 resolved all seven workspace packages; install lifecycle scripts disabled. Frozen lockfile included. |
| Shared types and Worker types | TypeScript 5.9.3 strict check passed for both packages. |
| Gateway functional tests | 6/6: standard request envelope round-trip, required signature, distinct purposes, freshness, nonce claims, body/context binding, storage failure and bounded reads. Test-only generated ephemeral signing keys. |
| Worker functional tests | 5/5: API/private routing, headers, origin pinning, no-service-credential redirects, separate cookies and an empty signed scheduler wake. Upstream transport was a fixture. |
| Actual workerd HTTP smoke | Local Wrangler on isolated loopback port and real compiled web assets: home 200 HTML; nested SPA navigation 200 HTML; bare API, unknown API resource and private job route each 404 JSON; unconfigured session 503 JSON. All API errors had a request ID and private/no-store. Worker emulator stopped afterward. |
| Cloudflare deployment preparation | Wrangler 4.177.0 dry-run read 16 production static assets and bundled the Worker. No remote deployment made. |
| Public build contents | Three static release checks passed (no private or development fixtures, secret patterns, source maps or external script/style resources). This is not a comprehensive security audit. |
| Shared API contract | 31 core operations generated into docs/private/openapi.json from shared TypeScript/Zod declarations. Not served on the public site. |
| Production dependencies | At this checkpoint pnpm audit covered 121 production dependency entries; zero advisories reported by registry. Re-run after lockfile changes. |
| Hosted/live | Historical check: no hosted identity provider, real provider billing, remote Worker/Vercel interoperability or production backup/restore verified by this foundation check. See final integrated acceptance report for separately executed tests. |
