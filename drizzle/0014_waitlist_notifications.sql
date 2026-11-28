CREATE TYPE "public"."notification_kind" AS ENUM('waitlist_session_available');--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" "notification_kind" NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"link_path" text NOT NULL,
	"experience_id" uuid NOT NULL,
	"source_inventory_item_id" uuid NOT NULL,
	"recommendation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notifications_once_per_experience" UNIQUE("user_id","kind","experience_id"),
	CONSTRAINT "notifications_link_relative" CHECK ("notifications"."link_path" ~ '^/[A-Za-z0-9/_#?=&.-]*$' AND "notifications"."link_path" NOT LIKE '//%'),
	CONSTRAINT "notifications_text_length" CHECK (length("notifications"."title") BETWEEN 1 AND 160 AND length("notifications"."body") BETWEEN 1 AND 600)
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_tenant_fk" FOREIGN KEY ("event_id","organization_id") REFERENCES "public"."events"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_experience_event_fk" FOREIGN KEY ("experience_id","event_id") REFERENCES "public"."experiences"("id","event_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","created_at");