# Orchestra web

React, Vite, React Router, TanStack Query and local IBM Plex Sans / Source Serif 4 fonts. The frontend issues relative same-origin requests to `/api/v1`; it never connects to a database or inference service directly. Use the root deployment guide to run the edge, API and database services for a real workspace.

## Local entry points

From the repository root:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @orchestra/web dev
corepack pnpm --filter @orchestra/web typecheck
corepack pnpm --filter @orchestra/web test
corepack pnpm --filter @orchestra/web build
```

- **Authenticated application:** `/` and `/projects/:id`, `/tasks/:id`, `/my-work`, `/calendar`, `/employees`, `/agents`, `/departments`, `/settings`. On a real installation the edge serves `apps/web/dist` with same-origin API routing. Set the configured public origin to the actual browser entry point; use the Worker for integrated local smoke tests. Without a configured API the UI fails closed and offers retry.
- **Desktop reference fixture:** `http://127.0.0.1:5173/demo/projects/brightdesk?theme=light`.
- **Mobile reference fixture:** `http://127.0.0.1:5173/demo/tasks/launch-email?theme=dark`.
- **Invitations:** copy the generated private link to the intended recipient. Sign in with the email address and password of the administrator-provisioned account, then explicitly accept the invitation. The login stays on the original path, and the invitation fragment is never sent to the credential provider. There is no open signup or browser-stored authentication token; the same-origin API sets the HttpOnly session cookie. Contact the workspace administrator for managed account provisioning or password recovery.

The development fixture is explicitly synthetic. Production builds remove its import and payload; a production `/demo/` URL cannot mint an identity or bypass the API. The seed contains original stylized local vector portraits, intentionally not extracted from the supplied screenshot. Its localStorage persistence exists only for synthetic development workflows and captures. In the signed-in application, drafts can be retained in sessionStorage in the current tab; authoritative messages, tasks, versioned reviews and agent runs are API-backed. The app does not send external email or publish to social networks.

## Design and verification

The supplied reference contains a 1333 × 887 desktop project table and a separate 441 × 887 mobile task thread. We render these as responsive views, not side-by-side. The tablet uses a compact navigation rail. The original three-stroke mark, hand-drawn bird and local font assets need no external image or font loads. Session activity and role controls are separate from project views.

Run the root Playwright and screenshot comparison steps in `docs/qa/acceptance.md`. An additional browser flow targets disposable development data only: from this directory, with Vite running and Chromium installed, run `node tests/demo-flow.mjs` (set `ORCHESTRA_QA_BROWSER=chrome` to use installed Chrome in a new temporary headless profile). It creates a task, verifies refresh persistence and checks a message, same-version internal review, a new department and global search.

Run the synthetic sign-in form browser checks against an isolated loopback preview with `ORCHESTRA_QA_WEB` set to its URL and `node tests/login-flow.mjs`. This verifies responsive labels, credential handling, generic errors and the post-login session/invitation flow without using a real provider.

Provider-backed email/password sign-in, device passkeys, inference, managed account invitations and credentialed staging remain separate release gates. Synthetic runs do not make provider calls. Use an isolated staging account and verified owner-controlled environments for hosted end-to-end tests. Never send production secrets, tokens or employee details to the frontend.

Upstream references: [Vite](https://vite.dev/guide/), [React Router](https://reactrouter.com/start/declarative/routing), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/queries), [Fontsource](https://fontsource.org/docs/getting-started/install), [WebAuthn credential JSON](https://developer.mozilla.org/en-US/docs/Web/API/PublicKeyCredential/toJSON).
