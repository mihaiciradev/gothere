# M5 implementation report — Verification, Living Ticket and release

| | |
| --- | --- |
| Milestone | M5 — Functional completeness, engineering intelligence access, verification, demo preparation, release |
| Status | Complete, pushed and deployed (CI green). **Awaiting CTO review.** No further milestone started. |
| Baseline | `451dbf6` (M4 approved) |
| Report date | 2026-11-28 |
| Paid infrastructure added | None. No Cursor credits consumed. No live AI calls in M5 (all automated tests use mocked providers). |
| Deployment | Behind the password gate; see §9 for the verified deployment. |

Related: [demo guide](../demo.md) · [manual testing instructions](../manual-testing.md) · [ADR-0014](../adr/0014-reviewer-role-and-external-agent-adapter.md) (reviewer role,
Cursor adapter) · [ADR-0015](../adr/0015-living-ticket.md) (Living Ticket) · [operations.md](../operations.md) ·
[invariants.md](../invariants.md) · [security.md](../security.md) · load data [`m5/load-results.json`](m5/load-results.json) ·
screenshots [`m5/`](m5/).

---

## 1. Requirements audit (product.md)

| # | Requirement | Status after M5 | Where |
| --- | --- | --- | --- |
| P0 | Attendee discovery | ✅ | `/`, `/discover`, filters, event pages |
| P0 | Authentication and tenant isolation | ✅ | Better Auth; composite tenant FKs; `requireOrganizationPermission`; tested |
| P0 | Transactional ticketing | ✅ | Atomic holds, counters, state machines; load-tested (§5) |
| P0 | Recoverable simulated payment failures | ✅ | 7 simulator scenarios, reconciliation, refunds; load-tested probes (§5) |
| P0 | Availability-aware concierge | ✅ | Haiku with tools + deterministic fallback; signed-in only |
| P0 | Organizer intelligence dashboard | ✅ | `/organizer`, `/organizer/intelligence` |
| P0 | AI unmet-demand analysis | ✅ | Deterministic analysis + grounded briefs |
| P0 | Business Action Registry | ✅ | 9 actions; one executor for UI, API and AI |
| P0 | Governed AI draft creation and publication | ✅ | Parameter-bound, single-use approvals |
| P0 | Meaningful automated tests | ✅ | §6 |
| P1 | **Event companion (Living Ticket)** | ✅ **new in M5** | §2 |
| P1 | Control Center | ✅ (+ read-only reviewers in M5) | §3 |
| P1 | Incident detection with AI diagnosis | ✅ | M4 |
| P1 | AI usage and cost visibility | ✅ | `/control/ai` |
| P1 | Controlled load test | ✅ **new in M5** | §5 |
| P2 | Real Cursor Cloud Agent investigation | ⚙️ **Prepared, off** (needs your authorization) | §4 |
| P2 | External AI tool integration (MCP) | ❌ Not built | §10 |
| P2 | Advanced visual effects | Partial (motion, parallax, reveal) | — |

**Remaining gaps, by demonstration value** (none blocks the demo):

| Priority | Gap | Demo value | Effort |
| --- | --- | --- | --- |
| ~~1~~ ✅ | **Done after conditional approval (§12.1):** notify waitlisted people when the AI-proposed second session is published (in-app inbox; no email provider) | High: closes the loop for attendees, not only organizers | S–M |
| 2 | Organizer UI for event, inventory, programme and guide editing (API-only today; programme/guide seed-only) | Medium-high | M |
| 3 | Entry check-in (organizer scans QR, ticket → `checked_in`; the Living Ticket would show it) | Medium | M |
| 4 | Alert channel for P0/P1 incidents (R-27) | Medium for operations, low on stage | S (needs a free channel decision) |
| 5 | MCP server exposing the action registry to external AI tools (P2) | Medium for an AI-native story | M |
| 6 | Password reset / email verification (needs an email provider) | Low for a demo | M |

## 2. Living Ticket (pillar 03) — new

The ticket page is now an event companion (ADR-0015). Server-rendered, no AI and no cost.

- **Phases** from the database clock in the event's time zone: *before the event* (countdown, opening, venue),
  *event day* (gates open time), *live* (on now, next for you, finished days collapsed), *after the event*.
