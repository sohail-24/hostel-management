CREATE TYPE "public"."adjustment_mode" AS ENUM('AUTOMATIC', 'MANUAL');--> statement-breakpoint
CREATE TYPE "public"."adjustment_type" AS ENUM('ADDITIONAL_CHARGE', 'DISCOUNT', 'CREDIT_ADJUSTMENT', 'BILLING_CORRECTION', 'TRANSFER_CHECKOUT_ADJUSTMENT');--> statement-breakpoint
CREATE TYPE "public"."allocation_event_type" AS ENUM('ADMISSION', 'ROOM_CHANGE', 'BED_CHANGE', 'BUILDING_TRANSFER', 'CHECKOUT');--> statement-breakpoint
CREATE TYPE "public"."billing_cycle" AS ENUM('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL');--> statement-breakpoint
CREATE TYPE "public"."invoice_line_kind" AS ENUM('BASE_FEE', 'PRO_RATA_CHARGE', 'PRO_RATA_CREDIT', 'MANUAL_CHARGE', 'DISCOUNT', 'LATE_FEE', 'CREDIT_ADJUSTMENT', 'CORRECTION');--> statement-breakpoint
CREATE TYPE "public"."ledger_direction" AS ENUM('DEBIT', 'CREDIT');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('EMAIL', 'IN_APP', 'SMS', 'WHATSAPP');--> statement-breakpoint
CREATE TYPE "public"."notification_delivery_status" AS ENUM('PENDING', 'SENT', 'SKIPPED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."notification_event_type" AS ENUM('INVOICE_GENERATED', 'UPCOMING_DUE_DATE', 'OVERDUE_PAYMENT', 'PAYMENT_SUCCEEDED', 'PAYMENT_FAILED', 'REFUND_OR_CREDIT');--> statement-breakpoint
CREATE TYPE "public"."payment_attempt_status" AS ENUM('CREATED', 'PENDING_WEBHOOK', 'SUCCEEDED', 'FAILED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."payment_gateway_mode" AS ENUM('TEST', 'LIVE');--> statement-breakpoint
CREATE TYPE "public"."payment_gateway_provider" AS ENUM('RAZORPAY', 'STRIPE', 'MANUAL_OFFLINE');--> statement-breakpoint
CREATE TYPE "public"."pricing_scope" AS ENUM('HOSTEL_DEFAULT', 'BUILDING', 'ROOM_TYPE', 'ROOM', 'BED');--> statement-breakpoint
CREATE TYPE "public"."pro_rata_status" AS ENUM('PREVIEWED', 'POSTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."refund_status" AS ENUM('INITIATED', 'PROCESSED', 'FAILED');--> statement-breakpoint
CREATE TABLE "accommodation_pricing_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fee_plan_id" uuid,
	"scope" "pricing_scope" NOT NULL,
	"building_id" uuid,
	"room_type" varchar(64),
	"room_id" uuid,
	"bed_id" uuid,
	"billing_cycle" "billing_cycle" NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acc_pricing_amount_nonneg_chk" CHECK ("accommodation_pricing_rules"."amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "billing_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"fee_record_id" uuid,
	"pro_rata_calculation_id" uuid,
	"adjustment_type" "adjustment_type" NOT NULL,
	"mode" "adjustment_mode" NOT NULL,
	"direction" "ledger_direction" NOT NULL,
	"amount_paise" integer NOT NULL,
	"reason" text NOT NULL,
	"previous_outstanding_paise" integer NOT NULL,
	"new_outstanding_paise" integer NOT NULL,
	"idempotency_key" varchar(160),
	"performed_by_user_id" uuid,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_adjustments_amount_pos_chk" CHECK ("billing_adjustments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(140) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(140) NOT NULL,
	"description" text,
	"billing_cycle" "billing_cycle" DEFAULT 'MONTHLY' NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"default_amount_paise" integer NOT NULL,
	"default_discount_paise" integer DEFAULT 0 NOT NULL,
	"late_fee_paise" integer DEFAULT 0 NOT NULL,
	"grace_period_days" integer DEFAULT 5 NOT NULL,
	"proration_convention" varchar(32) DEFAULT 'ACTUAL_DAYS' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_plans_default_nonneg_chk" CHECK ("fee_plans"."default_amount_paise" >= 0),
	CONSTRAINT "fee_plans_discount_nonneg_chk" CHECK ("fee_plans"."default_discount_paise" >= 0),
	CONSTRAINT "fee_plans_late_fee_nonneg_chk" CHECK ("fee_plans"."late_fee_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "financial_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"action" varchar(96) NOT NULL,
	"entity_type" varchar(64) NOT NULL,
	"entity_id" uuid,
	"previous_value_json" jsonb,
	"new_value_json" jsonb,
	"reason" text,
	"request_id" varchar(96),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_notification_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid,
	"event_type" "notification_event_type" NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"recipient" varchar(320) NOT NULL,
	"subject" varchar(240) NOT NULL,
	"body_rendered" text NOT NULL,
	"status" "notification_delivery_status" DEFAULT 'PENDING' NOT NULL,
	"idempotency_key" varchar(180) NOT NULL,
	"error_message_safe" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_notification_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_type" "notification_event_type" NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"in_app_enabled" boolean DEFAULT true NOT NULL,
	"sms_enabled" boolean DEFAULT false NOT NULL,
	"whatsapp_enabled" boolean DEFAULT false NOT NULL,
	"subject_template" varchar(240) NOT NULL,
	"body_template" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_payment_gateways" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "payment_gateway_provider" NOT NULL,
	"mode" "payment_gateway_mode" DEFAULT 'TEST' NOT NULL,
	"display_name" varchar(120) NOT NULL,
	"key_id_masked" varchar(64) NOT NULL,
	"encrypted_credentials_envelope" text NOT NULL,
	"key_version" varchar(32) NOT NULL,
	"has_webhook_secret" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"configured_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoice_line_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fee_record_id" uuid NOT NULL,
	"kind" "invoice_line_kind" NOT NULL,
	"direction" "ledger_direction" NOT NULL,
	"description" varchar(240) NOT NULL,
	"quantity_days" integer,
	"total_period_days" integer,
	"unit_rate_paise" integer,
	"amount_paise" integer NOT NULL,
	"metadata_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_line_items_amount_nonneg_chk" CHECK ("invoice_line_items"."amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fee_record_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"gateway_id" uuid,
	"provider" "payment_gateway_provider" NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"gateway_order_id" varchar(128) NOT NULL,
	"status" "payment_attempt_status" DEFAULT 'CREATED' NOT NULL,
	"failure_reason" text,
	"idempotency_key" varchar(160),
	"initiated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_amount_pos_chk" CHECK ("payment_attempts"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"fee_record_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"reason" text NOT NULL,
	"gateway_refund_id" varchar(128),
	"status" "refund_status" DEFAULT 'INITIATED' NOT NULL,
	"idempotency_key" varchar(160),
	"processed_by_user_id" uuid,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_refunds_amount_pos_chk" CHECK ("payment_refunds"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "payment_gateway_provider" NOT NULL,
	"event_id" varchar(160) NOT NULL,
	"event_type" varchar(100) NOT NULL,
	"signature_verified" boolean NOT NULL,
	"payload_sha256" varchar(64) NOT NULL,
	"result_status" varchar(40) NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pro_rata_calculations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"allocation_id" uuid,
	"fee_record_id" uuid,
	"event_type" "allocation_event_type" NOT NULL,
	"billing_cycle" "billing_cycle" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"effective_date" date NOT NULL,
	"previous_accommodation_label" varchar(160),
	"previous_rate_paise" integer,
	"new_accommodation_label" varchar(160),
	"new_rate_paise" integer,
	"days_in_period" integer NOT NULL,
	"previous_days_charged" integer DEFAULT 0 NOT NULL,
	"new_days_charged" integer DEFAULT 0 NOT NULL,
	"previous_charge_paise" integer DEFAULT 0 NOT NULL,
	"new_charge_paise" integer DEFAULT 0 NOT NULL,
	"net_adjustment_paise" integer NOT NULL,
	"day_count_convention" varchar(32) DEFAULT 'ACTUAL_DAYS' NOT NULL,
	"mode" "adjustment_mode" DEFAULT 'AUTOMATIC' NOT NULL,
	"status" "pro_rata_status" DEFAULT 'PREVIEWED' NOT NULL,
	"breakdown_json" jsonb NOT NULL,
	"idempotency_key" varchar(160) NOT NULL,
	"posted_by_user_id" uuid,
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_bed_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"building_id" uuid,
	"room_id" uuid,
	"bed_id" uuid,
	"event_type" "allocation_event_type" NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"previous_allocation_id" uuid,
	"notes" text,
	"idempotency_key" varchar(160),
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_fee_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"fee_plan_id" uuid NOT NULL,
	"billing_cycle" "billing_cycle" NOT NULL,
	"standard_amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"assigned_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_fee_assignments_amount_nonneg_chk" CHECK ("student_fee_assignments"."standard_amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "student_fee_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"assignment_id" uuid,
	"original_standard_amount_paise" integer NOT NULL,
	"adjusted_amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"reason" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"previous_override_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"adjusted_by_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_fee_overrides_orig_nonneg_chk" CHECK ("student_fee_overrides"."original_standard_amount_paise" >= 0),
	CONSTRAINT "student_fee_overrides_adj_nonneg_chk" CHECK ("student_fee_overrides"."adjusted_amount_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "building_id" uuid;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "fee_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "invoice_number" varchar(64);--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "billing_cycle" "billing_cycle";--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "period_start" date;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "period_end" date;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "currency" varchar(8) DEFAULT 'INR' NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "subtotal_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "discount_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "late_fee_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "credit_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "idempotency_key" varchar(160);--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD COLUMN "created_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "accommodation_pricing_rules" ADD CONSTRAINT "accommodation_pricing_rules_fee_plan_id_fee_plans_id_fk" FOREIGN KEY ("fee_plan_id") REFERENCES "public"."fee_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_pricing_rules" ADD CONSTRAINT "accommodation_pricing_rules_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_pricing_rules" ADD CONSTRAINT "accommodation_pricing_rules_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_pricing_rules" ADD CONSTRAINT "accommodation_pricing_rules_bed_id_beds_id_fk" FOREIGN KEY ("bed_id") REFERENCES "public"."beds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_pricing_rules" ADD CONSTRAINT "accommodation_pricing_rules_created_by_user_id_hostel_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_adjustments" ADD CONSTRAINT "billing_adjustments_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_adjustments" ADD CONSTRAINT "billing_adjustments_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_adjustments" ADD CONSTRAINT "billing_adjustments_pro_rata_calculation_id_pro_rata_calculations_id_fk" FOREIGN KEY ("pro_rata_calculation_id") REFERENCES "public"."pro_rata_calculations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_adjustments" ADD CONSTRAINT "billing_adjustments_performed_by_user_id_hostel_users_id_fk" FOREIGN KEY ("performed_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_plans" ADD CONSTRAINT "fee_plans_created_by_user_id_hostel_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_audit_logs" ADD CONSTRAINT "financial_audit_logs_actor_user_id_hostel_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_notification_logs" ADD CONSTRAINT "hostel_notification_logs_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_notification_templates" ADD CONSTRAINT "hostel_notification_templates_updated_by_user_id_hostel_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_payment_gateways" ADD CONSTRAINT "hostel_payment_gateways_configured_by_user_id_hostel_users_id_fk" FOREIGN KEY ("configured_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_gateway_id_hostel_payment_gateways_id_fk" FOREIGN KEY ("gateway_id") REFERENCES "public"."hostel_payment_gateways"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_initiated_by_user_id_hostel_users_id_fk" FOREIGN KEY ("initiated_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_payment_id_student_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."student_payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_processed_by_user_id_hostel_users_id_fk" FOREIGN KEY ("processed_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_rata_calculations" ADD CONSTRAINT "pro_rata_calculations_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_rata_calculations" ADD CONSTRAINT "pro_rata_calculations_allocation_id_student_bed_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."student_bed_allocations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_rata_calculations" ADD CONSTRAINT "pro_rata_calculations_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_rata_calculations" ADD CONSTRAINT "pro_rata_calculations_posted_by_user_id_hostel_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_bed_allocations" ADD CONSTRAINT "student_bed_allocations_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_bed_allocations" ADD CONSTRAINT "student_bed_allocations_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_bed_allocations" ADD CONSTRAINT "student_bed_allocations_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_bed_allocations" ADD CONSTRAINT "student_bed_allocations_bed_id_beds_id_fk" FOREIGN KEY ("bed_id") REFERENCES "public"."beds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_bed_allocations" ADD CONSTRAINT "student_bed_allocations_created_by_user_id_hostel_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_fee_plan_id_fee_plans_id_fk" FOREIGN KEY ("fee_plan_id") REFERENCES "public"."fee_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ADD CONSTRAINT "student_fee_assignments_assigned_by_user_id_hostel_users_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_overrides" ADD CONSTRAINT "student_fee_overrides_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_overrides" ADD CONSTRAINT "student_fee_overrides_assignment_id_student_fee_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."student_fee_assignments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_overrides" ADD CONSTRAINT "student_fee_overrides_adjusted_by_user_id_hostel_users_id_fk" FOREIGN KEY ("adjusted_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acc_pricing_scope_cycle_eff_idx" ON "accommodation_pricing_rules" USING btree ("scope","billing_cycle","effective_from");--> statement-breakpoint
CREATE INDEX "acc_pricing_room_bed_idx" ON "accommodation_pricing_rules" USING btree ("room_id","bed_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_adjustments_idempotency_uq" ON "billing_adjustments" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "billing_adjustments_student_idx" ON "billing_adjustments" USING btree ("student_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_code_uq" ON "buildings" USING btree ("code");--> statement-breakpoint
CREATE INDEX "fee_plans_active_cycle_idx" ON "fee_plans" USING btree ("is_active","billing_cycle");--> statement-breakpoint
CREATE INDEX "financial_audit_logs_entity_created_idx" ON "financial_audit_logs" USING btree ("entity_type","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_notification_logs_idempotency_uq" ON "hostel_notification_logs" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "hostel_notification_logs_event_created_idx" ON "hostel_notification_logs" USING btree ("event_type","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_notification_templates_event_uq" ON "hostel_notification_templates" USING btree ("event_type");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_payment_gateways_provider_mode_uq" ON "hostel_payment_gateways" USING btree ("provider","mode");--> statement-breakpoint
CREATE INDEX "invoice_line_items_fee_record_idx" ON "invoice_line_items" USING btree ("fee_record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_gateway_order_uq" ON "payment_attempts" USING btree ("gateway_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_idempotency_uq" ON "payment_attempts" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_attempts_fee_record_idx" ON "payment_attempts" USING btree ("fee_record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_refunds_idempotency_uq" ON "payment_refunds" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_refunds_payment_idx" ON "payment_refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_webhook_events_provider_event_uq" ON "payment_webhook_events" USING btree ("provider","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pro_rata_calculations_idempotency_uq" ON "pro_rata_calculations" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "pro_rata_calculations_student_idx" ON "pro_rata_calculations" USING btree ("student_id","effective_date");--> statement-breakpoint
CREATE UNIQUE INDEX "student_bed_allocations_idempotency_uq" ON "student_bed_allocations" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "student_bed_allocations_student_eff_idx" ON "student_bed_allocations" USING btree ("student_id","effective_from");--> statement-breakpoint
CREATE INDEX "student_fee_assignments_student_active_idx" ON "student_fee_assignments" USING btree ("student_id","is_active");--> statement-breakpoint
CREATE INDEX "student_fee_overrides_student_active_idx" ON "student_fee_overrides" USING btree ("student_id","is_active","effective_from");--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD CONSTRAINT "student_fee_records_fee_plan_id_fee_plans_id_fk" FOREIGN KEY ("fee_plan_id") REFERENCES "public"."fee_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD CONSTRAINT "student_fee_records_created_by_user_id_hostel_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "student_fee_records_idempotency_uq" ON "student_fee_records" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "student_fee_records_invoice_number_uq" ON "student_fee_records" USING btree ("invoice_number");