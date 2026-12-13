import { sha256Hex } from '@worker/security/session';

export interface HostelSqlMigration {
  readonly idx: number;
  readonly tag: string;
  readonly when: number;
  readonly rawSql: string;
  readonly statements: readonly string[];
}

const MIGRATION_0000_SQL = `CREATE TYPE "public"."admission_status" AS ENUM('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."attendance_status" AS ENUM('PRESENT', 'ABSENT', 'ON_LEAVE', 'LATE');--> statement-breakpoint
CREATE TYPE "public"."bed_status" AS ENUM('VACANT', 'OCCUPIED', 'RESERVED', 'MAINTENANCE');--> statement-breakpoint
CREATE TYPE "public"."complaint_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."complaint_status" AS ENUM('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."fee_frequency" AS ENUM('MONTHLY', 'QUARTERLY', 'SEMESTER', 'ANNUAL', 'ONE_TIME');--> statement-breakpoint
CREATE TYPE "public"."fee_record_status" AS ENUM('PENDING', 'PARTIAL', 'PAID', 'OVERDUE', 'WAIVED');--> statement-breakpoint
CREATE TYPE "public"."hostel_user_role" AS ENUM('HOSTEL_ADMIN', 'STUDENT');--> statement-breakpoint
CREATE TYPE "public"."hostel_user_status" AS ENUM('INVITED', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."notice_audience" AS ENUM('ALL', 'STUDENTS', 'ADMINS');--> statement-breakpoint
CREATE TYPE "public"."notice_status" AS ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('RAZORPAY', 'UPI_MANUAL', 'BANK_TRANSFER', 'CASH');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('INITIATED', 'CAPTURED', 'FAILED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."room_status" AS ENUM('AVAILABLE', 'FULL', 'MAINTENANCE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."student_residency_status" AS ENUM('APPLICANT', 'ACTIVE', 'CHECKED_OUT', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "attendance_records" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"student_id" uuid NOT NULL,
\t"attendance_date" date NOT NULL,
\t"status" "attendance_status" NOT NULL,
\t"marked_by_user_id" uuid,
\t"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"notes" text,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "beds" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"room_id" uuid NOT NULL,
\t"bed_code" varchar(32) NOT NULL,
\t"assigned_student_id" uuid,
\t"status" "bed_status" DEFAULT 'VACANT' NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "complaints" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"student_id" uuid NOT NULL,
\t"room_id" uuid,
\t"category" varchar(64) NOT NULL,
\t"title" varchar(180) NOT NULL,
\t"description" text NOT NULL,
\t"priority" "complaint_priority" DEFAULT 'MEDIUM' NOT NULL,
\t"status" "complaint_status" DEFAULT 'OPEN' NOT NULL,
\t"assigned_to_user_id" uuid,
\t"resolved_at" timestamp with time zone,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_structures" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"name" varchar(140) NOT NULL,
\t"description" text,
\t"frequency" "fee_frequency" DEFAULT 'MONTHLY' NOT NULL,
\t"amount_paise" integer NOT NULL,
\t"currency" varchar(8) DEFAULT 'INR' NOT NULL,
\t"is_active" boolean DEFAULT true NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "fee_structures_amount_nonneg_chk" CHECK ("fee_structures"."amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "hostel_sessions" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"hostel_user_id" uuid NOT NULL,
\t"role" "hostel_user_role" NOT NULL,
\t"token_hash" varchar(128) NOT NULL,
\t"csrf_token_hash" varchar(128) NOT NULL,
\t"bound_domain" varchar(253) NOT NULL,
\t"expires_at" timestamp with time zone NOT NULL,
\t"revoked_at" timestamp with time zone,
\t"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_settings" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"hostel_name" varchar(180) NOT NULL,
\t"tagline" varchar(240),
\t"contact_email" varchar(320),
\t"contact_phone" varchar(32),
\t"address_line1" varchar(240),
\t"city" varchar(120),
\t"state" varchar(120),
\t"postal_code" varchar(24),
\t"country" varchar(80) DEFAULT 'IN' NOT NULL,
\t"logo_object_key" varchar(512),
\t"currency" varchar(8) DEFAULT 'INR' NOT NULL,
\t"timezone" varchar(64) DEFAULT 'Asia/Kolkata' NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_users" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"email" varchar(320) NOT NULL,
\t"phone" varchar(32),
\t"full_name" varchar(160) NOT NULL,
\t"role" "hostel_user_role" NOT NULL,
\t"password_hash" text,
\t"password_algo" varchar(32),
\t"must_reset_password" boolean DEFAULT false NOT NULL,
\t"status" "hostel_user_status" DEFAULT 'INVITED' NOT NULL,
\t"last_login_at" timestamp with time zone,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"title" varchar(180) NOT NULL,
\t"body" text NOT NULL,
\t"audience" "notice_audience" DEFAULT 'ALL' NOT NULL,
\t"is_pinned" boolean DEFAULT false NOT NULL,
\t"published_by_user_id" uuid,
\t"published_at" timestamp with time zone,
\t"expires_at" timestamp with time zone,
\t"status" "notice_status" DEFAULT 'DRAFT' NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"room_number" varchar(32) NOT NULL,
\t"block_name" varchar(64) DEFAULT 'MAIN' NOT NULL,
\t"floor_label" varchar(32),
\t"capacity" integer NOT NULL,
\t"room_type" varchar(64) DEFAULT 'SHARED' NOT NULL,
\t"status" "room_status" DEFAULT 'AVAILABLE' NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "rooms_capacity_positive_chk" CHECK ("rooms"."capacity" > 0)
);
--> statement-breakpoint
CREATE TABLE "student_admissions" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"student_id" uuid NOT NULL,
\t"academic_term" varchar(64),
\t"requested_room_type" varchar(64),
\t"assigned_bed_id" uuid,
\t"document_object_key" varchar(512),
\t"status" "admission_status" DEFAULT 'DRAFT' NOT NULL,
\t"reviewed_by_user_id" uuid,
\t"submitted_at" timestamp with time zone,
\t"reviewed_at" timestamp with time zone,
\t"remarks" text,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_fee_records" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"student_id" uuid NOT NULL,
\t"fee_structure_id" uuid,
\t"billing_period_label" varchar(64) NOT NULL,
\t"amount_due_paise" integer NOT NULL,
\t"amount_paid_paise" integer DEFAULT 0 NOT NULL,
\t"due_date" date NOT NULL,
\t"status" "fee_record_status" DEFAULT 'PENDING' NOT NULL,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "student_fee_records_due_nonneg_chk" CHECK ("student_fee_records"."amount_due_paise" >= 0),
\tCONSTRAINT "student_fee_records_paid_nonneg_chk" CHECK ("student_fee_records"."amount_paid_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "student_payments" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"fee_record_id" uuid NOT NULL,
\t"student_id" uuid NOT NULL,
\t"amount_paise" integer NOT NULL,
\t"currency" varchar(8) DEFAULT 'INR' NOT NULL,
\t"payment_method" "payment_method" NOT NULL,
\t"gateway_order_id" varchar(128),
\t"gateway_payment_id" varchar(128),
\t"receipt_object_key" varchar(512),
\t"status" "payment_status" DEFAULT 'INITIATED' NOT NULL,
\t"paid_at" timestamp with time zone,
\t"recorded_by_user_id" uuid,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "student_payments_amount_positive_chk" CHECK ("student_payments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "student_profiles" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"user_id" uuid NOT NULL,
\t"expected_role" "hostel_user_role" DEFAULT 'STUDENT' NOT NULL,
\t"student_code" varchar(64) NOT NULL,
\t"date_of_birth" date,
\t"gender" varchar(32),
\t"guardian_name" varchar(160),
\t"guardian_phone" varchar(32),
\t"emergency_contact" varchar(32),
\t"photo_object_key" varchar(512),
\t"residency_status" "student_residency_status" DEFAULT 'APPLICANT' NOT NULL,
\t"check_in_date" date,
\t"check_out_date" date,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "student_profiles_role_student_chk" CHECK ("student_profiles"."expected_role" = 'STUDENT')
);
--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_marked_by_user_id_hostel_users_id_fk" FOREIGN KEY ("marked_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beds" ADD CONSTRAINT "beds_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beds" ADD CONSTRAINT "beds_assigned_student_id_student_profiles_id_fk" FOREIGN KEY ("assigned_student_id") REFERENCES "public"."student_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_assigned_to_user_id_hostel_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_sessions" ADD CONSTRAINT "hostel_sessions_hostel_user_id_hostel_users_id_fk" FOREIGN KEY ("hostel_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_published_by_user_id_hostel_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_admissions" ADD CONSTRAINT "student_admissions_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_admissions" ADD CONSTRAINT "student_admissions_assigned_bed_id_beds_id_fk" FOREIGN KEY ("assigned_bed_id") REFERENCES "public"."beds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_admissions" ADD CONSTRAINT "student_admissions_reviewed_by_user_id_hostel_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD CONSTRAINT "student_fee_records_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_fee_records" ADD CONSTRAINT "student_fee_records_fee_structure_id_fee_structures_id_fk" FOREIGN KEY ("fee_structure_id") REFERENCES "public"."fee_structures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_payments" ADD CONSTRAINT "student_payments_fee_record_id_student_fee_records_id_fk" FOREIGN KEY ("fee_record_id") REFERENCES "public"."student_fee_records"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_payments" ADD CONSTRAINT "student_payments_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_payments" ADD CONSTRAINT "student_payments_recorded_by_user_id_hostel_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_users_id_role_uq" ON "hostel_users" USING btree ("id","role");--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_student_fk" FOREIGN KEY ("user_id","expected_role") REFERENCES "public"."hostel_users"("id","role") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_records_student_date_uq" ON "attendance_records" USING btree ("student_id","attendance_date");--> statement-breakpoint
CREATE INDEX "attendance_records_date_idx" ON "attendance_records" USING btree ("attendance_date");--> statement-breakpoint
CREATE UNIQUE INDEX "beds_room_bed_code_uq" ON "beds" USING btree ("room_id","bed_code");--> statement-breakpoint
CREATE UNIQUE INDEX "beds_assigned_student_uq" ON "beds" USING btree ("assigned_student_id");--> statement-breakpoint
CREATE INDEX "beds_status_idx" ON "beds" USING btree ("status");--> statement-breakpoint
CREATE INDEX "complaints_student_status_idx" ON "complaints" USING btree ("student_id","status");--> statement-breakpoint
CREATE INDEX "complaints_status_priority_idx" ON "complaints" USING btree ("status","priority");--> statement-breakpoint
CREATE INDEX "fee_structures_active_idx" ON "fee_structures" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_sessions_token_hash_uq" ON "hostel_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "hostel_sessions_user_idx" ON "hostel_sessions" USING btree ("hostel_user_id");--> statement-breakpoint
CREATE INDEX "hostel_sessions_domain_idx" ON "hostel_sessions" USING btree ("bound_domain");--> statement-breakpoint
CREATE INDEX "hostel_sessions_expires_idx" ON "hostel_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_users_email_uq" ON "hostel_users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "hostel_users_role_status_idx" ON "hostel_users" USING btree ("role","status");--> statement-breakpoint
CREATE INDEX "notices_status_published_idx" ON "notices" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "notices_pinned_idx" ON "notices" USING btree ("is_pinned");--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_block_room_number_uq" ON "rooms" USING btree ("block_name","room_number");--> statement-breakpoint
CREATE INDEX "rooms_status_idx" ON "rooms" USING btree ("status");--> statement-breakpoint
CREATE INDEX "student_admissions_student_status_idx" ON "student_admissions" USING btree ("student_id","status");--> statement-breakpoint
CREATE INDEX "student_admissions_status_idx" ON "student_admissions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "student_fee_records_student_status_idx" ON "student_fee_records" USING btree ("student_id","status");--> statement-breakpoint
CREATE INDEX "student_fee_records_due_date_idx" ON "student_fee_records" USING btree ("due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "student_payments_gateway_payment_uq" ON "student_payments" USING btree ("gateway_payment_id");--> statement-breakpoint
CREATE INDEX "student_payments_student_status_idx" ON "student_payments" USING btree ("student_id","status");--> statement-breakpoint
CREATE INDEX "student_payments_fee_record_idx" ON "student_payments" USING btree ("fee_record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_profiles_user_id_uq" ON "student_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_profiles_student_code_uq" ON "student_profiles" USING btree ("student_code");--> statement-breakpoint
CREATE INDEX "student_profiles_residency_status_idx" ON "student_profiles" USING btree ("residency_status");`;

