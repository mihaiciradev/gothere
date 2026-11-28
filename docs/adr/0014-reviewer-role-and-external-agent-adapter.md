# ADR-0014: Read-only reviewer role and the prepared Cursor Cloud Agent adapter

Status: Accepted · 2026-11-28 (M5)

## Context
Reviewers must be able to inspect the deployed Control Center without being able to change anything, and the CTO
asked for the Cursor Cloud Agent integration to be prepared without consuming credits. ADR-0013 left external
dispatch unconnected ("not executed"). The architecture forbids holding a database transaction across a network
call, and approval execution runs inside one transaction (ADR-0009).

## Decision
- **`platform_viewer` role** (enum value, migration 0012). `requirePlatformReaderById` (admins and viewers) guards
  every Control Center read model: health, incidents, incident detail, transactions, AI usage, audit, platform action
  requests, package download. Every change keeps `requirePlatformAdminById`: incident status, engineering agent,
  simulations, platform actions (read_report included: it is an action, and actions are operator tools) and approval
  decisions. Both re-read the role from the database. The UI hides controls for viewers and shows a read-only notice,
  but the server is the boundary (tested by calling each service and API as a viewer).
- **Accounts are provisioned, not seeded, on deployed databases:** `pnpm platform:provision --env-file=.env.neon
  --role=admin|reviewer` creates or updates one account, generates a 24-character password into the (git-ignored)
  env file when none is given and never prints it; `--rotate` sets a new password and ends sessions; `--revoke`
  demotes to attendee and ends sessions.
- **Cursor adapter (`src/infrastructure/external-agent.ts`), Cloud Agents API v1:** `POST /v1/agents` with a
  client-supplied id `bc-<packageId>`, `repos[{url, startingRef}]`, `autoCreatePR: true`, `workOnCurrentBranch:
  false`; status from `GET /v1/agents/{id}/runs/{runId}` (`FINISHED` → completed, `ERROR|CANCELLED|EXPIRED` → failed),
  PR from `git.branches[].prUrl`. Bearer auth. **Off** unless `EXTERNAL_AGENT=cursor` and `CURSOR_API_KEY` and
  `CURSOR_REPOSITORY_URL` are set; tests and e2e force it off.
- **Flow when enabled:** human approval (HIGH, always) → inside the approval transaction only durable intent is
  written (package `dispatch_requested`, job `investigation.dispatch` with a dedupe key, timeline entry) → the job
  calls Cursor outside any transaction → `dispatched` with the run reference → a maintenance stage polls at most five
  runs every two minutes → `completed`/`failed` with the PR link. The PR is reviewed and merged by a human; the agent
  cannot merge or deploy (its prompt says so, and it has no credentials for it).
- **Spend controls:** `EXTERNAL_AGENT_MONTHLY_RUN_LIMIT` (default 1, max 20) checked at approval and again before
  launch; the deterministic agent id makes a retried job adopt the existing run (Cursor answers 409) instead of
  paying twice; permanent provider errors (bad key, bad repository) fail the package without retries.

## Consequences
+ Reviewers get full visibility with no write path; revocation is immediate (role re-read on every call).
+ Enabling the agent is a configuration change, not a code change, and still needs a per-run human approval.
− Cursor's v1 API is in public beta; the client is tested against recorded shapes only (no live call has been made).
− Viewers see the same operational data as admins (sanitized; fictional demo data on the preview).
− Cursor does not publish per-run prices in its API; cost is bounded by run count, not by currency.

## Addendum — contract verification before a live trial (2026-11-28)

Checked against Cursor's published OpenAPI document (`cloud-agents-openapi.yaml`) and the v1 endpoints page. Still no
live call has been made.

| Point | Finding | Change |
| --- | --- | --- |
| Request body | All fields valid: only `prompt.text` is required; `agentId` must match `^bc-<uuid>$`; `mode` ∈ agent, plan; `autoCreatePR`, `workOnCurrentBranch`, `repos[{url, startingRef}]` as sent | none |
| Duplicate id | `409 agent_id_conflict`, documented as the idempotent-create mechanism. Other 409 codes exist (`agent_archived`, `agent_busy`, …) | adopt the existing agent **only** on `agent_id_conflict`; other 409s are permanent |
| Errors | `{ error: { code, message } }`, but a 401 is `{ code, message }` at the top level | the parser reads both |
| Run status | CREATING, RUNNING, WAITING_FOR_BACKGROUND_WORK (active); FINISHED, ERROR, CANCELLED, EXPIRED (terminal); `git.branches[].prUrl` optional; `git` absent until a push | none (already handled) |
| Maximum run time | Not documented by Cursor | `EXTERNAL_AGENT_MAX_RUN_MINUTES` (default 60): the maintenance pass cancels longer runs (`POST …/runs/{id}/cancel`) |
| Model and cost | Billed from the Cursor plan's usage at the selected model's rate; Premium/Teams/Enterprise plan required; Cursor asks for a spend limit on first use; without `model`, user → team → system default | optional `CURSOR_MODEL` pins a model (an id from `GET /v1/models`) |
| Monthly ceiling under concurrency | Two simultaneous approvals could both pass the count | the launch slot is reserved under an advisory lock (`external_started_at`, migration 0015); provider refusals release it |
| Repository isolation | **A Cursor API key cannot be restricted to one repository through the API**; access follows the Cursor GitHub App installation and the key owner's repository permissions. With `workOnCurrentBranch: false` Cursor pushes a new `cursor/…` branch; whether it could push to the default branch is not documented | rely on GitHub: install the Cursor GitHub App on this repository only, protect `main` (pull request + review required, no direct pushes, no force pushes); the app always sends exactly one repository |
| Rate limits | None documented for agent creation (429 with Retry-After) | transient: the job retries with backoff, at most 3 attempts, with the same agent id |
