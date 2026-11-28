import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { events } from "./catalog";

/** Living ticket (M5): the published programme and the practical guide an attendee's ticket companion shows. */

export const programmeSlotKind = pgEnum("programme_slot_kind", ["performance", "talk", "gates", "info"]);

export const eventProgrammeSlots = pgTable(
  "event_programme_slots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull(),
    eventId: uuid("event_id").notNull(),
    title: text("title").notNull(),
    stage: text("stage").notNull(),
    kind: programmeSlotKind("kind").notNull().default("performance"),
    description: text("description"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Same tenant as the event, like experiences and inventory.
    foreignKey({
      name: "event_programme_slots_event_tenant_fk",
      columns: [t.eventId, t.organizationId],
      foreignColumns: [events.id, events.organizationId],
    }).onDelete("cascade"),
    unique("event_programme_slots_unique").on(t.eventId, t.stage, t.startsAt),
    index("event_programme_slots_event_idx").on(t.eventId, t.startsAt),
    check("event_programme_slots_time_order", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

export const guideTopic = pgEnum("guide_topic", ["entry", "getting_there", "accessibility", "payments", "safety", "lost_and_found", "food"]);

export const eventGuideEntries = pgTable(
  "event_guide_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull(),
    eventId: uuid("event_id").notNull(),
    topic: guideTopic("topic").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "event_guide_entries_event_tenant_fk",
      columns: [t.eventId, t.organizationId],
      foreignColumns: [events.id, events.organizationId],
    }).onDelete("cascade"),
    unique("event_guide_entries_topic_unique").on(t.eventId, t.topic),
    check("event_guide_entries_body_length", sql`length(${t.body}) BETWEEN 1 AND 1200`),
  ],
);