const MIGRATION_0001_SQL = `CREATE TABLE "hostel_auth_rate_limits" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"bucket_key" varchar(255) NOT NULL,
\t"failure_count" integer DEFAULT 0 NOT NULL,
\t"first_failed_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"last_failed_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"locked_until" timestamp with time zone,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "hostel_auth_rate_limits_failure_count_nonneg_chk" CHECK ("hostel_auth_rate_limits"."failure_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_auth_rate_limits_bucket_key_uq" ON "hostel_auth_rate_limits" USING btree ("bucket_key");--> statement-breakpoint
CREATE INDEX "hostel_auth_rate_limits_locked_until_idx" ON "hostel_auth_rate_limits" USING btree ("locked_until");`;

const MIGRATION_0002_SQL = `CREATE TYPE "public"."adjustment_mode" AS ENUM('AUTOMATIC', 'MANUAL');--> statement-breakpoint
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
CREATE UNIQUE INDEX "student_fee_records_invoice_number_uq" ON "student_fee_records" USING btree ("invoice_number");`;

const MIGRATION_0003_SQL = `CREATE TYPE "public"."application_doc_kind" AS ENUM('PHOTO', 'IDENTITY_DOCUMENT', 'SUPPORTING_DOCUMENT');--> statement-breakpoint
CREATE TYPE "public"."bed_reservation_status" AS ENUM('ACTIVE', 'CONFIRMED', 'RELEASED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."invitation_delivery_status" AS ENUM('PENDING', 'SENT', 'LOGGED_OUTBOX', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."qr_token_status" AS ENUM('ACTIVE', 'PAUSED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."qr_token_type" AS ENUM('PERMANENT', 'CAMPAIGN');--> statement-breakpoint
CREATE TYPE "public"."student_application_status" AS ENUM('PENDING_REVIEW', 'UNDER_REVIEW', 'CORRECTION_REQUESTED', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "admission_qr_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_type" "qr_token_type" NOT NULL,
	"public_token" varchar(96) NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"campaign_name" varchar(140) NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"status" "qr_token_status" DEFAULT 'ACTIVE' NOT NULL,
	"internal_notes" text,
	"submission_count" integer DEFAULT 0 NOT NULL,
	"last_submitted_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_correction_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"requested_fields_json" jsonb NOT NULL,
	"reason" text NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"requested_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"doc_kind" "application_doc_kind" NOT NULL,
	"file_name" varchar(180) NOT NULL,
	"mime_type" varchar(96) NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"sha256_hex" varchar(128) NOT NULL,
	"storage_backend" varchar(32) DEFAULT 'TENANT_DB_PRIVATE' NOT NULL,
	"object_key" varchar(512) NOT NULL,
	"private_blob_base64" text,
	"retention_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"event_type" varchar(64) NOT NULL,
	"actor_type" varchar(32) NOT NULL,
	"actor_user_id" uuid,
	"previous_values_json" jsonb,
	"new_values_json" jsonb,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bed_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"bed_id" uuid NOT NULL,
	"reserved_by_user_id" uuid,
	"status" "bed_reservation_status" DEFAULT 'ACTIVE' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_admin_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_type" varchar(64) NOT NULL,
	"title" varchar(180) NOT NULL,
	"message" text NOT NULL,
	"entity_type" varchar(64),
	"entity_id" uuid,
	"is_read" boolean DEFAULT false NOT NULL,
	"idempotency_key" varchar(160),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_ref" varchar(48) NOT NULL,
	"qr_token_id" uuid,
	"source_type" varchar(32) NOT NULL,
	"campaign_name_snapshot" varchar(140),
	"status" "student_application_status" DEFAULT 'PENDING_REVIEW' NOT NULL,
	"full_name" varchar(160) NOT NULL,
	"date_of_birth" date NOT NULL,
	"gender" varchar(32) NOT NULL,
	"mobile" varchar(32) NOT NULL,
	"email" varchar(320) NOT NULL,
	"residential_address" text NOT NULL,
	"identity_doc_type" varchar(48) NOT NULL,
	"identity_doc_number_masked" varchar(64) NOT NULL,
	"requested_room_type" varchar(64),
	"duplicate_warning_json" jsonb,
	"submission_idempotency_key" varchar(160),
	"version_number" integer DEFAULT 1 NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"rejected_by_user_id" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"linked_student_id" uuid,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid,
	"student_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"email" varchar(320) NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"delivery_status" "invitation_delivery_status" DEFAULT 'PENDING' NOT NULL,
	"delivery_error_safe" text,
	"attempt_count" integer DEFAULT 1 NOT NULL,
	"invited_by_user_id" uuid,
	"last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "beds" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "total_floors" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "address_notes" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "occupancy_policy" varchar(48) DEFAULT 'SINGLE_GENDER' NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "gender_restriction" varchar(32);--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "residential_address" text;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "identity_doc_type" varchar(48);--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "identity_doc_number_masked" varchar(64);--> statement-breakpoint
ALTER TABLE "admission_qr_tokens" ADD CONSTRAINT "admission_qr_tokens_created_by_user_id_hostel_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_correction_requests" ADD CONSTRAINT "application_correction_requests_application_id_student_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."student_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_correction_requests" ADD CONSTRAINT "application_correction_requests_requested_by_user_id_hostel_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_documents" ADD CONSTRAINT "application_documents_application_id_student_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."student_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_history" ADD CONSTRAINT "application_history_application_id_student_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."student_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_history" ADD CONSTRAINT "application_history_actor_user_id_hostel_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bed_reservations" ADD CONSTRAINT "bed_reservations_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bed_reservations" ADD CONSTRAINT "bed_reservations_bed_id_beds_id_fk" FOREIGN KEY ("bed_id") REFERENCES "public"."beds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bed_reservations" ADD CONSTRAINT "bed_reservations_reserved_by_user_id_hostel_users_id_fk" FOREIGN KEY ("reserved_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_applications" ADD CONSTRAINT "student_applications_qr_token_id_admission_qr_tokens_id_fk" FOREIGN KEY ("qr_token_id") REFERENCES "public"."admission_qr_tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_applications" ADD CONSTRAINT "student_applications_reviewed_by_user_id_hostel_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_applications" ADD CONSTRAINT "student_applications_approved_by_user_id_hostel_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_applications" ADD CONSTRAINT "student_applications_rejected_by_user_id_hostel_users_id_fk" FOREIGN KEY ("rejected_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_applications" ADD CONSTRAINT "student_applications_linked_student_id_student_profiles_id_fk" FOREIGN KEY ("linked_student_id") REFERENCES "public"."student_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_invitations" ADD CONSTRAINT "student_invitations_application_id_student_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."student_applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_invitations" ADD CONSTRAINT "student_invitations_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_invitations" ADD CONSTRAINT "student_invitations_user_id_hostel_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."hostel_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_invitations" ADD CONSTRAINT "student_invitations_invited_by_user_id_hostel_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."hostel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "admission_qr_tokens_public_token_uq" ON "admission_qr_tokens" USING btree ("public_token");--> statement-breakpoint
CREATE UNIQUE INDEX "admission_qr_tokens_token_hash_uq" ON "admission_qr_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "admission_qr_tokens_one_active_perm_uq" ON "admission_qr_tokens" USING btree ("token_type") WHERE "admission_qr_tokens"."token_type" = 'PERMANENT' AND "admission_qr_tokens"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "admission_qr_tokens_type_status_idx" ON "admission_qr_tokens" USING btree ("token_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "application_correction_requests_token_hash_uq" ON "application_correction_requests" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "application_correction_requests_app_idx" ON "application_correction_requests" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "application_documents_app_kind_idx" ON "application_documents" USING btree ("application_id","doc_kind");--> statement-breakpoint
CREATE INDEX "application_history_app_created_idx" ON "application_history" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bed_reservations_active_bed_uq" ON "bed_reservations" USING btree ("bed_id") WHERE "bed_reservations"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "bed_reservations_student_status_idx" ON "bed_reservations" USING btree ("student_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_admin_notifications_idemp_uq" ON "hostel_admin_notifications" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "hostel_admin_notifications_unread_idx" ON "hostel_admin_notifications" USING btree ("is_read","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "student_applications_ref_uq" ON "student_applications" USING btree ("application_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "student_applications_idemp_uq" ON "student_applications" USING btree ("submission_idempotency_key");--> statement-breakpoint
CREATE INDEX "student_applications_status_idx" ON "student_applications" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "student_applications_mobile_email_idx" ON "student_applications" USING btree ("mobile","email");--> statement-breakpoint
CREATE UNIQUE INDEX "student_invitations_token_hash_uq" ON "student_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "student_invitations_student_idx" ON "student_invitations" USING btree ("student_id");`;

