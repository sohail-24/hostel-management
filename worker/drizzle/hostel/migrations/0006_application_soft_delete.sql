ALTER TABLE "student_applications" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_applications" ADD COLUMN "deleted_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "student_applications" ADD COLUMN "deletion_reason" text;--> statement-breakpoint
CREATE INDEX "student_applications_deleted_at_idx" ON "student_applications" ("deleted_at");