- **Your plan**: the holder's own booked experiences.
- **Programme** by day with stages; **overlaps** with your bookings are flagged (e.g. the producer talk vs Lumi Okon).
- **Experiences at this event**: live, expiry-aware availability; *Book*, or *Join the waitlist* when sold out (which
  feeds unmet-demand intelligence); clash warnings before you book.
- **On the day**: entry, getting there, accessibility, payments, food, safety, lost & found (seeded per event).
- **Contextual tips** built only from stored data.
- **Demo preview** (`?at=`): shows festival-day behaviour today, labelled "Preview", bounded to the event window,
  writes nothing. Shown outside `APP_ENV=production`.
- Data: `event_programme_slots`, `event_guide_entries` (tenant-pinned, migration 0012), seeded for Halcyon Shore
  (14 slots, 7 guide topics) and Echo Valley.
- Owner-only (`getTicketForUser`), tested; 6 integration tests, 1 e2e journey on desktop and mobile with axe.

## 3. Engineering intelligence access

### Platform administrator on Neon
Provisioned with `pnpm platform:provision --env-file=.env.neon --role=admin` (§9 lists the actual result). The
password was generated into `.env.neon` and never printed, logged or committed. **How to sign in:** see §11.

### Read-only reviewers
New role `platform_viewer` (ADR-0014). Every Control Center read model accepts admins and reviewers; every change
(status, engineering agent, simulations, packages, external investigation requests, approvals) re-checks the admin
role from the database. The UI shows *Read-only reviewer access* and hides controls; the API answers 403 regardless
(tested per service, through the HTTP API, and in the e2e journey). Accounts: `--role=reviewer`, `--rotate`, `--revoke`.

## 4. Cursor Cloud Agent integration — prepared, not enabled

- Adapter for the Cursor Cloud Agents **API v1** (`POST /v1/agents`, run status from `/v1/agents/{id}/runs/{runId}`,
  PR from `git.branches[].prUrl`), checked against Cursor's published OpenAPI document.
- **Off by default**: needs `EXTERNAL_AGENT=cursor`, `CURSOR_API_KEY`, `CURSOR_REPOSITORY_URL`. Tests and e2e force it
  off. **No request has ever been sent to Cursor and no credits were used.**
- Flow when enabled: human approval (HIGH, always) → only durable intent inside the transaction (job
  `investigation.dispatch`) → the job launches the agent outside any transaction → the maintenance pass polls the run
  → `completed`/`failed` with the pull-request link in the Control Center. Merge stays human.
- Spend controls: monthly run ceiling (default **1**, checked at approval and at launch); deterministic agent id
  `bc-<packageId>` so a retried job adopts the existing run (409) instead of paying twice; permanent errors are not
  retried. Agent prompt forbids merging, deploying, touching migrations, env files, secrets and CI.
- Tested with a fake HTTP layer (6 unit tests) and a fake port end to end (4 integration tests).

## 5. Load and concurrency (measured)

`pnpm build && pnpm load:test --users=300 --duration=15 --concurrency=40`. Isolated database `gothere_load` on the
local Docker server (the `gothere` database and Neon untouched); production build, single Node process, DB pool 10;
gate, AI and external agent off; auth rate limits off so sign-up is not the bottleneck; simulated payments.
Machine: AMD Ryzen 5 5600H (12 threads), 17 GB, Windows 11, PostgreSQL 17 in Docker, client on the same machine.

| Scenario | Requests | Throughput | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- | --- |
| `GET /api/events` (40 concurrent) | 5,074 | 338 req/s | 116 ms | 144 ms | 168 ms | 0 |
| `GET /api/events/:slug` | 4,786 | 319 req/s | 122 ms | 160 ms | 175 ms | 0 |
| `GET /events/:slug` HTML (20 concurrent) | 980 | 65 req/s | 109 ms | 716 ms | 823 ms | 0 |
| Sign-up (password hashing, 20 concurrent) | 300 | 38 /s | 433 ms | 846 ms | 1,007 ms | 0 |
| **Flash sale: 300 buyers at once for 150 seats** — reserve | 300 | 109 req/s | 2.39 s | 2.69 s | 2.71 s | 150 × 409 sold out (expected) |
| Flash sale — pay the 150 holds at once | 150 | 65 req/s | 2.23 s | 2.28 s | 2.29 s | 0 |
| Sustained checkout (reserve + pay, 40 concurrent) | 699 | **45 orders/s** | 860 ms | 1.09 s | 1.24 s | 0 |

