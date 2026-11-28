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
