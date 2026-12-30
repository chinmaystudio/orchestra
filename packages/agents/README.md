# Orchestra agent runtime

This server-only package turns a manager-confirmed task into an **internal draft**. It never sends mail, publishes a post, evaluates workers, or grants access. All five templates share one bounded LangGraph.js graph. A user-configured specialist uses the same policy, never a privileged execution path.

## Data path

1. The API creates the run, pinned step(s) and first job in a database transaction. The enqueue and the job wake are separate: a missed wake does not discard work.
2. A recognized machine-only endpoint calls `runOneClaim` with a no-argument `claim_job()` callback. Only the isolated worker role can claim. The app callback opens a fresh tenant transaction per short operation; it never holds a transaction over model inference. Neither an HTTP caller nor the model chooses a job, table, endpoint or tenant.
3. A four-node LangGraph checks the initiator, project, enabled agent, pinned version and step grants; reads only approved, specifically selected records; reserves the maximum token exposure; calls one approved model; validates the JSON; then rechecks the fence, grants and sources and persists the effect.
4. The durable boundary is one job/step. Completion commits an immutable deliverable version, source references, checkpoint, internal thread entry, review or next job, and redacted action records in a single transaction. No hidden reasoning, raw provider error, prompt cache or model API key is written to checkpoints. Enable no remote LangSmith tracing; execution refuses an active tracing flag.
5. Human review refers to an exact version, never a mutable task. An intermediate step can skip its own gate **only** if both version policy and workflow step permit internal handoff. A terminal draft always waits for human review. No external tools are exposed.

### Supported flow examples

| Specialist | Department | Input and output |
| --- | --- | --- |
| Mira | Marketing | Internal campaign/email draft from a confirmed brief |
| Atlas | Research | Claims paired with literal quotations from approved passages; evidence gaps separately |
| Ellis | Public Relations | Internal press copy and fact-check list |
| Sage | HR | Onboarding checklists from approved policy excerpts; no autonomous personnel decision |
| Echo | Social Media | Proposed channel copy and publishing dates, not published posts |
| Custom | Configured department | Drafting within the same allowlist, version pin and review rules |

`campaignPlan` builds a proposed Atlas → Mira → Ellis → Echo order. `validatePlan` requires a topologically ordered bounded list of permitted version IDs. `affectedByRevision` identifies that step and dependent descendants. The persisted job executor currently consumes ordered workflow steps, not arbitrary parallel branches. A selected attachment must belong to this project and, when attached to a specific task, this task. Up to twelve explicitly chosen attachments and project tasks combined are accepted via sourceIds and recordIds. Attachments contribute their first 3,000 characters. Selected project tasks contribute only title, status and up to 2,000 description characters, never private personnel fields; up to four completed predecessor outputs contribute their first 2,200. Oversized combined input produces an explicit error rather than unbounded inference. Source UUID and exact quotation are checked before commit. This validates attribution, not the truth of the claim: the reviewer must check entailment and misleading selections.

### Failure modes

Expired fence or current revocation prevents a commit. Duplicate signals cannot create extra versions. A persistent dispatch marker is written before calling the provider. A timeout or ambiguous provider outcome goes to reconciliation, **not** automatic resubmission. Reconcile against provider-side usage and immutable DB state; if uncertain, create a new explicitly approved run and budget rather than retrying the same logical invocation. Explicit rate-limit rejections can requeue with jittered exponential delay, bounded attempts and a new reservation. Invalid output is not accepted. Missing usage meters charge the full reservation. A crash between dispatch and commit can require manual reconciliation, deliberately preferring an incomplete draft to a double-billed call. Do not claim exactly-once provider billing.

### Natural-language assignment proposals