**Correctness under load (from the database afterwards):** Hot Session `sold = 150 = capacity`, `reserved = 0`,
**150 tickets, 0 oversold items, 0 sold-counter mismatches, 0 double-accepted payments, 0 unprocessed provider
successes, 0 dead jobs**; 852 orders = 150 + 699 + 3 probes.

**Failure, recovery and idempotency probes (HTTP):** the same reservation request sent twice concurrently with one
idempotency key → one reservation; the same payment sent twice concurrently → 1 attempt, 1 order. Decline → status
`failed`, hold kept, retry → order. Provider timeout → `unknown` → one maintenance pass → reconciled, `converted`.

The first full attempt aborted mid-run with "connection refused" on the load server (its output was not captured);
logging was added and the rerun above completed cleanly. A 20-user smoke run before it also passed every invariant.

### Measured capacity vs projected production scalability

| | Measured here | Projection for Vercel + Neon (not measured) |
| --- | --- | --- |
| What limits throughput | One Node process with 10 DB connections on a laptop; contended seats serialize on one inventory row lock (by design: correctness first) | Vercel runs many function instances; Neon pooled connections (PgBouncer). Hot-row serialization remains the ceiling for a single sold-out item |
| Reads | ~330 req/s per process | Scales with instances; event pages are Partial Prerendered and cacheable at the edge |
| Checkout | ~45 orders/s per process | Higher with instances until Postgres write capacity / row locks dominate; Neon free tier compute (0.25–2 CU, autosuspend) and cold starts will lower it — **a load test against Neon would spend its free-tier compute hours, so it was not run** |
| Flash sale latency | p95 2.7 s for 300 simultaneous buyers of one item | Similar or worse (network round trips to Neon); a waiting room would be the production answer (excluded by scope) |

These numbers prove correctness under contention and give an order of magnitude per process. They do not prove
production capacity: no CDN, no network latency, client and server on one machine, no cold starts.

## 6. Verification results

| Gate | Result |
| --- | --- |
| typecheck, lint, boundaries (225 modules, 0 violations), `drizzle-kit check` (no drift) | Pass |
| Vitest unit | **63 / 63** |
| Vitest integration (real PostgreSQL) | **172 / 172** (19 files) |
| Seed twice | Pass (idempotent) |
| Build | Pass |
| Playwright e2e (desktop + mobile, axe WCAG 2.1 AA, CI mode, production build) | **56 passed**, 16 skipped by design, 0 failed (the organizer journey now includes the attendee notification) |
| `pnpm audit --prod --audit-level high` | Pass (1 moderate advisory, no high/critical) |
| Load and concurrency | §5 |

New tests in M5: `living-ticket` (6), `platform-reviewer` (3), `external-agent` (4 integration + 6 unit),
`demo-reset` (4: loop → reset → loop again, history kept, repeatable, pending approval harmless), e2e `living-ticket.spec.ts` (Living Ticket journey with a festival-day preview; reviewer journey).

### Overselling, payments, recovery, idempotency, tenant isolation
Covered by the existing integration suites (reservations, payments, payment-reconciliation, database-invariants,
organization-authorization, governed-actions), all green, **plus** the HTTP load probes above. Tenant isolation
additionally covers the new programme and guide tables (composite FKs, tested).

### Security review (M5 changes)
- Reviewer role: read-only by construction; tested on every write path.
- External agent: off by default; credentials server-only; no network call inside transactions; idempotent launch;
  monthly ceiling; provider URLs restricted to https.
- Living Ticket: owner-only; `?at` bounded and presentation-only.
- Platform credentials: generated into the git-ignored `.env.neon`, never printed or committed; not on Vercel.
- Unchanged and re-verified on the deployment: gate fail-closed, CSP, HSTS, nosniff, frame-ancestors none.
- Risk register: R-29 to R-32 added.

### Accessibility, mobile, performance, visual quality
- axe (WCAG 2.1 AA, serious/critical) runs in every e2e journey on desktop and mobile, including the Living Ticket
  (before and during the event) and the reviewer Control Center.
