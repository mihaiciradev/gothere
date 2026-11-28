# ADR-0015: Living ticket (event companion)

Status: Accepted · 2026-11-28 (M5)

## Context
Pillar 03: a ticket becomes an event companion — schedule, bookable experiences, contextual help. Until M5 the
ticket page showed a "coming soon" placeholder.

## Decision
- **Data:** `event_programme_slots` (title, stage, kind performance|talk|gates|info, start/end) and
  `event_guide_entries` (topic, title, body), both pinned to the event's tenant with the same composite foreign key
  as experiences and inventory (migration 0012). Seeded for Halcyon Shore and Echo Valley; organizer editing is
  out of scope for the MVP.
- **Service:** `getTicketCompanion` (ticketing module, owner only) combines the ticket, the holder's own experience
  tickets for the event, the programme, published experiences with live availability (events module) and the guide.
- **Rules (pure, `ticketing/domain/companion.ts`):** phase from the database clock (`upcoming`, `event_day` = the
  opening's calendar day in the event's time zone, `live`, `ended`); past/now/next per item; clashes between booked
  experiences and programme slots or other experiences; contextual tips built only from stored data (no AI, no cost).
- **Preview:** `?at=<instant>` within the event window ±1 day recomputes the presentation for demonstrations, is
  labelled on the page, writes nothing and changes no decision (reservations and payments always use the database
  clock). Preview links are shown outside `APP_ENV=production`.

## Consequences
+ The companion works offline-first in spirit (server-rendered, QR as an image) and costs nothing to run.
− No push notifications, no programme changes feed, no organizer editor; entry scanning remains out of scope.