Set `runs.input.proposeAssignments` only for an explicitly requested plan. The same budget-reserved invocation may then suggest up to eight tasks with names and predecessor indices. The worker uses active, permitted members and pinned agent versions in the current project; it sends only display names and kinds, not directory IDs or HR data. All suggestions are informational. Exact normalized name matches are resolved server-side; ambiguous or absent names stay unresolved. When more than 80 authorized candidates would be returned, fail safely rather than guess from a truncated directory. The saved checkpoint carries `state.proposals` and, for fully resolved agent-only proposals, `state.handoffPlan.requiresConfirmation = true`. The UI/API must obtain the human's confirmation and re-authorize the actual IDs before any creation action; no model output creates assignments directly. Ordinary drafting does not include the directory. A revision note is passed as untrusted input, not as a system message.

## Local setup (developer opt-in)

Use Node 24 and the root pnpm version. Run from the repository root:

    pnpm install --frozen-lockfile
    pnpm --filter @orchestra/agents typecheck
    pnpm --filter @orchestra/agents test
    pnpm --filter @orchestra/agents build

The unit tests use recorded **shapes**, not live provider results. To verify the PostgreSQL path on a development machine with Docker, first pull the official `postgres:17` image if it is not already present. Then:

    pnpm --filter @orchestra/agents exec node --import tsx test/postgres-smoke.mjs

This uses an ephemeral, generated-password database on a random loopback port, synthetic fixture data, app/worker roles and a deterministic model response. It does not accept any existing database URL. It applies repository migrations and tests scope, versions, budget accounting, job recovery boundaries and a four-agent research → copy → claim check → social draft review handoff. The smoke test also exercises exact-version revision via the real reviewer routine, scoped human-confirmed planning, evidence withdrawal/modification, cancellation and ambiguous provider handling. No production services are contacted. The temporary container is identified by its own random label before cleanup.

