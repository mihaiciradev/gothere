import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { events, experiences } from "./catalog";
import { users } from "./identity";

/**
 * In-app notifications (no email provider). M5: a waitlisted attendee is told when an AI-proposed experience for the
 * session they wanted goes on sale. Text is a snapshot written by the server; links are app-relative paths only.
 */
export const notificationKind = pgEnum("notification_kind", ["waitlist_session_available"]);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id").notNull(),
    eventId: uuid("event_id").notNull(),
    kind: notificationKind("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    linkPath: text("link_path").notNull(),
    experienceId: uuid("experience_id").notNull(),
    sourceInventoryItemId: uuid("source_inventory_item_id").notNull(),
    recommendationId: uuid("recommendation_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "notifications_event_tenant_fk",
      columns: [t.eventId, t.organizationId],
      foreignColumns: [events.id, events.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "notifications_experience_event_fk",
      columns: [t.experienceId, t.eventId],
      foreignColumns: [experiences.id, experiences.eventId],
    }).onDelete("cascade"),
    // One notification per person per new session, however often publication or a job is retried.
    unique("notifications_once_per_experience").on(t.userId, t.kind, t.experienceId),
    index("notifications_user_idx").on(t.userId, t.createdAt),
    check("notifications_link_relative", sql`${t.linkPath} ~ '^/[A-Za-z0-9/_#?=&.-]*$' AND ${t.linkPath} NOT LIKE '//%'`),
    check("notifications_text_length", sql`length(${t.title}) BETWEEN 1 AND 160 AND length(${t.body}) BETWEEN 1 AND 600`),
  ],
);
