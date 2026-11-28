import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { DbExecutor } from "@/infrastructure/db/client";
import { eventGuideEntries, eventProgrammeSlots, experiences, inventoryItems, tickets } from "@/infrastructure/db/schema";
import { getPublishedEvent } from "@/modules/events";
import type { Actor } from "@/modules/identity";
import { isAppError } from "@/shared/errors";
import { annotateTimeline, countdown, phaseAt, type TimelineItem } from "./domain/companion";
import { getTicketForUser } from "./queries";

const DAY = 86_400_000;

/**
 * Resolves the instant the companion is computed for: the database clock, or a preview instant inside the event
 * window (±1 day) so a demonstration can show festival-day behaviour. Previews change presentation only.
 */
function previewInstant(raw: string | undefined, event: { startsAt: Date; endsAt: Date }): Date | null {
  if (!raw) return null;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return null;
  if (at.getTime() < event.startsAt.getTime() - DAY || at.getTime() > event.endsAt.getTime() + DAY) return null;
  return at;
}

/**
 * The living ticket: the holder's ticket plus their own plan for the event, the published programme, bookable
 * experiences with live availability and clashes, and practical help for the current phase. Owner only.
 */
export async function getTicketCompanion(db: DbExecutor, actor: Actor, ticketId: string, options: { previewAt?: string } = {}) {
  const ticket = await getTicketForUser(db, actor, ticketId);
  const eventId = ticket.event.id;

  const [clock, mine, slots, guide, published] = await Promise.all([
    db.execute<{ now: Date }>(sql`SELECT now() AS now`),
    db
      .select({
        ticketId: tickets.id,
        status: tickets.status,
        itemName: inventoryItems.name,
        experienceId: experiences.id,
        title: experiences.title,
        location: experiences.location,
        startsAt: experiences.startsAt,
        endsAt: experiences.endsAt,
        category: experiences.category,
      })
      .from(tickets)
      .innerJoin(inventoryItems, eq(inventoryItems.id, tickets.inventoryItemId))
      .innerJoin(experiences, eq(experiences.id, inventoryItems.experienceId))
      .where(and(eq(tickets.userId, actor.userId), eq(tickets.eventId, eventId), ne(tickets.status, "void")))
      .orderBy(asc(experiences.startsAt)),
    db.select().from(eventProgrammeSlots).where(eq(eventProgrammeSlots.eventId, eventId)).orderBy(asc(eventProgrammeSlots.startsAt)),
    db.select().from(eventGuideEntries).where(eq(eventGuideEntries.eventId, eventId)).orderBy(asc(eventGuideEntries.position)),
    getPublishedEvent(db, ticket.event.slug).catch((error: unknown) => {
      // A cancelled or unpublished event still shows the ticket, just without bookable experiences.
      if (isAppError(error) && error.code === "NOT_FOUND") return null;
      throw error;
    }),
  ]);

  const dbNow = new Date(clock.rows[0]!.now);
  const preview = previewInstant(options.previewAt, ticket.event);
  const now = preview ?? dbNow;
  const phase = phaseAt(now, ticket.event);

  // One entry per booked session, however many tickets the holder has for it.
  const booked = new Map<string, TimelineItem & { tickets: number }>();
  for (const row of mine) {
    const existing = booked.get(row.experienceId);
    if (existing) existing.tickets += 1;
    else
      booked.set(row.experienceId, {
        id: row.experienceId,
        title: row.title,
        place: row.location ?? ticket.event.venueName,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        source: "booked",
        kind: row.category,
        tickets: 1,
      });
  }

  const timeline = annotateTimeline(
    [
      ...booked.values(),
      ...slots.map((s) => ({ id: s.id, title: s.title, place: s.stage, startsAt: s.startsAt, endsAt: s.endsAt, source: "programme" as const, kind: s.kind })),
    ],
    now,
  );
  const bookedTimeline = [...booked.values()];
  const nextForYou = timeline.find((i) => i.source === "booked" && (i.state === "next" || i.state === "later" || i.state === "now")) ?? null;
  const gates = slots.find((s) => s.kind === "gates" && s.endsAt > now) ?? null;

  const bookable = (published?.experiences ?? [])
    .filter((exp) => exp.endsAt > now)
    .map((exp) => {
      const item = exp.items[0];
      return {
        id: exp.id,
        slug: exp.slug,
        title: exp.title,
        location: exp.location,
        startsAt: exp.startsAt,
        endsAt: exp.endsAt,
        priceMinor: item?.priceMinor ?? null,
        currency: item?.currency ?? null,
        available: exp.items.reduce((sum, i) => sum + (i.onSale ? i.available : 0), 0),
        soldOut: exp.items.length > 0 && exp.items.every((i) => i.soldOut || !i.onSale),
        booked: booked.has(exp.id),
        clashesWith: bookedTimeline.filter((b) => b.id !== exp.id && b.startsAt < exp.endsAt && exp.startsAt < b.endsAt).map((b) => b.title),
      };
    });

  return {
    ticket,
    now,
    preview: preview !== null,
    phase,
    countdown: countdown(now, ticket.event.startsAt),
    timeline,
    booked: bookedTimeline,
    nextForYou,
    gatesOpenAt: gates?.startsAt ?? null,
    bookable,
    guide: guide.map((g) => ({ topic: g.topic, title: g.title, body: g.body })),
  };
}

export type TicketCompanion = Awaited<ReturnType<typeof getTicketCompanion>>;
