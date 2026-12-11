CREATE TABLE "financial_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"account_type" varchar(16) NOT NULL,
	"opening_balance_paise" bigint DEFAULT 0 NOT NULL,
	"opening_balance_date" date NOT NULL,
	"masked_reference" varchar(80),
	"is_active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "financial_accounts_name_uq" ON "financial_accounts" ("name");--> statement-breakpoint
CREATE INDEX "financial_accounts_type_active_idx" ON "financial_accounts" ("account_type","is_active");--> statement-breakpoint
CREATE TABLE "account_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL REFERENCES "public"."financial_accounts"("id") ON DELETE restrict,
	"direction" varchar(12) NOT NULL,
	"amount_paise" bigint NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"transaction_date" date NOT NULL,
	"source_type" varchar(40) NOT NULL,
	"source_id" uuid,
	"transfer_group_id" uuid,
	"counterparty" varchar(160),
	"description" text NOT NULL,
	"idempotency_key" varchar(160),
	"created_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "account_transactions_idemp_uq" ON "account_transactions" ("idempotency_key");--> statement-breakpoint
CREATE INDEX "account_transactions_account_date_idx" ON "account_transactions" ("account_id","transaction_date");--> statement-breakpoint
CREATE INDEX "account_transactions_source_idx" ON "account_transactions" ("source_type","source_id");--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(48) NOT NULL,
	"name" varchar(100) NOT NULL,
	"is_system" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_code_uq" ON "expense_categories" ("code");--> statement-breakpoint
CREATE TABLE "recurring_expense_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"schedule_name" varchar(140) NOT NULL,
	"category_id" uuid NOT NULL REFERENCES "public"."expense_categories"("id") ON DELETE restrict,
	"expected_amount_paise" bigint NOT NULL,
	"frequency" varchar(24) NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"next_expected_date" date NOT NULL,
	"vendor_name" varchar(140),
	"default_account_id" uuid REFERENCES "public"."financial_accounts"("id") ON DELETE set null,
	"status" varchar(16) DEFAULT 'ACTIVE' NOT NULL,
	"notes" text,
	"created_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "recurring_expense_schedules_status_next_idx" ON "recurring_expense_schedules" ("status","next_expected_date");--> statement-breakpoint
CREATE TABLE "hostel_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expense_number" varchar(48) NOT NULL,
	"title" varchar(160) NOT NULL,
	"category_id" uuid NOT NULL REFERENCES "public"."expense_categories"("id") ON DELETE restrict,
	"amount_paise" bigint NOT NULL,
	"paid_paise" bigint DEFAULT 0 NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"expense_date" date NOT NULL,
	"due_date" date,
	"vendor_name" varchar(140),
	"payment_status" varchar(16) DEFAULT 'UNPAID' NOT NULL,
	"recurring_schedule_id" uuid REFERENCES "public"."recurring_expense_schedules"("id") ON DELETE set null,
	"schedule_period_key" varchar(48),
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"notes" text,
	"idempotency_key" varchar(160),
	"created_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_expenses_number_uq" ON "hostel_expenses" ("expense_number");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_expenses_idemp_uq" ON "hostel_expenses" ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_expenses_schedule_period_uq" ON "hostel_expenses" ("recurring_schedule_id","schedule_period_key");--> statement-breakpoint
CREATE INDEX "hostel_expenses_date_status_idx" ON "hostel_expenses" ("expense_date","payment_status");--> statement-breakpoint
CREATE TABLE "expense_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expense_id" uuid NOT NULL REFERENCES "public"."hostel_expenses"("id") ON DELETE restrict,
	"account_id" uuid NOT NULL REFERENCES "public"."financial_accounts"("id") ON DELETE restrict,
	"amount_paise" bigint NOT NULL,
	"payment_date" date NOT NULL,
	"payment_method" varchar(24) NOT NULL,
	"reference_number" varchar(120),
	"notes" text,
	"is_reversal" boolean DEFAULT false NOT NULL,
	"reversed_payment_id" uuid,
	"idempotency_key" varchar(160),
	"created_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "expense_payments_idemp_uq" ON "expense_payments" ("idempotency_key");--> statement-breakpoint
CREATE INDEX "expense_payments_expense_idx" ON "expense_payments" ("expense_id","payment_date");--> statement-breakpoint
CREATE TABLE "expense_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expense_id" uuid NOT NULL REFERENCES "public"."hostel_expenses"("id") ON DELETE cascade,
	"file_name" varchar(180) NOT NULL,
	"mime_type" varchar(80) NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"sha256_hex" varchar(64) NOT NULL,
	"storage_backend" varchar(24) DEFAULT 'R2' NOT NULL,
	"object_key" varchar(255) NOT NULL,
	"uploaded_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "expense_attachments_expense_idx" ON "expense_attachments" ("expense_id");