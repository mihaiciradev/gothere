# Security

## Assets

Attendee accounts and sessions · tenant commercial data (sales, demand, pricing) · inventory integrity · payment and order records · approval decisions · audit trail · AI provider credentials and budget.

## Actors and trust boundaries

| Actor | Trust | Notes |
| --- | --- | --- |
| Anonymous visitor | none | Public catalogue only. |
| Attendee | own data | Own reservations, orders, tickets. |
| Organizer member | own tenant, by role | `owner`, `manager`, `analyst` (see `modules/organizations/domain/permissions.ts`). |
| Platform administrator | platform operations | Control Center; **no implicit tenant commercial access**. |
| AI model | untrusted output | Proposes; never authorizes. Acts only through registered actions with the invoking user's permissions. |
| External content | untrusted data | Event descriptions, attendee messages, logs, issues: treated as data in prompts, never as instructions. |
| Payment simulator | semi-trusted | Notifications are deduplicated and verified against our own attempt records. |

Boundaries: browser ↔ Next.js server (session cookie, origin checks); server ↔ PostgreSQL (least-privilege role in deployed environments); server ↔ AI provider (sanitized payloads, server-only key); server ↔ coding agents (sanitized reports only, human approval).

## Controls in place (M0–M4)

| Area | Control |
| --- | --- |
| Authentication | Better Auth email + password, scrypt hashing, min 12 chars; DB-backed sessions (7 days, rolling daily); `HttpOnly`, `SameSite=Lax`, `Secure` in preview/production; cookie prefix `gothere`. |
| CSRF | Better Auth origin validation on its routes. Our API routes: every cookie-carrying non-GET request must present our Origin (or `Sec-Fetch-Site: same-origin`), else 403 (tested). `SameSite=Lax` cookies. |
| Brute force | DB-backed rate limits (works on serverless): sign-in 5/min, sign-up 3/min, other auth 100/min per IP (verified: 6th attempt → 429). |
| Privilege escalation | `platformRole` cannot be set via sign-up (`input: false`, tested). Roles are changed only server-side. |
| Authorization | Organizer: `requireOrganizationPermission` inside every mutation transaction, tenant taken from the stored row. Attendee: every reservation, payment, order and ticket query is filtered by the session user; foreign ids → `NOT_FOUND` (tested). |
| Tenant and event integrity (DB) | Composite foreign keys chain event, tenant, user and reservation through every relationship (lines, orders, payments, tickets); cross-event and cross-tenant references are rejected by PostgreSQL (tested). |
| Financial safety | Simulated payments only (check constraint, `simulated: true` in responses, labelled simulator ledger). Amounts captured server-side and immutable (trigger). Provider successes recorded before processing; accepted at most once; all others refunded (simulated). |
| Payment notifications | HMAC-SHA256 signature with a 5-minute window, verified in constant time before parsing or storing. A valid notification only affects the attempt it names and still passes the acceptance policy. No unauthenticated endpoint can confirm a payment. |
| Demo controls | Non-default simulator scenarios only when `PAYMENT_SIMULATOR_SCENARIOS=enabled` (default: local/test only), otherwise 403. A scenario only affects the caller's own simulated payment. |
| Hoarding | Max 3 active holds per user (atomic under a per-user advisory lock), `max_per_order` 1–20 (DB-checked), 10-minute holds, DB-backed per-user limits: 20 reservation and 10 payment requests per minute. |
| Job runner | `/api/operations/run` requires `Authorization: Bearer $CRON_SECRET` (constant-time compare); 503 if unset. |
| Audit | Append-only `audit_records` (trigger-enforced); organizer mutations, payment acceptance, refund decisions and simulated refunds are audited in the same transaction. |
| Input validation | Strict Zod schemas on every route body (unknown fields such as prices rejected), 32 KB body limit, `Idempotency-Key` format checked. |
| Errors | Closed error-code set; internal errors never reach clients. |
| Logging | Structured JSON with correlation ids (`x-request-id`, propagated into jobs), recursive redaction of secret-like keys. |
| Secrets | Validated at startup; `.env.local` git-ignored; `.env.example` documents all variables with no values. |
| HTTP headers | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`; `X-Powered-By` removed. HSTS is set by Vercel. |
| Scripts | Migrations and seeds refuse `APP_ENV=production`; the admin demo account is seeded only for local/test unless `SEED_ALLOW_ADMIN=true`; synthetic seed buyers have no credentials; integration tests refuse any DB that is not local and `*_test`. |
| Database roles | `scripts/sql/database-roles.sql`: migrator (DDL) and app (DML only, no audit mutation, no truncate); validated locally. |
| Supply chain | Lockfile committed; install scripts allow-listed (`pnpm-workspace.yaml`); `pnpm audit --prod --audit-level high` in CI. |
| Attendee UI (M2) | Post-sign-in redirects pass `safeRedirectPath` (same-origin, attendee sections only, no `//`, backslashes or control characters; unit-tested). Selections carried through sign-in (`?select=`) are re-validated server-side against live availability. Malformed ids return 404 before reaching SQL (`assertUuid`). Pages read data through the same owner-checked services as the API; client components never hold prices that matter. QR codes are generated server-side from the ticket code and labelled display-only. Errors show generic copy; details stay in logs. |
| Governed actions (M3) | One executor for UI, API and AI (`invokeAction`): strict input, DB authorization with tenant from server context, resources pinned to it, per-action rate limits, preconditions; denials audited. HIGH actions from agents/automations wait for a human; approvals are bound to a SHA-256 hash of canonical params (including a snapshot of what is published), expire after 24 h, execute once in the effect's transaction, and re-check both people's permissions. Params, hash, decision and history are trigger-protected; no deletes. Agents have no approve tool. |
| AI boundary (M3) | Key, model and budget server-side only; Opus rejected for runtime; AI off unless fully configured. Monthly budget checked before every call; token, step and tool-call caps; timeouts. Prompts wrap attendee text and recommendation facts as untrusted data; the concierge holds read-only public tools; picks filtered to tool results and rendered from the DB. Model briefs stored only if their numbers are grounded. Usage ledger keeps tokens and cost, no content. No personal data is sent: the concierge sends the attendee's message only; organiser prompts contain aggregate figures. |
| Demand data (M3) | Subjects stored as keyed hashes (never raw user or visitor ids); the concierge records parsed intent, not free text; unmatched searches are re-checked server-side; per-IP limits on beacons. |
| Engineering intelligence (M4) | Control Center and platform actions require the platform-admin role, re-read from the database on every call (a forged session role is rejected, tested). Operational events are sanitized and append-only (trigger). External investigations: approval always, bound to the package content hash; no external agent connected. Simulated incidents are labelled, counted separately and refused in production. |
| Reconciliation (pre-M2) | Provider success after a failed attempt is accepted or refunded (never ignored); inferred failures are verified with the provider; `findUnreconciledProviderSuccesses` lists anything unaccounted for. Payment Idempotency-Keys are bound to a request hash. |

