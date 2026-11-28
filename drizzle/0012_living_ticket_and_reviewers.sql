CREATE TYPE "public"."guide_topic" AS ENUM('entry', 'getting_there', 'accessibility', 'payments', 'safety', 'lost_and_found', 'food');--> statement-breakpoint
CREATE TYPE "public"."programme_slot_kind" AS ENUM('performance', 'talk', 'gates', 'info');--> statement-breakpoint
ALTER TYPE "public"."platform_role" ADD VALUE 'platform_viewer';--> statement-breakpoint
CREATE TABLE "event_guide_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"topic" "guide_topic" NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_guide_entries_topic_unique" UNIQUE("event_id","topic"),
	CONSTRAINT "event_guide_entries_body_length" CHECK (length("event_guide_entries"."body") BETWEEN 1 AND 1200)
);
--> statement-breakpoint
CREATE TABLE "event_programme_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"title" text NOT NULL,
	"stage" text NOT NULL,
	"kind" "programme_slot_kind" DEFAULT 'performance' NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_programme_slots_unique" UNIQUE("event_id","stage","starts_at"),
	CONSTRAINT "event_programme_slots_time_order" CHECK ("event_programme_slots"."ends_at" > "event_programme_slots"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "investigation_packages" ADD COLUMN "external_url" text;--> statement-breakpoint
ALTER TABLE "investigation_packages" ADD COLUMN "external_status" text;--> statement-breakpoint
ALTER TABLE "investigation_packages" ADD COLUMN "external_pr_url" text;--> statement-breakpoint
ALTER TABLE "investigation_packages" ADD COLUMN "external_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_guide_entries" ADD CONSTRAINT "event_guide_entries_event_tenant_fk" FOREIGN KEY ("event_id","organization_id") REFERENCES "public"."events"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_programme_slots" ADD CONSTRAINT "event_programme_slots_event_tenant_fk" FOREIGN KEY ("event_id","organization_id") REFERENCES "public"."events"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_programme_slots_event_idx" ON "event_programme_slots" USING btree ("event_id","starts_at");