ALTER TABLE "hostels" ADD COLUMN "initial_admin_created" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hostels" ADD COLUMN "initial_admin_created_at" timestamp with time zone;