const MIGRATION_0004_SQL = `ALTER TABLE "student_applications" DROP COLUMN "requested_room_type";`;

const MIGRATION_0005_SQL = `CREATE TYPE "public"."pricing_basis" AS ENUM('PER_BED', 'PER_ROOM');--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "pricing_basis" "pricing_basis" DEFAULT 'PER_BED' NOT NULL;`;

const MIGRATION_0006_SQL = `ALTER TABLE "student_applications" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_applications" ADD COLUMN "deleted_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "student_applications" ADD COLUMN "deletion_reason" text;--> statement-breakpoint
CREATE INDEX "student_applications_deleted_at_idx" ON "student_applications" ("deleted_at");`;

const MIGRATION_0007_SQL = `DROP INDEX IF EXISTS "beds_assigned_student_uq";--> statement-breakpoint
CREATE INDEX "beds_assigned_student_idx" ON "beds" ("assigned_student_id");--> statement-breakpoint
ALTER TABLE "student_fee_assignments" ALTER COLUMN "fee_plan_id" DROP NOT NULL;`;

const MIGRATION_0008_SQL = `CREATE TABLE "financial_accounts" (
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
CREATE INDEX "expense_attachments_expense_idx" ON "expense_attachments" ("expense_id");`;

const MIGRATION_0009_SQL = `ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "interval_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "day_of_week" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "day_of_month" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "yearly_month" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "yearly_day" integer;--> statement-breakpoint
ALTER TABLE "recurring_expense_schedules" ADD COLUMN IF NOT EXISTS "last_confirmed_date" date;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "recurring_expense_occurrences" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"schedule_id" uuid NOT NULL REFERENCES "public"."recurring_expense_schedules"("id") ON DELETE cascade,
\t"occurrence_date" date NOT NULL,
\t"period_key" varchar(48) NOT NULL,
\t"expected_amount_paise" bigint NOT NULL,
\t"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
\t"postponed_to_date" date,
\t"confirmed_expense_id" uuid REFERENCES "public"."hostel_expenses"("id") ON DELETE set null,
\t"decision_reason" text,
\t"decided_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
\t"decided_at" timestamp with time zone,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "recurring_expense_occurrences_sched_date_uq" ON "recurring_expense_occurrences" ("schedule_id","occurrence_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recurring_expense_occurrences_status_date_idx" ON "recurring_expense_occurrences" ("status","occurrence_date");`;

