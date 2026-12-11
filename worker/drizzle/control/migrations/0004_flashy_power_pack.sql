CREATE TYPE "public"."hostel_onboarding_status" AS ENUM('DRAFT', 'DATABASE_PENDING', 'DATABASE_CONNECTED', 'DOMAIN_PENDING', 'READY', 'ACTIVE', 'SUSPENDED');--> statement-breakpoint
ALTER TABLE "hostels" ALTER COLUMN "neon_project_ref" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hostels" ADD COLUMN "contact_email" varchar(320);--> statement-breakpoint
ALTER TABLE "hostels" ADD COLUMN "contact_phone" varchar(40);--> statement-breakpoint
ALTER TABLE "hostels" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "hostels" ADD COLUMN "onboarding_status" "hostel_onboarding_status" DEFAULT 'DRAFT' NOT NULL;--> statement-breakpoint
CREATE INDEX "hostels_onboarding_status_idx" ON "hostels" USING btree ("onboarding_status");