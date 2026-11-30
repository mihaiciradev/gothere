# Project state

Last updated: 2026-11-30 · Current milestone: **M5 complete — awaiting CTO review**. No further milestone is planned until the review is closed.

Review packages: [reports/m0-report.md](reports/m0-report.md) · [reports/m1-report.md](reports/m1-report.md) · [reports/m2-report.md](reports/m2-report.md) · [reports/m3-report.md](reports/m3-report.md) · [reports/m4-report.md](reports/m4-report.md) · [reports/m5-report.md](reports/m5-report.md) · demo: [demo.md](demo.md).

## Milestones

| Milestone | Status |
| --- | --- |
| M0 Architecture and foundation | ✅ Done (conditionally approved) |
| M1 Transactional ticketing engine | ✅ Done (conditionally approved) |
| M2 Attendee experience | ✅ Done |
| M3 AI and organizer intelligence | ✅ Done (approved) |
| M4 Engineering intelligence | ✅ Done (approved) |
| M5 Verification and release | ✅ Done (pending review) |

## M3 delivered

- Demand signals (waitlist, sold-out views, unmatched searches) with keyed-hash subjects; seeded Sunset Sessions scenario (384 interested).
- Organizer interface: overview, event insights, intelligence (recommendations with evidence, proposal, assumptions, risks, outcome), approvals.
- Deterministic unmet-demand analysis; grounded briefs; outcome attribution from live orders.
- Business Action Registry with one executor for UI, API and AI; parameter-bound, single-use, expiring approvals (trigger-guarded).
- AI Gateway (Anthropic adapter, budget, timeouts, usage ledger), concierge and organiser agent, each with a deterministic fallback.
- Quality: 166 Vitest tests (40 unit, 126 integration), 42 Playwright tests on desktop and mobile including axe.

## M4 delivered (2026-11-28)

- Pre-M4 hardening: server-side access gate (fail-closed), CSP, privacy notice, AI only for signed-in visitors (ADR-0011).
- Incidents: sanitized append-only operational events, deduplicated incidents, severity, technical and commercial impact, detectors in every maintenance pass, route-level error detection (ADR-0012).
- Governed engineering agents: platform-scope actions, engineering agent (AI with checked citations or runbook), investigation packages, external dispatch always approved and not connected (ADR-0013).
- Control Center: health, incidents, transactions, AI usage, audit; simulated scenarios labelled apart from live telemetry.
- Quality: 201 Vitest tests (55 unit, 146 integration), 52 Playwright tests (desktop + mobile, axe).

## M5 delivered (2026-11-28)

- Living Ticket (ADR-0015): phases, the holder's plan, programme with clashes, bookable experiences with live
  availability, on-the-day guide, contextual tips, labelled festival-day preview.
- Read-only Control Center reviewers (`platform_viewer`) and `platform:provision`; admin and reviewer provisioned on Neon.
- Cursor Cloud Agents v1 adapter, prepared and off (ADR-0014): durable job outside transactions, idempotent launch,
  monthly run ceiling, status sync with PR link.
- Isolated load test (`pnpm load:test`): 300 buyers / 150 seats → exactly 150 sold, 0 oversold; ~45 orders/s per process.
- Repeatable demo: `pnpm demo:reset` (dry run; `--confirm` to apply) archives a completed Sunset Sessions run without deleting anything; demo guide and manual testing instructions.
- In-app waitlist notifications when an AI-proposed session goes on sale (ADR-0016): the loop now returns to the attendee.
- Cursor adapter verified against the published contract; race-free monthly ceiling, maximum run duration.
- Quality: 235 Vitest tests (63 unit, 172 integration), Playwright desktop + mobile with axe (56 passed).

## Brand and media refresh (2026-11-30, CTO request)

- Brand symbol (rising trajectory to a lime point), favicon SVG/ICO, Apple touch and app icons, web manifest, Open Graph image and fuller page metadata (event pages carry their own title and summary).
- Photography replaced with curated Pixabay images, self-hosted as WebP renditions in `public/media` (migration 0016 remaps existing rows); Unsplash removed from CSP. Sources and licence: [assets.md](assets.md). Originals for the film: `E:\gothere-film\library`.

## Pre-M4 readiness (2026-11-28)

- Neon migrated (through 0008), seeded, restricted runtime role verified on direct and pooled connections; no administrator account. See [operations.md § Neon setup](operations.md#neon-setup).
- AI budget is a hard ceiling under concurrency (atomic reservations, migration 0008). Live Haiku inference verified for concierge, organiser agent and briefs: 26 calls, US$0.008605 total (cap US$0.02). See [operations.md § Runtime AI](operations.md#runtime-ai).
- CTO decisions recorded: single human approval for HIGH actions; keep current imagery (superseded 2026-11-30, see below); no public admin credentials; no paid infrastructure; runtime AI ceiling US$0.20/month.
- The production deployment is already public at https://gothere.mihaic.me (Git-connected; R-23).

## Known limitations

- The external coding agent is prepared but off (no credits authorized); no investigation has actually run.
- Detection is pull-based with no alert channel (R-27); browser errors are not collected.
- Notifications are in-app only (no email or push).
- Organizer screens cover intelligence and approvals; event, inventory, programme and guide editing are API/seed-only.
- No email verification, password reset or social sign-in. QR codes are display-only (no check-in).
- CSP allows inline scripts (PPR, ADR-0011).
- Load numbers are from one laptop process; production capacity on Vercel + Neon is projected, not measured.

## Next actions (after the M5 review)

1. CTO decisions in [reports/m5-report.md §11](reports/m5-report.md#11-what-you-need-to-do).
2. Highest-value gaps: waitlist notification when a recommended session is published; organizer editing screens;
   check-in.
3. Release checklist: remove the gate (`SITE_ACCESS=open`) only after sign-off; alert sink decision (R-27).

## Open decisions for the CTO

- Whether to authorize a Cursor Cloud Agent trial (checklist in reports/m5-report.md §12.3; isolation via GitHub App scope and branch protection).
- Sunset Sessions on Neon stays as is (CTO decision); reset immediately before the final recording: dry run, then `pnpm demo:reset --env-file=.env.neon --confirm`.
- Whether to enable simulator failure scenarios on the deployed preview.
- When to remove the access gate.

See [reports/m5-report.md §11](reports/m5-report.md#11-what-you-need-to-do).
