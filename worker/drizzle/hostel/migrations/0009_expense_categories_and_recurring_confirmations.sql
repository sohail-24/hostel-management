ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "interval_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "day_of_week" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "day_of_month" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "yearly_month" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "yearly_day" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "last_confirmed_date" date;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "recurring_expense_occurrences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"schedule_id" uuid NOT NULL REFERENCES "public"."recurring_expense_schedules"("id") ON DELETE cascade,
	"occurrence_date" date NOT NULL,
	"period_key" varchar(48) NOT NULL,
	"expected_amount_paise" bigint NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"postponed_to_date" date,
	"confirmed_expense_id" uuid REFERENCES "public"."hostel_expenses"("id") ON DELETE set null,
	"decision_reason" text,
	"decided_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "recurring_expense_occurrences_sched_date_uq" ON "recurring_expense_occurrences" ("schedule_id","occurrence_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recurring_expense_occurrences_status_date_idx" ON "recurring_expense_occurrences" ("status","occurrence_date");