# Manual testing instructions (M5)

Exact checks for the CTO before sign-off, against the deployed preview **https://gothere.mihaic.me**. Each step has an
expected result; tick it or note what you saw. Credentials and where they live: [demo.md §1](demo.md#1-credentials-and-where-they-live)
(passwords are in the git-ignored `E:\gothere\.env.neon`; the gate password is the one you set on Vercel).

Use **three private browser windows** so sessions never mix: A (attendee), O (organizer), C (Control Center).
About 40 minutes. Nothing here moves money; every payment is simulated.

> The Sunset Sessions scenario on Neon is intentionally left **completed** (published second session). Section 4
> checks it as it is. Reset it only immediately before recording (§9).

## 1. Gate, privacy, headers (window A, signed out)

| # | Step | Expected |
| --- | --- | --- |
| 1.1 | Open https://gothere.mihaic.me/discover | Redirected to `/access?next=/discover` ("Private preview") |
| 1.2 | Enter a wrong password → *Enter* | "That password is not right." and still on the gate |
| 1.3 | Enter the gate password → *Enter* | Lands on `/discover` (the page you asked for) |
| 1.4 | Open https://gothere.mihaic.me/privacy in a different (non-private) browser | Loads without the gate |
| 1.5 | Optional, terminal: `curl -sI https://gothere.mihaic.me/privacy` | `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` |

## 2. Attendee (window A)

| # | Step | Expected |
| --- | --- | --- |
| 2.1 | *Sign in* as `maya@attendee.gothere.test` (`SEED_DEMO_PASSWORD`) | Signed in; header shows her initial |
| 2.2 | Home → concierge: type *sunset by the sea under €40* → *Ask* | Picks are real events with prices from the database (or a plain search if AI is off/over budget). No invented events |
| 2.3 | *Discover* → filter *Festivals*; search *silent disco* | Filters narrow the list; the search shows no results (it is recorded as anonymous demand) |
| 2.4 | Open *Halcyon Shore 2027* → *Programme · bookable experiences* | *Sunset Sessions on the Pier* shows **Sold out** (tickets panel: *Notify me*); *Sunset Sessions on the Pier · Second session* is on sale (from your earlier run) |
| 2.5 | Tickets → *3-Day General Admission*, quantity 1 → *Reserve* | Checkout with a 10-minute timer and the exact total, no booking fee |
| 2.6 | *Pay* | "Confirmed"; ticket code shown |
| 2.7 | Back on the event: book *Backstage: From Sketch to Main Stage* (Producer Talk) and pay | Confirmed |
| 2.8 | *My tickets* | Both tickets listed under Halcyon Shore |
| 2.9 | Reload *My tickets* in another tab and change one hex character (0–9, a–f) of a ticket id in the URL | "Not on the lineup" (not found); no data |

## 3. Living Ticket (window A)

| # | Step | Expected |
| --- | --- | --- |
| 3.1 | *My tickets* → *3-Day General Admission* | Ticket card with QR; beside/below it **Living ticket · before the event**, "*N* days to go", opening time and venue, two tips |
| 3.2 | *Your plan* | *Backstage: From Sketch to Main Stage*, Sat 10 Jul 15:00–16:15, Studio Tent |
| 3.3 | *Programme* | Three days in Bucharest time; *Lumi Okon* (Reed Stage, 14:30–16:00) says **overlaps your Backstage: From Sketch to Main Stage**; your booking is highlighted in lime |
| 3.4 | *Experiences at this event* | Live counts ("*n* left"), *Booked* on the talk, *Sold out* + *Join the waitlist →* on Sunset Sessions |
| 3.5 | *On the day* | Entry open by default; the other six topics expand |
| 3.6 | Bottom: *Demo · preview this ticket on* → the third link (45 minutes before your first booking; *Sat 10 Jul, 14:15* if the talk is your only booking) | **Living ticket · live**, "Next for you: Backstage… at Studio Tent, 15:00", a *Next* badge in the programme, earlier days collapsed, and a violet **Preview · shown as of …** notice |
| 3.7 | *After the event* | "See you next time"; no bookable experiences |
| 3.8 | *Today (live clock)* | Back to "before the event" (previews changed nothing) |
| 3.9 | Phone (or browser mobile emulation) | Ticket first, companion below; nothing overflows horizontally |

## 4. Organizer — closed loop and permissions (window O)

| # | Step | Expected |
| --- | --- | --- |
| 4.1 | Sign in as `irina@tidal.gothere.test` → *Organizer* (`/organizer`) | Overview: live vs seeded revenue, tickets, opportunities, approvals, sell-through per event |
| 4.2 | *Intelligence* | The Sunset Sessions recommendation shows status **published** with **Actual sales since publishing** €0 and 0 / 150 tickets (nobody has bought the second session yet; the one earlier live order on Neon was Chef's Table and Sunrise Yoga), and *Waitlist told in-app* 0 |
| 4.3 | Open its evidence | Numbers match: sold-out session, distinct interested people, waitlist and sold-out views, live/seeded signals |
| 4.4 | *Approvals* | History shows your approved publication with its parameters and hash; nothing pending |
| 4.5 | Sign out; sign in as `radu@tidal.gothere.test` (analyst) | Sees overview and intelligence; **no** *Let the agent prepare it*, no approve buttons |
| 4.6 | Sign out; sign in as `sam@northlight.gothere.test` | Only Northlight Live events; no Tidal Assembly data anywhere; pasting a Tidal event URL under `/organizer/events/...` shows not found / no access |

## 4b. Waitlist notifications — closing the loop (windows A and O, local or after the reset in §9)

On Neon the Sunset Sessions run is already complete, so a new notification there needs the pre-recording reset (§9).
To test now, use the local database (`pnpm dev`), where the scenario is open:

| # | Step | Expected |
| --- | --- | --- |
| 4b.1 | A (Maya): Halcyon Shore → *Sunset Sessions · Saturday* → *Notify me* | "You're on the list · we'll tell you in your Inbox"; header *Inbox* without a number |
| 4b.2 | O (Irina): *Intelligence* → *Run demand analysis* → *Let the agent prepare it* → *Approvals* → *Approve and publish* | Banner ends "1 waitlisted attendee was told in their inbox." |
| 4b.3 | A: reload any page | Header **Inbox 1** |
| 4b.4 | A: *Inbox* | "New session on sale: Sunset Sessions on the Pier · Second session", the source session, time in event time, place, price, places, "Places are not held for you"; "1 unread" |
| 4b.5 | *See the new session* | Event page at the new session; back in *Inbox*: "All caught up." |
| 4b.6 | Sign in as Luca (never joined) → *Inbox* | "Nothing yet." |
| 4b.7 | O: *Intelligence* after Maya buys one | *Waitlist told in-app* 1, "1 of them bought" |
| 4b.8 | Approve the same request again / re-run | Impossible (executed once); Maya never gets a second notice for the same session |

## 5. Control Center — administrator (window C)

| # | Step | Expected |
| --- | --- | --- |
| 5.1 | Sign in as `admin@control.gothere.test` (`PLATFORM_ADMIN_PASSWORD`) → https://gothere.mihaic.me/control | *System health*, environment **preview**, tiles (DB round trip, incidents, jobs, holds, payments, live orders, AI spend vs budget, simulated incidents), audit trail |
| 5.2 | *Simulate: Checkout requests failing* | Lands on the incident: **Simulated · demo**, P1, commercial and technical impact, evidence |
| 5.3 | *Run engineering agent* | Diagnosis (AI with "citations checked", or "Runbook (no AI)"); a package "Generated package · not executed"; panel title says **external agent: not connected** |
| 5.4 | *Download report (.md)* | A Markdown file with the sanitized report (no emails, no secrets) |
| 5.5 | *Request external investigation* → under *Approvals for this incident* → *Approve* | Request **failed**: "Not executed: No external coding agent is connected…". The package stays "not executed". **No Cursor credits used.** |
| 5.6 | *Status* → acknowledge, then resolve with a note | Timeline and audit trail show each change |
| 5.7 | *Transactions*, *AI usage* | Payment attempts with dispositions; AI calls/tokens/cost this month (Neon's ledger, separate from local) |
| 5.8 | Back on *Health* | The simulated incident is counted under *Simulated incidents*, not under live incidents |

## 6. Control Center — reviewer (new private window)

| # | Step | Expected |
| --- | --- | --- |
| 6.1 | Sign in as `reviewer@control.gothere.test` (`PLATFORM_REVIEWER_PASSWORD`) → `/control` | Same pages, with **Read-only reviewer access** at the top; no *Simulate* buttons |
| 6.2 | Open the incident from §5 | No *Run engineering agent*, *Generate package*, *Request external investigation*, *Approve/Reject* or status controls; *Download report* still works |
| 6.3 | Browser console on that page: `fetch("/api/control/simulations",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({scenario:"checkout-errors"})}).then(r=>r.status)` | `403` |
| 6.4 | Sign in as Maya and open `/control` | Not found page; no Control Center data |

## 7. Accessibility and mobile spot checks

| # | Step | Expected |
| --- | --- | --- |
| 7.1 | On the Living Ticket and checkout, use only the keyboard (Tab/Shift-Tab/Enter/Space) | Every control reachable with a visible focus ring; accordions open with Enter/Space |
| 7.2 | Phone: home, event, checkout, organizer approvals, Control Center incident | Readable without horizontal page scroll; wide tables scroll inside their own region |

## 8. Local-only checks (optional, `E:\gothere`)

| # | Step | Expected |
| --- | --- | --- |
| 8.1 | `pnpm db:up; pnpm db:migrate; pnpm db:seed; pnpm dev` → http://localhost:3005, checkout → *Payments · simulated provider* → *Decline*, then *Pay* again | First "Payment didn't go through", hold kept; retry confirms |
| 8.2 | *Timeout* scenario, then `curl -X POST -H "Authorization: Bearer <CRON_SECRET from .env.local>" localhost:3005/api/operations/run` | Status "unknown", then the order is confirmed after the maintenance pass |
| 8.3 | `pnpm build; pnpm load:test` | Ends with `oversold_items: 0`, `sold_counter_mismatches: 0`, `double_accepted: 0`; writes `docs/reports/m5/load-results.json` |
| 8.4 | `pnpm check; pnpm test:integration` | All green (unit and integration; counts in the M5 report) |

## 9. Before recording the final video (Sunset Sessions reset)

| # | Step | Expected |
| --- | --- | --- |
| 9.1 | `pnpm demo:reset --env-file=.env.neon` (dry run) | Prints `DRY RUN (nothing changed)` with `currentRecommendations: ["published"]` and the *Second session* experience |
| 9.2 | `pnpm demo:reset --env-file=.env.neon --confirm` | Prints `before`, `result` (`archivedRecommendations: 1`, `archivedExperiences: 1`) and `after.currentRecommendations: []` |
| 9.3 | Window O as Irina → *Intelligence* | No recommendation; *Run demand analysis* → the open Sunset Sessions opportunity reappears with the same evidence |
| 9.4 | Event page | The old *Second session* is gone from sale; tickets anyone bought for it stay valid |
| 9.5 | Window A as Maya: event → *Sunset Sessions · Saturday* → *Notify me* (skip if she already is on the list: it persists across resets) | "You're on the list · we'll tell you in your Inbox" |
| 9.6 | Record the loop: *Let the agent prepare it* → *Approvals* → *Approve and publish* | Banner: "… 1 waitlisted attendee was told in their inbox." (or more, if others joined) |
| 9.7 | Window A: reload | Header **Inbox 1** → notification → *See the new session* → buy one |
| 9.8 | Window O: *Intelligence* | *Actual sales since publishing*, and *Waitlist told in-app* = 1 with "1 of them bought" |

Report anything unexpected with the step number; nothing in these steps changes production configuration.
