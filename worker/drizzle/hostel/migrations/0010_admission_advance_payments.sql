ALTER TABLE "student_applications" ADD COLUMN IF NOT EXISTS "requested_advance_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_advance_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL REFERENCES "public"."student_applications"("id") ON DELETE cascade,
	"student_id" uuid REFERENCES "public"."student_profiles"("id") ON DELETE set null,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"payment_date" date NOT NULL,
	"payment_method" varchar(24) NOT NULL,
	"reference_number" varchar(120),
	"remarks" text,
	"idempotency_key" varchar(160),
	"recorded_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_advance_payments_amount_pos_chk" CHECK ("amount_paise" > 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "application_advance_payments_idemp_uq" ON "application_advance_payments" ("application_id","idempotency_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_advance_payments_app_date_idx" ON "application_advance_payments" ("application_id","payment_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_advance_payments_student_idx" ON "application_advance_payments" ("student_id");