- Living Ticket on mobile: ticket first (what you show at the gate), companion below; desktop: sticky ticket beside
  the companion. Accordions are native `<details>` (keyboard and screen-reader friendly); "now" is `aria-current`.
- Page metrics (production build, local, desktop, no CDN; indicative): `/` TTFB 43 ms, LCP 780 ms (hero photo), CLS 0.002; `/discover` LCP 236 ms; event page LCP 280 ms; `/sign-in` LCP 220 ms; ~213–227 KB JS per page; CLS ≤ 0.002 everywhere.
- Visual review of the three interfaces: see §7 and the screenshots.

## 7. Visual review

All three interfaces were re-captured on the M5 production build, desktop and mobile (48 screenshots in [`m5/`](m5/),
from the e2e journeys with axe):

| | Desktop | Mobile |
| --- | --- | --- |
| Attendee home | ![](m5/desktop-home.jpg) | ![](m5/mobile-home.jpg) |
| Event and tickets | ![](m5/desktop-event-tickets.jpg) | ![](m5/mobile-event-tickets.jpg) |
| Checkout (declined → retry) | ![](m5/desktop-checkout-declined.jpg) | ![](m5/mobile-checkout-declined.jpg) |
| Living Ticket, before the event | ![](m5/desktop-living-ticket-before.jpg) | ![](m5/mobile-living-ticket-before.jpg) |
| Living Ticket, festival-day preview | ![](m5/desktop-living-ticket-live.jpg) | ![](m5/mobile-living-ticket-live.jpg) |
| Organizer intelligence | ![](m5/desktop-organizer-intelligence.jpg) | ![](m5/mobile-organizer-intelligence.jpg) |
| Organizer approval | ![](m5/desktop-organizer-approval.jpg) | ![](m5/mobile-organizer-approval.jpg) |
| Organizer outcome | ![](m5/desktop-organizer-outcome.jpg) | ![](m5/mobile-organizer-outcome.jpg) |
| Control Center health | ![](m5/desktop-control-health.jpg) | ![](m5/mobile-control-health.jpg) |
| Control Center incident | ![](m5/desktop-control-incident.jpg) | ![](m5/mobile-control-incident.jpg) |
| Control Center as a reviewer | ![](m5/desktop-control-reviewer.jpg) | ![](m5/mobile-control-reviewer.jpg) |

- **Attendee** (immersive, editorial): consistent type, imagery and lime/obsidian palette; the Living Ticket keeps the
  paper-ticket card (photo, tear line, QR) and adds a quiet companion — lime for your bookings, violet for "live",
  amber for clashes. Adjusted during review: Now/Next markers only on the day; finished days collapse; "On now" tip.
- **Organizer** (structured, commercial, light surface): evidence, proposal, assumptions and risks read as one card;
  the approval screen shows exactly what is approved, including on mobile. Fixed during review: the "Searches that
  found nothing" grid filled empty cells with a grey block (now plain cell borders).
- **Control Center** (technical, dense, dark): clear live-vs-simulated separation, reviewer notice, controls removed
  rather than disabled for reviewers, the package panel says whether an external agent is connected.
- Screenshots come from the local test database, so they include e2e fixture names (e.g. "E2E Festival") rather than the
  seeded Halcyon Shore data you will see on the deployed preview.
- Not changed, by your decision: existing imagery.

## 8. Demo preparation

- [docs/demo.md](../demo.md): exact URLs, accounts, password sources and a step-by-step walkthrough of every feature.
- [docs/manual-testing.md](../manual-testing.md): numbered manual test steps with expected results (gate, attendee,
  Living Ticket, organizer loop and permissions, Control Center admin and reviewer, accessibility, local-only checks,
  pre-recording reset).
- **Sunset Sessions on Neon is kept unchanged, as you decided**: recommendation published, AI-created second session
  live (**0 tickets sold**). It will be reset immediately before recording the final video. (Earlier drafts of this report
  said "1 live order" as if it belonged to the scenario; see §12.2.)
