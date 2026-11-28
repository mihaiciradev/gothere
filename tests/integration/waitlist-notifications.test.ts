import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { decideActionRequest, invokeAction } from "@/actions";
import { actionRequests, auditRecords, inventoryItems, notifications } from "@/infrastructure/db/schema";
import { analyzeDemand, joinWaitlist, recommendationOutcomes, resetRecommendationScenario } from "@/modules/analytics";
import { createExperience } from "@/modules/events";
import type { Actor } from "@/modules/identity";
import { listNotifications, markNotificationsRead, notifyWaitlistOfNewSession, unreadNotificationCount } from "@/modules/notifications";
import { startPayment } from "@/modules/payments";
import { createReservation } from "@/modules/reservations";
import { expectDbRejection } from "./support/expect-db-error";
import { createActor, key, openTestDatabase, simulatorDeps } from "./support/fixtures";
import { SUBJECT_SECRET, ctx, soldOutTenant } from "./support/intelligence";

const { db, pool } = openTestDatabase();
afterAll(() => pool.end());

/** Organizer loop as in the demo: analyse → AI draft → approval request → owner approves. */
async function publishRecommendedSession(t: Awaited<ReturnType<typeof soldOutTenant>>) {
  const [rec] = (await analyzeDemand(db, t.analyst, t.organization.id)).recommendations;
  const draft = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.create_draft", { recommendationId: rec!.id });
  const experienceId = (draft as { output: { experienceId: string } }).output.experienceId;
  const publish = await invokeAction(ctx(db, t.manager, t.organization.id, "ai_agent"), "experience.publish", { experienceId });
  if (publish.status !== "pending_approval") throw new Error("expected approval");
  const decided = await decideActionRequest(db, t.owner, publish.request.id, { decision: "approve", paramsHash: publish.request.paramsHash }, { organizationId: t.organization.id });
  return { recommendationId: rec!.id, experienceId, requestId: publish.request.id, decided };
}

const join = (actor: Actor, itemId: string) => joinWaitlist(db, actor, itemId, { subjectSecret: SUBJECT_SECRET });

