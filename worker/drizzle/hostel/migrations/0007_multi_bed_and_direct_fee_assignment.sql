DROP INDEX IF EXISTS "beds_assigned_student_uq";--> statement-breakpoint
CREATE INDEX "beds_assigned_student_idx" ON "beds" ("assigned_student_id");--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ALTER COLUMN "fee_plan_id" DROP NOT NULL;