- **Reset command — documented, safe, repeatable** ([operations.md § Demo reset](../operations.md#demo-reset)):
  - `pnpm demo:reset --env-file=.env.neon` is a **dry run** (read-only): today it reports it would archive the
    published recommendation and *Sunset Sessions on the Pier · Second session* (0 tickets, 0 pending approvals).
  - `pnpm demo:reset --env-file=.env.neon --confirm` applies it in one transaction and prints before/result/after.
  - Refuses `APP_ENV=production`; a remote database only with an explicitly named env file; deletes nothing (archive
    + closed sales; tickets, orders, payments, approvals and audit untouched); writes `demo.scenario_reset` to the
    audit trail; only AI-created experiences are touched; a publication still awaiting approval can no longer execute.
  - Tested: full loop → reset → loop again; a second reset is a no-op; the dry run changes nothing; a pending approval
    fails safely. Found and fixed while testing: the second run would have failed on the reused draft slug.

## 9. Release

| Step | Result |
| --- | --- |
| Neon | Migrations 0012–0013 applied as `gothere_migrator` (runtime grants re-applied); seed re-run (adds programme and guide; idempotent, no admin seeded); role check passed on direct and pooled connections |
| Platform accounts on Neon | `admin@control.gothere.test` (platform_admin) and `reviewer@control.gothere.test` (platform_viewer) created; passwords generated into `.env.neon` only |
| Commits | `ab2d8b3` "Add living ticket, read-only reviewers and M5 verification"; `4f380ca` release results; then "Make demo reset a dry run by default and add manual testing" (dry-run/--confirm reset, manual testing instructions, full M5 screenshot set, organizer grid fix) |
| CI | Passed on `ab2d8b3` (typecheck, lint, boundaries, unit, integration, drift, seed twice, build, Playwright, audit): https://github.com/mihaiciradev/gothere/actions/runs/46166347173 |
| Vercel production | Ready, aliased to https://gothere.mihaic.me |
| Checked from outside | `/`, `/tickets`, `/control` → 303 to `/access`; `/api/events` and `POST /api/control/simulations` → 401 (gate); `/privacy` 200; cron → its own "Invalid operations credentials"; webhook → "Invalid notification signature"; CSP, HSTS, nosniff, `X-Frame-Options: DENY` present |
| Not checked by me | Anything behind the gate on the deployment (I do not use the gate password). Please sign in as the admin and the reviewer once (§11). |
| Site stays password-protected | Yes |

## 10. Limitations

- **External agent**: prepared and tested against Cursor's published contract with fakes only; no live run, so the
  first real run may surface API details (v1 is in public beta). Cost is bounded by run count, not currency.
- **Load**: measured on one laptop process; production capacity on Vercel + Neon is a projection (§5). The flash sale
  is correct but slow at the head of the queue (p95 2.7 s for 300 simultaneous buyers); no waiting room (out of scope).
- **Living Ticket**: no push notifications, no programme-change feed, no organizer editor for programme and guide
  (seeded), no check-in; the QR code is display-only.
- **Notifications** are in-app only (no email or push): people learn about a new session the next time they open the app.
- **Reviewers** see the same operational data as admins (sanitized; fictional on the preview).
- **Detection** remains pull-based without an alert channel (R-27); browser errors are not collected.
- Payment **failure scenarios** are off on the deployed preview (simulator default); they are demonstrated locally.
- The access-gate e2e test was timing-sensitive on this machine (typing before the streamed form hydrated); the test now
  waits for the page to settle. A real user typing in the first instant could see the field cleared once; not
  reproduced by hand.
- Unchanged from earlier milestones: no password reset/email verification, Unsplash hotlinking (R-17), CSP allows
  inline scripts (PPR).

## 11. What you need to do

**Before presenting**

1. **Find the credentials** (all in `E:\gothere\.env.neon`, git-ignored; open it in an editor):
   - `PLATFORM_ADMIN_PASSWORD` → sign in at https://gothere.mihaic.me/sign-in as **admin@control.gothere.test**, then
     open https://gothere.mihaic.me/control.
   - `PLATFORM_REVIEWER_PASSWORD` → **reviewer@control.gothere.test** (read-only Control Center), for reviewers.
   - `SEED_DEMO_PASSWORD` → attendees `maya@attendee.gothere.test`, `luca@attendee.gothere.test`; organizers
     `irina@tidal.gothere.test` (owner), `radu@tidal.gothere.test` (analyst), `sam@northlight.gothere.test` (other tenant).
   - Site gate: the `SITE_ACCESS_PASSWORD` you set on Vercel (not stored anywhere I can read; if lost, set a new one in
     Vercel → Settings → Environment Variables → Production and redeploy).
2. **Run the manual tests** in [docs/manual-testing.md](../manual-testing.md) (§1–§7, about 40 minutes). They also cover
   what I could not check myself: everything behind the gate on the deployment.
3. **Immediately before recording**: [manual-testing §9](../manual-testing.md#9-before-recording-the-final-video-sunset-sessions-reset)
   — dry run, then `pnpm demo:reset --env-file=.env.neon --confirm`, then *Run demand analysis*; follow
   [docs/demo.md](../demo.md).

**Decisions**

4. **Cursor Cloud Agent trial**: authorize or not — see §12.3 for what was verified and the prerequisites (Cursor
   GitHub App on this repository only, branch protection on `main`, a Cursor spend limit, optionally a pinned model).
   Correction: a Cursor API key **cannot** be scoped to one repository; isolation is enforced on GitHub.
5. **Payment failure scenarios on the deployed preview**: keep off (default) or set `PAYMENT_SIMULATOR_SCENARIOS=enabled`.
6. **Gate removal**: keep the site gated (as instructed) until you sign off; then `SITE_ACCESS=open`.
7. ~~Which gap to build next~~ — done: in-app waitlist notifications (§12.1). No further features are planned.

Already decided (recorded): single human approval for HIGH actions; existing imagery kept; no public admin
credentials; no paid infrastructure; runtime AI ≤ US$0.20/month; Sunset Sessions on Neon kept until the recording;
no Cursor credits until you authorize them.

**Hygiene**

8. Share reviewer credentials privately; afterwards rotate: `pnpm platform:provision --env-file=.env.neon --role=reviewer --rotate`
   (or `--revoke`), and set a new gate password if it was shared widely.

## 12. Final pass after conditional approval (2026-11-28)

### 12.1 In-app waitlist notifications — the loop is closed

attendee demand (*Notify me* on a sold-out session) → unmet-demand analysis → AI-proposed second session → human
approval → on sale → **the attendees who asked are told in their Inbox** → their purchases are attributed.

- When an approved publication of an **AI-proposed** experience executes, every signed-in person on the waitlist for
  its source session gets one notification, **in the same transaction** (never a published session with an untold
  waitlist, never a notice for a session that did not publish). Unique per person and session; audit record
  `notifications.waitlist_new_session`. No email provider, no job, no external service ([ADR-0016](../adr/0016-waitlist-notifications.md)).
- Text is written by the server from stored facts (source session, new time in event time, place, price, places, "places
  are not held for you"); links are app-relative (database check). No AI involved.
- Attendee: header **Inbox** with an unread count, `/notifications`, *See the new session*, *Mark all as read*.
  Organizer: the approval confirmation says how many were told; the recommendation outcome shows **Waitlist told
  in-app** and how many of them bought.
- Privacy notice corrected: it said waitlist requests were stored only as a one-way hash, but the account was already
  kept for waitlist requests (and is now used to notify). Organizers still see counts only.
- Demo: Maya presses *Notify me* on *Sunset Sessions · Saturday* before the approval; she stays on the list across
  resets, so every recorded run notifies her again ([demo.md §3–4](../demo.md), [manual tests §4b, §9](../manual-testing.md)).
- Tests: 7 integration tests (once per person, never twice, own rows only, outcome counts, hand-made experiences notify
  nobody, repeatable with the reset, app-relative links), e2e organizer journey extended to the attendee's inbox
  (desktop + mobile, axe). Screenshots: [`m5/desktop-attendee-notification.jpg`](m5/desktop-attendee-notification.jpg),
  [`m5/desktop-organizer-outcome.jpg`](m5/desktop-organizer-outcome.jpg).

### 12.2 The Sunset Sessions "live order" — clarified

Read-only query on Neon: the deployment's only live order (2026-11-28 15:57:53 UTC, €226, 4 tickets) was **2 × Chef's
Table · Friday and 2 × Sunrise Yoga · Sunday**, placed about 2½ minutes **before** the second session was published
(16:00:21 UTC). The AI-created *Sunset Sessions on the Pier · Second session* has **0 sold, 0 reserved** of 150, so its
outcome correctly shows €0. My earlier report wrongly presented that order as part of the scenario; the data and
the attribution were right, the sentence was not. There are no live waitlist requests on Neon (the Sunset demand is
seeded and anonymous), so nobody would have been notified by that earlier publication.

### 12.3 Cursor adapter — verified before a live trial (still no call, no credits)

Checked against Cursor's published OpenAPI document and the v1 endpoints page (details: [ADR-0014 addendum](../adr/0014-reviewer-role-and-external-agent-adapter.md#addendum--contract-verification-before-a-live-trial-2026-11-28)).

| Area | Result |
| --- | --- |
| **API compatibility** | Every request field matches the schema (`agentId` pattern `^bc-<uuid>$`, `prompt.text`, `repos[{url, startingRef}]`, `workOnCurrentBranch`, `autoCreatePR`, `mode`); run statuses and `git.branches[].prUrl` as implemented. Fixed: 401 error shape; adoption only on `409 agent_id_conflict` (other 409s such as `agent_archived` are now permanent errors) |
| **Cost controls** | Monthly run ceiling (default 1), now **race-free** (slot reserved under an advisory lock before the network call; tested with two simultaneous approvals → exactly one launch); new **maximum run duration** (default 60 min, Cursor documents none: longer runs are cancelled); optional pinned model (`CURSOR_MODEL`); per-run human approval. Cursor bills plan usage at the model's rate and asks for a spend limit — set one in the Cursor dashboard before enabling |
| **Repository isolation** | The app sends exactly one repository and asks for a new `cursor/…` branch plus a pull request. **A Cursor key cannot be restricted to one repository**, and Cursor does not document whether an agent could push to the default branch → enforce on GitHub: Cursor GitHub App installed on this repository only; `main` protected (PR + review, no direct/force pushes) |
| **Retry guarantees** | Job retried at most 3 times with backoff on transient errors (timeouts, 5xx, 429), always with the same agent id → a retry after a lost response adopts the existing run instead of paying twice (tested); permanent errors fail the package and release the slot (tested); a recorded run is polled every ≥ 2 min, at most 5 per pass |

Live trial checklist (needs your approval): Cursor plan with Cloud Agents + spend limit; GitHub App scoped to
`mihaiciradev/gothere`; branch protection on `main`; Vercel Production (Sensitive): `EXTERNAL_AGENT=cursor`,
`CURSOR_API_KEY`, `CURSOR_REPOSITORY_URL=https://github.com/mihaiciradev/gothere`, optionally `CURSOR_MODEL`,
`EXTERNAL_AGENT_MONTHLY_RUN_LIMIT=1`, `EXTERNAL_AGENT_MAX_RUN_MINUTES=30`; redeploy; then one simulated incident →
package → request → approve; the next maintenance pass (cron, or `/api/operations/run`) launches it.

### 12.4 Release of this pass

| Step | Result |
| --- | --- |
| Gates (local) | typecheck, lint, boundaries (233 modules, 0 violations), no migration drift, **63 unit**, **172 integration**, seed, build, **Playwright 56 passed / 16 skipped / 0 failed** |
| Neon | Migrations 0014 (notifications) and 0015 (external run start) applied as the migrator; runtime grants re-applied; role check passed; Sunset Sessions untouched (second session 0 sold, still published) |
| Commit | `9f6773c` "Notify the waitlist in-app and harden the Cursor adapter" |
| CI | Passed: https://github.com/mihaiciradev/gothere/actions/runs/46172786607 |
| Vercel production | Ready on https://gothere.mihaic.me |
| Checked from outside | `/`, `/notifications`, `/control` → 303 to the gate; `/api/me/notifications`, `/api/events` → 401; a payment-scenario request is stopped by the gate; `/privacy` 200; CSP, HSTS, `X-Frame-Options: DENY`, nosniff present |
| Not checked by me | Signed-in pages on the deployment (I do not use the gate password): manual tests §4b and §9 cover the new flow |

### 12.5 Unchanged, as instructed
Payment failure controls stay disabled on the deployment; the site stays gated; Sunset Sessions on Neon stays as it
is until the recording; no Cursor execution, no paid services, no other features.
