import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { eventGuideEntries, eventProgrammeSlots, tickets } from "@/infrastructure/db/schema";
import type { Actor } from "@/modules/identity";
import { startPayment } from "@/modules/payments";
import { createReservation } from "@/modules/reservations";
import { getTicketCompanion } from "@/modules/ticketing";
import { expectDbRejection } from "./support/expect-db-error";
import {
  createActor,
  createExperienceItem,
  createOrganization,
  createSellableEvent,
  expectAppError,
  key,
  openTestDatabase,
  simulatorDeps,
} from "./support/fixtures";

const { db, pool } = openTestDatabase(5);
afterAll(() => pool.end());
const deps = simulatorDeps(db);

async function buy(actor: Actor, eventId: string, inventoryItemId: string) {
  const reservation = await createReservation(db, actor, { eventId, items: [{ inventoryItemId, quantity: 1 }] }, { idempotencyKey: key() });
  await startPayment(db, deps, actor, reservation.id, { scenario: "success" }, { idempotencyKey: key() });
  const [ticket] = await db.select().from(tickets).where(eq(tickets.reservationId, reservation.id));
  return ticket!;
}

/** Fixture event: 2030-07-01 12:00Z → 2030-07-03 12:00Z, experience 18:00–19:00Z on day one. */
async function festival() {
  const { organization, event, admission } = await createSellableEvent(db, 50);
  const { experience, item } = await createExperienceItem(db, event, 5);
  await db.insert(eventProgrammeSlots).values([
    { organizationId: organization.id, eventId: event.id, title: "Gates", stage: "Gate", kind: "gates", startsAt: new Date("2030-07-01T12:00:00Z"), endsAt: new Date("2030-07-01T13:00:00Z") },
    { organizationId: organization.id, eventId: event.id, title: "Opening act", stage: "Main", startsAt: new Date("2030-07-01T14:00:00Z"), endsAt: new Date("2030-07-01T15:00:00Z") },
    { organizationId: organization.id, eventId: event.id, title: "Headliner", stage: "Main", startsAt: new Date("2030-07-01T18:30:00Z"), endsAt: new Date("2030-07-01T20:00:00Z") },
  ]);
  await db.insert(eventGuideEntries).values({ organizationId: organization.id, eventId: event.id, topic: "entry", title: "Entry", body: "Show the code at the gate." });
  return { organization, event, admission, experience, item };
}

describe("living ticket", () => {
  it("before the event: countdown, the holder's plan, bookable experiences with live availability", async () => {
    const f = await festival();
    const holder = await createActor(db);
    const admission = await buy(holder, f.event.id, f.admission.id);
    await buy(holder, f.event.id, f.item.id);

    const view = await getTicketCompanion(db, holder, admission.id);
    expect(view.preview).toBe(false);
    expect(view.phase).toBe("upcoming"); // database clock, event in 2030
    expect(view.countdown.days).toBeGreaterThan(100);
    expect(view.booked.map((b) => b.title)).toEqual(["Experience"]);
    expect(view.guide).toEqual([{ topic: "entry", title: "Entry", body: "Show the code at the gate." }]);
    const exp = view.bookable.find((e) => e.id === f.experience.id)!;
    expect(exp).toMatchObject({ booked: true, available: 4, soldOut: false });
  });

  it("flags programme slots that overlap a booked experience", async () => {
    const f = await festival();
    const holder = await createActor(db);
    const admission = await buy(holder, f.event.id, f.admission.id);
    await buy(holder, f.event.id, f.item.id);

    const view = await getTicketCompanion(db, holder, admission.id);
    const headliner = view.timeline.find((i) => i.title === "Headliner")!;
    const opening = view.timeline.find((i) => i.title === "Opening act")!;
    expect(headliner.clashesWith).toEqual(["Experience"]);
    expect(opening.clashesWith).toEqual([]);
  });

  it("a preview instant inside the event window shows now/next; outside the window it is ignored", async () => {
    const f = await festival();
    const holder = await createActor(db);
    const admission = await buy(holder, f.event.id, f.admission.id);
    await buy(holder, f.event.id, f.item.id);

    const live = await getTicketCompanion(db, holder, admission.id, { previewAt: "2030-07-01T14:30:00Z" });
    expect(live.preview).toBe(true);
    expect(live.phase).toBe("live");
    expect(live.timeline.find((i) => i.title === "Gates")!.state).toBe("past");
    expect(live.timeline.find((i) => i.title === "Opening act")!.state).toBe("now");
    expect(live.timeline.find((i) => i.title === "Experience")!.state).toBe("next");
    expect(live.nextForYou?.title).toBe("Experience");

    const morning = await getTicketCompanion(db, holder, admission.id, { previewAt: "2030-07-01T06:00:00Z" });
    expect(morning.phase).toBe("event_day"); // 09:00 in Bucharest, doors at 15:00
    expect(morning.gatesOpenAt?.toISOString()).toBe("2030-07-01T12:00:00.000Z");

    const after = await getTicketCompanion(db, holder, admission.id, { previewAt: "2030-07-03T13:00:00Z" });
    expect(after.phase).toBe("ended");
    expect(after.bookable).toEqual([]);

    const ignored = await getTicketCompanion(db, holder, admission.id, { previewAt: "2031-01-01T00:00:00Z" });
    expect(ignored.preview).toBe(false);
    expect(ignored.phase).toBe("upcoming");
  });

  it("sold-out experiences are shown as waitlist candidates, and clashes with bookings are flagged", async () => {
    const f = await festival();
    const { experience: other, item: otherItem } = await createExperienceItem(db, f.event, 1);
    const holder = await createActor(db);
    const admission = await buy(holder, f.event.id, f.admission.id);
    await buy(holder, f.event.id, f.item.id);
    await buy(await createActor(db), f.event.id, otherItem.id); // sells out the second session

    const view = await getTicketCompanion(db, holder, admission.id);
    const card = view.bookable.find((e) => e.id === other.id)!;
    expect(card).toMatchObject({ booked: false, soldOut: true, available: 0 });
    expect(card.clashesWith).toEqual(["Experience"]); // same fixture slot as the booked one
  });

  it("only the holder can open the companion", async () => {
    const f = await festival();
    const holder = await createActor(db);
    const admission = await buy(holder, f.event.id, f.admission.id);
    await expectAppError(getTicketCompanion(db, await createActor(db), admission.id), "NOT_FOUND");
  });

  it("programme and guide rows are pinned to the event's tenant", async () => {
    const f = await festival();
    const other = await createOrganization(db);
    await expectDbRejection(
      db.insert(eventProgrammeSlots).values({ organizationId: other.id, eventId: f.event.id, title: "x", stage: "y", startsAt: new Date("2030-07-01T12:00:00Z"), endsAt: new Date("2030-07-01T13:00:00Z") }),
      "event_programme_slots_event_tenant_fk",
    );
    await expectDbRejection(
      db.insert(eventGuideEntries).values({ organizationId: other.id, eventId: f.event.id, topic: "safety", title: "x", body: "y" }),
      "event_guide_entries_event_tenant_fk",
    );
  });
});
