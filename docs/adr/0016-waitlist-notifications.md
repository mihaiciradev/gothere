# ADR-0016: In-app waitlist notifications (closing the intelligence loop)

Status: Accepted · 2026-11-28 (M5, final functional improvement)

## Context
The closed loop ran from attendee demand (waitlist, sold-out views) to an organizer action (an AI-proposed second
session, approved by a person), but stopped there: the people who asked were never told. There is no email provider,
and none may be added.

## Decision
- **In-app only.** Table `notifications` (migration 0014): recipient, tenant-pinned event and experience, kind
  `waitlist_session_available`, server-written title/body snapshot, an **app-relative** link (check constraint), read
  state. Unique per (person, kind, experience): a person is told once per new session, whatever retries happen.
- **Trigger:** the `experience.publish` action, when the experience came from a recommendation
  (`markRecommendationPublished` returns it). In the **same transaction** as the publication, the signed-in people on
  the waitlist for the recommendation's source session (`waitlistedUserIds`) are notified and an audit record
  `notifications.waitlist_new_session` is written. No network call, no job, no new infrastructure. Experiences made by
  hand notify nobody (the request was explicitly for AI-proposed availability).
- **Who:** only live, signed-in waitlist requests (they carry the account). Seeded and anonymous signals have no
  person and are never notified. Organizers see counts only (*Waitlist told in-app*, and how many of them bought).
- **Copy:** facts only (source session, new time in the event's time zone, place, price, places) and "places are not
  held for you". No AI.
- **Attendee UI:** header *Inbox* with an unread count, `/notifications`; opening one marks it read; *Mark all as read*.
  API: `GET /api/me/notifications`, `POST /api/me/notifications/read` (own rows only; other people's ids are ignored).
- **Demo reset** (operations.md § Demo reset) keeps notifications as history; a new run notifies the same waitlisted
  people again, for the new session.

## Consequences
+ The loop is closed: attendee demand → AI proposal → human approval → on sale → the attendee is told → attributed sales.
+ Atomic with publication: never a published session whose waitlist was not told, nor a notification for a session
  that did not publish.
− No push or email: people learn about it the next time they open the app.
− First come, first served: notified people get no reserved places (stated in the message).
