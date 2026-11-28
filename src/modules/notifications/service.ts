import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { DbExecutor } from "@/infrastructure/db/client";
import { events, experiences, inventoryItems, notifications } from "@/infrastructure/db/schema";
import { recordAudit } from "@/modules/audit";
import type { Actor } from "@/modules/identity";
import { AppError } from "@/shared/errors";
import { newSessionNotification } from "./domain/copy";

/**
 * Tells waitlisted people that a new session of what they wanted is on sale. Called inside the publication
 * transaction, so notifications exist exactly when the session is published; unique per person and session, so a
 * retried or repeated publication never notifies twice. No network calls, no personal data beyond the recipient.
 */
export async function notifyWaitlistOfNewSession(
  db: DbExecutor,
  input: { experienceId: string; sourceInventoryItemId: string; recommendationId: string | null; userIds: string[] },
): Promise<{ notified: number }> {
  if (input.userIds.length === 0) return { notified: 0 };
  const [facts] = await db
    .select({
      organizationId: experiences.organizationId,
      eventId: events.id,
      eventSlug: events.slug,
      eventTitle: events.title,
      timeZone: events.timeZone,
      experienceTitle: experiences.title,
      experienceSlug: experiences.slug,
      location: experiences.location,
      startsAt: experiences.startsAt,
      priceMinor: inventoryItems.priceMinor,
      currency: inventoryItems.currency,
      capacity: inventoryItems.capacity,
      sourceItemName: sql<string>`(SELECT name FROM inventory_items WHERE id = ${input.sourceInventoryItemId})`,
    })
    .from(experiences)
    .innerJoin(events, eq(events.id, experiences.eventId))
    .innerJoin(inventoryItems, eq(inventoryItems.experienceId, experiences.id))
    .where(eq(experiences.id, input.experienceId))
    .limit(1);
  if (!facts) throw new AppError("NOT_FOUND", "Experience not found.");

  const { title, body } = newSessionNotification({ ...facts, sourceItemName: facts.sourceItemName ?? "the sold-out session" });
  const linkPath = `/events/${facts.eventSlug}#experience-${facts.experienceSlug}`;
  const inserted = await db
    .insert(notifications)
    .values(
      input.userIds.map((userId) => ({
        userId,
        organizationId: facts.organizationId,
        eventId: facts.eventId,
        kind: "waitlist_session_available" as const,
        title,
        body,
        linkPath,
        experienceId: input.experienceId,
        sourceInventoryItemId: input.sourceInventoryItemId,
        recommendationId: input.recommendationId,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  await recordAudit(db, {
    actorType: "system",
    organizationId: facts.organizationId,
    action: "notifications.waitlist_new_session",
    targetType: "experience",
    targetId: input.experienceId,
    outcome: "succeeded",
    metadata: { recipients: inserted.length, recommendationId: input.recommendationId },
  });
  return { notified: inserted.length };
}

/** The signed-in person's own notifications, newest first. */
export function listNotifications(db: DbExecutor, actor: Actor, limit = 50) {
  return db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      title: notifications.title,
      body: notifications.body,
      linkPath: notifications.linkPath,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, actor.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}

export async function unreadNotificationCount(db: DbExecutor, actor: Actor): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt)));
  return row?.count ?? 0;
}

export const markReadSchema = z.union([z.object({ ids: z.array(z.uuid()).min(1).max(50) }).strict(), z.object({ all: z.literal(true) }).strict()]);

/** Marks the caller's own notifications as read; other people's ids are silently ignored (never revealed). */
export async function markNotificationsRead(db: DbExecutor, actor: Actor, input: unknown): Promise<{ updated: number }> {
  const parsed = markReadSchema.parse(input);
  const rows = await db
    .update(notifications)
    .set({ readAt: sql`now()` })
    .where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt), "ids" in parsed ? inArray(notifications.id, parsed.ids) : undefined))
    .returning({ id: notifications.id });
  return { updated: rows.length };
}
