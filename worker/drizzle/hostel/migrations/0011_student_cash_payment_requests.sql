CREATE TABLE IF NOT EXISTS "student_cash_payment_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fee_record_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"payment_date" date NOT NULL,
	"notes" text,
	"status" varchar(32) DEFAULT 'PENDING_VERIFICATION' NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"rejection_reason" text,
	"resulting_payment_id" uuid,
	"idempotency_key" varchar(160),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_cash_payment_requests_amount_pos_chk" CHECK ("student_cash_payment_requests"."amount_paise" > 0)
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "student_cash_payment_requests" ADD CONSTRAINT "student_cash_payment_requests_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "student_cash_payment_requests" ADD CONSTRAINT "student_cash_payment_requests_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "student_cash_payment_requests" ADD CONSTRAINT "student_cash_payment_requests_reviewed_by_user_id_hostel_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "student_cash_payment_requests" ADD CONSTRAINT "student_cash_payment_requests_resulting_payment_id_student_payments_id_fk" FOREIGN KEY ("resulting_payment_id") REFERENCES "public"."student_payments"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "student_cash_requests_idemp_uq" ON "student_cash_payment_requests" USING btree ("student_id","idempotency_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_cash_requests_student_status_idx" ON "student_cash_payment_requests" USING btree ("student_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_cash_requests_fee_record_idx" ON "student_cash_payment_requests" USING btree ("fee_record_id");