describe("waitlist notifications (closing the loop back to the attendee)", () => {
  it("tells each waitlisted attendee once, in the publication transaction, with the facts of the new session", async () => {
    const t = await soldOutTenant(db, 30);
    const [ana, ben, bystander] = [await createActor(db), await createActor(db), await createActor(db)];
    await join(ana, t.item.id);
    await join(ben, t.item.id);
    await join(ben, t.item.id); // joining twice is still one person

    const { experienceId, requestId, decided } = await publishRecommendedSession(t);
    expect(decided).toMatchObject({ status: "executed", output: { waitlistNotified: 2 } });
    expect((await db.select().from(actionRequests).where(eq(actionRequests.id, requestId)))[0]!.result).toMatchObject({ waitlistNotified: 2 });

    const [mine] = await listNotifications(db, ana);
    expect(mine).toMatchObject({ kind: "waitlist_session_available", readAt: null });
    expect(mine!.title).toMatch(/^New session on sale: /);
    expect(mine!.body).toMatch(/You joined the waitlist for .+ places\. Places are not held for you/);
    expect(mine!.linkPath).toMatch(/^\/events\/event-[a-z0-9]+#experience-[a-z0-9-]+$/);
    expect(await listNotifications(db, ben)).toHaveLength(1);
    expect(await listNotifications(db, bystander)).toHaveLength(0);
    expect(await db.select().from(notifications).where(eq(notifications.experienceId, experienceId))).toHaveLength(2);
    const audit = await db.select().from(auditRecords).where(eq(auditRecords.targetId, experienceId));
    expect(audit.some((a) => a.action === "notifications.waitlist_new_session" && (a.metadata as { recipients: number }).recipients === 2)).toBe(true);
  });

  it("never notifies twice for the same session, even if notification runs again", async () => {
    const t = await soldOutTenant(db, 30);
    const ana = await createActor(db);
    await join(ana, t.item.id);
    const { experienceId, recommendationId } = await publishRecommendedSession(t);
    const again = await notifyWaitlistOfNewSession(db, { experienceId, sourceInventoryItemId: t.item.id, recommendationId, userIds: [ana.userId] });
    expect(again).toEqual({ notified: 0 });
    expect(await listNotifications(db, ana)).toHaveLength(1);
  });

  it("each attendee sees and changes only their own notifications", async () => {
    const t = await soldOutTenant(db, 30);
    const [ana, ben] = [await createActor(db), await createActor(db)];
    await join(ana, t.item.id);
    await join(ben, t.item.id);
    await publishRecommendedSession(t);
    const [bens] = await listNotifications(db, ben);

    expect(await markNotificationsRead(db, ana, { ids: [bens!.id] })).toEqual({ updated: 0 });
    expect(await unreadNotificationCount(db, ben)).toBe(1);
    expect(await markNotificationsRead(db, ben, { ids: [bens!.id] })).toEqual({ updated: 1 });
    expect(await unreadNotificationCount(db, ben)).toBe(0);
    expect(await unreadNotificationCount(db, ana)).toBe(1);
    expect(await markNotificationsRead(db, ana, { all: true })).toEqual({ updated: 1 });
  });

  it("the organizer's outcome counts the people told and how many of them bought", async () => {
    const t = await soldOutTenant(db, 30);
    const [ana, ben] = [await createActor(db), await createActor(db)];
    await join(ana, t.item.id);
    await join(ben, t.item.id);
    const { experienceId } = await publishRecommendedSession(t);

    const [newItem] = await db.select().from(inventoryItems).where(eq(inventoryItems.experienceId, experienceId));
    const reservation = await createReservation(db, ana, { eventId: t.event.id, items: [{ inventoryItemId: newItem!.id, quantity: 1 }] }, { idempotencyKey: key() });
    await startPayment(db, simulatorDeps(db), ana, reservation.id, { scenario: "success" }, { idempotencyKey: key() });

    const outcome = (await recommendationOutcomes(db, [experienceId])).get(experienceId)!;
    expect(outcome).toMatchObject({ notified: 2, notifiedBuyers: 1, orders: 1, tickets: 1 });
  });

  it("experiences created by hand notify nobody; only AI-proposed sessions close the loop", async () => {
    const t = await soldOutTenant(db, 30);
    const ana = await createActor(db);
    await join(ana, t.item.id);
    const manual = await createExperience(db, t.owner, t.event.id, {
      slug: "hand-made",
      title: "Hand made",
      description: "Created by the organizer",
      category: "music",
      startsAt: "2030-07-02T18:00:00Z",
      endsAt: "2030-07-02T19:00:00Z",
      capacity: 10,
      priceMinor: 1000,
    });
    const publish = await invokeAction(ctx(db, t.owner, t.organization.id), "experience.publish", { experienceId: manual.experience.id });
    expect(publish).toMatchObject({ status: "executed", output: { waitlistNotified: 0 } });
    expect(await listNotifications(db, ana)).toHaveLength(0);
  });

  it("stays repeatable with the demo reset: a new run notifies again for the new session; history is kept", async () => {
    const t = await soldOutTenant(db, 30);
    const ana = await createActor(db);
    await join(ana, t.item.id);
    const first = await publishRecommendedSession(t);
    await resetRecommendationScenario(db, t.item.id);
    const second = await publishRecommendedSession(t);
    expect(second.experienceId).not.toBe(first.experienceId);
    const inbox = await listNotifications(db, ana);
    expect(inbox).toHaveLength(2);
  });

  it("links can only be app-relative paths", async () => {
    const t = await soldOutTenant(db, 30);
    const ana = await createActor(db);
    await join(ana, t.item.id);
    const { experienceId } = await publishRecommendedSession(t);
    const [row] = await db.select().from(notifications).where(eq(notifications.experienceId, experienceId));
    for (const linkPath of ["https://evil.example/x", "//evil.example", "javascript:alert(1)"]) {
      await expectDbRejection(db.insert(notifications).values({ ...row!, id: undefined, userId: (await createActor(db)).userId, linkPath }), "notifications_link_relative");
    }
  });
});