const MIGRATION_0010_SQL = `ALTER TABLE "student_applications" ADD COLUMN IF NOT EXISTS "requested_advance_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_advance_payments" (
\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
\t"application_id" uuid NOT NULL REFERENCES "public"."student_applications"("id") ON DELETE cascade,
\t"student_id" uuid REFERENCES "public"."student_profiles"("id") ON DELETE set null,
\t"amount_paise" integer NOT NULL,
\t"currency" varchar(8) DEFAULT 'INR' NOT NULL,
\t"payment_date" date NOT NULL,
\t"payment_method" varchar(24) NOT NULL,
\t"reference_number" varchar(120),
\t"remarks" text,
\t"idempotency_key" varchar(160),
\t"recorded_by_user_id" uuid REFERENCES "public"."hostel_users"("id") ON DELETE set null,
\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,
\tCONSTRAINT "application_advance_payments_amount_pos_chk" CHECK ("amount_paise" > 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "application_advance_payments_idemp_uq" ON "application_advance_payments" ("application_id","idempotency_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_advance_payments_app_date_idx" ON "application_advance_payments" ("application_id","payment_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_advance_payments_student_idx" ON "application_advance_payments" ("student_id");`;

function splitStatements(rawSql: string): string[] {
  return rawSql
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const HOSTEL_MIGRATIONS: readonly HostelSqlMigration[] = [
  {
    idx: 0,
    tag: '0000_pink_storm',
    when: 1796046931405,
    rawSql: MIGRATION_0000_SQL,
    statements: splitStatements(MIGRATION_0000_SQL),
  },
  {
    idx: 1,
    tag: '0001_clear_texas_twister',
    when: 1796048540882,
    rawSql: MIGRATION_0001_SQL,
    statements: splitStatements(MIGRATION_0001_SQL),
  },
  {
    idx: 2,
    tag: '0002_fine_harry_osborn',
    when: 1796107687784,
    rawSql: MIGRATION_0002_SQL,
    statements: splitStatements(MIGRATION_0002_SQL),
  },
  {
    idx: 3,
    tag: '0003_mature_swordsman',
    when: 1796209833043,
    rawSql: MIGRATION_0003_SQL,
    statements: splitStatements(MIGRATION_0003_SQL),
  },
  {
    idx: 4,
    tag: '0004_futuristic_warlock',
    when: 1796215230282,
    rawSql: MIGRATION_0004_SQL,
    statements: splitStatements(MIGRATION_0004_SQL),
  },
  {
    idx: 5,
    tag: '0005_room_pricing_basis',
    when: 1796290000000,
    rawSql: MIGRATION_0005_SQL,
    statements: splitStatements(MIGRATION_0005_SQL),
  },
  {
    idx: 6,
    tag: '0006_application_soft_delete',
    when: 1796380000000,
    rawSql: MIGRATION_0006_SQL,
    statements: splitStatements(MIGRATION_0006_SQL),
  },
  {
    idx: 7,
    tag: '0007_multi_bed_and_direct_fee_assignment',
    when: 1796470000000,
    rawSql: MIGRATION_0007_SQL,
    statements: splitStatements(MIGRATION_0007_SQL),
  },
  {
    idx: 8,
    tag: '0008_hostel_finance_business_management',
    when: 1796560000000,
    rawSql: MIGRATION_0008_SQL,
    statements: splitStatements(MIGRATION_0008_SQL),
  },
  {
    idx: 9,
    tag: '0009_expense_categories_and_recurring_confirmations',
    when: 1796650000000,
    rawSql: MIGRATION_0009_SQL,
    statements: splitStatements(MIGRATION_0009_SQL),
  },
  {
    idx: 10,
    tag: '0010_admission_advance_payments',
    when: 1796740000000,
    rawSql: MIGRATION_0010_SQL,
    statements: splitStatements(MIGRATION_0010_SQL),
  },
  {
    idx: 11,
    tag: '0011_student_cash_payment_requests',
    when: 1796830000000,
    rawSql: `CREATE TABLE IF NOT EXISTS "student_cash_payment_requests" (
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
CREATE INDEX IF NOT EXISTS "student_cash_requests_fee_record_idx" ON "student_cash_payment_requests" USING btree ("fee_record_id");`,
    statements: splitStatements(`CREATE TABLE IF NOT EXISTS "student_cash_payment_requests" (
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
CREATE INDEX IF NOT EXISTS "student_cash_requests_fee_record_idx" ON "student_cash_payment_requests" USING btree ("fee_record_id");`),
  },
];

export const LATEST_HOSTEL_MIGRATION_TAG =
  HOSTEL_MIGRATIONS[HOSTEL_MIGRATIONS.length - 1]!.tag;

export async function getHostelMigrationHashes(): Promise<
  Array<HostelSqlMigration & { hash: string }>
> {
  return Promise.all(
    HOSTEL_MIGRATIONS.map(async (m) => ({
      ...m,
      hash: await sha256Hex(m.rawSql),
    }))
  );
}