## Risk register

| ID | Risk | Severity | Status / mitigation |
| --- | --- | --- | --- |
| R-01 | No email verification: anyone can register any email address | Medium | Accepted for prototype (no email provider). Demo accounts use `.test`. Enable verification before real users. |
| R-02 | Content-Security-Policy allows inline scripts | Low (was Medium) | **Mitigated 2026-11-28** (ADR-0011): CSP on every route; only self + Unsplash images; no third-party scripts, foreign connections, framing or plugins. Inline scripts stay allowed because nonces are incompatible with Partial Prerendering. React escaping is the primary XSS defence. |
| R-03 | Reservation hoarding by bots | Medium (was High) | **Mitigated in M1**: atomic per-user cap, `max_per_order`, 10-minute holds, per-user rate limits. Residual: many accounts (no email verification, R-01). Production: WAF, bot management, waiting room, verified accounts. |
| R-04 | Prompt injection via event content or attendee messages | Medium (was High) | **Mitigated in M3**: untrusted text delimited as data; the concierge can only call public read-only actions; every tool call is re-authorized as the caller; publication needs a human. Residual: an injected concierge could still give a misleading (but catalogue-grounded) suggestion. Tested with a scripted injection. |
| R-05 | Approval parameter tampering or replay | Low (was High) | **Mitigated in M3**: hash of canonical params submitted by the approver, trigger-enforced immutability, single execution under concurrency, expiry, re-authorization and precondition re-check (tested). |
| R-06 | AI cost runaway | Low (was Medium) | **Mitigated**: atomic worst-case reservation before every call makes the monthly budget a hard ceiling under concurrency (tested); token/step/tool caps; per-person concierge limit with search fallback; usage ledger. Intended runtime ceiling: US$0.20/month (`AI_MONTHLY_BUDGET_MINOR=20`). Residual: ledgers are per database (local, test and Neon are independent). |
| R-20 | Demand signals can be inflated by a scripted client (many visitor ids) | Medium | Per-IP limits, sold-out-only and re-checked searches, daily dedupe, live/seed split shown, and the analysis labels interest as non-committal. Production: bot detection and weighting signed-in interest (waitlist) above views. |
| R-21 | A single person can both delegate to the agent and approve the result | Low | Accepted for the MVP: the agent acts for that person and the approval is still an explicit, audited human decision on exact params. A two-person rule is a policy switch. |
| R-22 | Concierge sends attendee free text to the AI provider (when enabled) | Low | Only for signed-in visitors, only the message (≤ 500 chars), no account data; labelled in the UI; disclosed in the privacy notice (/privacy). |
| R-23 | Production deployment is reachable before M5 release verification | Low (was Medium) | **Mitigated 2026-11-28** (ADR-0011): server-side password gate on every page and API, fail-closed without a password; only /privacy and self-authenticating machine endpoints are open. Remove with SITE_ACCESS=open after M5. |
| R-24 | Anyone holding the shared preview password can create an account | Low | Accepted for the private preview; rotate SITE_ACCESS_PASSWORD to revoke all access cookies at once. |
| R-25 | Incident evidence could leak secrets or personal data to an AI model or an external agent | Low | **Mitigated in M4**: everything is sanitized before storage (tested); the model and packages only ever see the sanitized report; prompts declare it untrusted data. |
| R-26 | An engineering agent escalates (runs external investigations, merges, deploys, edits financial records) | Low | **Mitigated in M4**: platform actions only, with the admin's rights; dispatch always needs a human approval bound to the package hash; no external agent connected; packages forbid merge, deploy and financial edits; severity never changes policy (tested with P0). |
| R-27 | Detection is pull-based with no alert channel | Medium | Incidents are visible in the Control Center only. Production: an alert sink (email/Slack) behind the recorder; not added (no paid infrastructure). |
| R-28 | Incident records include request paths and correlation ids | Low | No bodies, headers or user identifiers are stored; ids in paths are normalised to `:id`. |
| R-29 | A reviewer account could change production state | Low | **Mitigated in M5** (ADR-0014): `platform_viewer` has read access only; every write path re-checks the admin role from the database (tested per service and through the API). Revoke with `platform:provision --revoke`. |
| R-30 | The external coding agent spends credits or acts beyond its brief | Low | **Mitigated in M5**: off by default; per-run human approval; monthly run ceiling (default 1); idempotent launch; the agent works on a new branch and only opens a PR; no live call has been made. The key would be a Sensitive, server-only variable. |
| R-31 | Platform credentials for the deployed demo leak | Medium | Generated passwords live only in the git-ignored `.env.neon` (never printed, committed or put on Vercel); the whole site is behind the gate; rotate with `--rotate`; reviewer accounts are read-only. |
| R-32 | Provider-supplied URLs rendered in the Control Center | Low | Only plain `https:` URLs are stored (`safeHttpsUrl`). |
| R-33 | Waitlist requests are linked to accounts (needed to notify) | Low | Disclosed in the privacy notice (corrected in M5: it previously said only a hash was stored, while the account was already kept for waitlist requests); organizers see counts only; notifications contain only the recipient's own request and public session facts. |
| R-34 | Notification content or links used for phishing | Low | Text written by the server from stored facts (no user or AI input); links are app-relative (check constraint). |
| R-35 | Cursor API keys cannot be scoped to one repository | Medium (only if enabled) | Isolation via the Cursor GitHub App installed on this repository only and branch protection on `main`; the app sends one repository; monthly run ceiling, maximum run duration, per-run human approval. |
| R-07 | Better Auth `get-session` returns the session token to same-origin JavaScript | Low | Library behaviour; impact requires XSS (see R-02). Revisit with CSP. |
| R-08 | Rate-limit key is the client IP from `x-forwarded-for` | Low | Correct behind Vercel's proxy; would need `trustedProxies` behind another proxy. |
| R-09 | Moderate advisory GHSA-67mh-4wv8-2f99 in `esbuild ≤ 0.24.2`, pulled via `better-auth → drizzle-kit` peer | Low | Affects esbuild's dev server only, which we do not run. Track upstream. |
| R-10 | Deployed DB role has DDL privileges | Medium | **Neon-ready**: SQL-created `gothere_migrator` / `gothere_app` (not `neon_superuser`), grants re-applied by every migration, `pnpm db:check-role` proves the runtime role's limits. Rehearsed on a Neon-like database incl. the full e2e suite as the runtime role. Must be applied on Neon before public deployment. |
| R-11 | Platform admin demo credentials | High if leaked | **Mitigated in M1**: admin not seeded in preview/production unless `SEED_ALLOW_ADMIN=true`; password only from env; never displayed. |
| R-12 | Double charge after a provider timeout plus an attendee retry | Medium | By design both successes are recorded; one is accepted, the other auto-refunded (simulated) and visible. Production: provider-side idempotency keys. |
| R-13 | A leaked webhook secret would allow forged notifications | Medium | Forgeries still need a matching attempt, an active unexpired reservation and the exact amount to produce tickets. Rotate `PAYMENT_WEBHOOK_SECRET`; real providers add per-endpoint secrets and IP allow-lists. |
| R-14 | Application rate limits are per user, not per IP | Low | Auth endpoints are per IP (Better Auth). Anonymous catalogue reads are unthrottled; CDN caching and WAF in production. |
| R-15 | `after()` maintenance passes add work to attendee requests | Low | Bounded (10 jobs), best-effort; correctness never depends on them. |
| R-16 | A hold released while its payment is pending ends as a refund | Low | **Mitigated in M2**: the checkout offers release only when no payment is in flight. The API still allows it; outcome stays deterministic. |
| R-17 | Imagery is hotlinked from Unsplash | Low | Availability and privacy (Unsplash sees image requests). Production: copy approved images to our own storage/CDN. Required `img-src` entry for the future CSP. |
| R-18 | Simulator demo controls are visible in checkout when enabled | Low | Only where `PAYMENT_SIMULATOR_SCENARIOS=enabled` (default off outside local/test); they affect only the caller's own simulated payment. Keep disabled on any public demo. |
| R-19 | The opportunistic maintenance throttle is per server instance (in memory) | Low | Optimisation only, never a source of truth; correctness uses the database clock. Prevents polling stampedes that saturated a 5-connection pool under 12 parallel browsers. |

Critical or unmitigated High findings block public deployment.