Install [Ollama](https://ollama.com/download) from the official distribution **only if you want local model inference**. A quantized Qwen3 8B download is about 5.2 GB; reserve additional memory for the context, runtime and OS. Prompt length, GPU support and available RAM determine actual latency. Running the model consumes electricity and may be slow on a laptop.

    ollama pull qwen3:8b
    ollama list
    ollama run qwen3:8b "Give a short synthetic onboarding checklist."

For a local HTTP health check in PowerShell:

    Invoke-RestMethod http://127.0.0.1:11434/api/tags

Start the Ollama service first if the health check fails. Use `ORCHESTRA_MODEL_PROVIDER=ollama` on the **development API server**, set the assigned version's model to `qwen3:8b`, and configure a nonzero workspace and version token budget. The graph's 30-second inference limit is intentional. A cold/slow model can exceed this limit; prewarm with synthetic data before staging tests. Loopback is forbidden in a hosted/production runtime. A remote backend may use an explicitly configured HTTPS private gateway (443): server-side `ORCHESTRA_OLLAMA_GATEWAY`, `ORCHESTRA_OLLAMA_GATEWAY_HOST` and scoped `ORCHESTRA_OLLAMA_GATEWAY_TOKEN`. The gateway must authenticate the backend and keep raw Ollama isolated. The package does **not** provision a tunnel, expose port 11434 or make a developer laptop always-on.

## OpenRouter free-only staging

Choose the reviewed pinned model variant `z-ai/glm-5.3:free` when creating a new version; existing pinned versions do not change. Configure `ORCHESTRA_MODEL_PROVIDER=openrouter`, `ORCHESTRA_OPENROUTER_BILLING_MODE=free-only`, an owner-authorized encrypted `ORCHESTRA_OPENROUTER_API_KEY` in the staging server, and a finite `ORCHESTRA_DAILY_TOKEN_CEILING` (leave 0 until qualified). Request-level prices are capped at zero, fallback and plugins disabled, data collection denied, ZDR required and token/cost meters checked. No paid model, unrated output, or model substitution is accepted. Model JSON is always validated locally; GLM uses JSON object mode with low reasoning effort and excluded reasoning content. The published strict-ZDR catalog listed this text generation endpoint at zero cost on Dec 30, 2026; a live synthetic request must still qualify it. GLM 5.3 is open-weight under its model-specific license, not an unlimited hosting promise. No tool calls are authorized.

As of Dec 30, 2026, OpenRouter lists this variant at $0 with 20 requests/minute and 50/day without a credit purchase. Rate limits, availability, pricing and provider privacy eligibility may change; never buy credits or weaken privacy to force a response. Provider rate-limit retries remain bounded, and actual free eligible endpoints must be verified with synthetic prompts only. A free-only key with a zero credit cap, no BYOK or funded/paid plugins, and no external user or employee data is required for this staging configuration. Retain the existing provider only for historical pinned versions; do not silently rewrite them. [Free models](https://openrouter.ai/collections/free-models), [provider routing](https://openrouter.ai/docs/guides/routing/provider-selection), [usage](https://openrouter.ai/docs/cookbook/administration/usage-accounting).

## Hosted model setup (owner-controlled staging)

Configure the following in the Vercel **server** secret store, never the frontend, Git or model context:

| Variable | Value |
| --- | --- |
| ORCHESTRA_MODEL_PROVIDER | workers-ai |
| ORCHESTRA_CF_ACCOUNT_ID | Dedicated account's 32-character ID |
| ORCHESTRA_CF_AI_TOKEN | Account-scoped Workers AI invocation credential |
| ORCHESTRA_CF_BILLING_MODE | free-account, only after verifying the account really is on Workers Free with no paid overages |
| ORCHESTRA_DAILY_TOKEN_CEILING | Finite deployment cap, further limited by the persisted workspace cap and version cap |

The configured factory permits `@cf/mistralai/mistral-small-3.1-24b-instruct` on Workers AI and `qwen3:8b` on Ollama. The low-level constructors accept an explicitly reviewed allowlist; unknown models do not fall back. Keep synthetic staging and production permissions and accounts separate. Set budgets to 0 to disable inference. Never use the string `free-account` to pretend a paid account is free: it is an operator assertion, not billing API verification.

On Dec 29, 2026, [Cloudflare's pricing table](https://developers.cloudflare.com/workers-ai/platform/pricing/) listed 10,000 free neurons/day (00:00 UTC reset), with paid-plan usage above the grant billable at $0.011/1,000 neurons. The [Mistral model page](https://developers.cloudflare.com/workers-ai/models/mistral-small-3.1-24b-instruct/) listed $0.351/M input tokens and $0.555/M output tokens. As a scale illustration, 2,000 input + 500 output tokens corresponds to roughly $0.00098 at those unit prices **before free allowance**, not including hosting or storage. Daily neurons are an account-wide provider quota, not the same thing as Orchestra's workspace token ceiling. Never assume a token quota alone guarantees no overage. A dedicated Free account supplies the provider-side hard stop. Recheck prices and plan before release; no promise of permanent free or uninterrupted capacity.

No model weights ship in the Vercel deployment. [LangGraph.js](https://github.com/langchain-ai/langgraphjs/blob/main/LICENSE) and [Ollama](https://github.com/ollama/ollama/blob/main/LICENSE) are MIT-licensed. [Mistral Small 3.1](https://huggingface.co/mistralai/Mistral-Small-3.1-24B-Instruct-2503) and the listed [Qwen3:8b](https://ollama.com/library/qwen3:8b) weights are Apache-2.0. License terms are distinct from each hosting service's plan and use policy. See the [LangGraph Graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api) and [Ollama Chat API](https://docs.ollama.com/api/chat) for upstream contracts.

## Verification gate

Before a production claim: verify a real isolated model call and JSON/evidence validation using a synthetic project, authenticate through the actual gateway, test the scheduled queue wake on the deployed infrastructure, rehearse crash/recovery with the actual DB roles, check real billing limits, and test version-bound human review in the UI. Passing mocked HTTP or database tests alone is not proof of a live provider or hosted deployment.
