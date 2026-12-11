CREATE TYPE "public"."subscription_audit_actor_type" AS ENUM('SUPER_MASTER', 'HOSTEL_ADMIN', 'WEBHOOK', 'SYSTEM');--> statement-breakpoint
CREATE TYPE "public"."subscription_duration_unit" AS ENUM('DAYS', 'MONTHS', 'YEARS', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."subscription_payment_status" AS ENUM('PENDING', 'VERIFIED', 'FAILED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."subscription_payment_verification_source" AS ENUM('RAZORPAY_WEBHOOK', 'SUPER_MASTER_MANUAL');--> statement-breakpoint
CREATE TYPE "public"."subscription_plan_lifecycle" AS ENUM('ACTIVE', 'INACTIVE', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."subscription_renewal_action" AS ENUM('ASSIGNED', 'ACTIVATED', 'RENEWED', 'UPGRADED', 'DOWNGRADED', 'VERSION_MIGRATED', 'EXPIRED', 'GRACE_ENTERED', 'RESTRICTED', 'SUSPENDED', 'RESTORED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."subscription_request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'PAYMENT_PENDING', 'PAYMENT_VERIFIED', 'ACTIVATED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."subscription_request_type" AS ENUM('INITIAL', 'UPGRADE', 'DOWNGRADE', 'RENEWAL');--> statement-breakpoint
CREATE TYPE "public"."subscription_restriction_mode" AS ENUM('NONE', 'GRACE_LOCK_NEW_CAPACITY', 'RESTRICTED', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "subscription_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid,
	"subscription_id" uuid,
	"request_id" uuid,
	"payment_id" uuid,
	"actor_platform_user_id" uuid,
	"actor_hostel_user_id" uuid,
	"actor_type" "subscription_audit_actor_type" NOT NULL,
	"action" varchar(120) NOT NULL,
	"previous_state_json" jsonb,
	"new_state_json" jsonb,
	"reason" text,
	"metadata_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_payment_webhooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(64) DEFAULT 'RAZORPAY_PLATFORM_BILLING' NOT NULL,
	"event_id" varchar(160) NOT NULL,
	"event_type" varchar(80) NOT NULL,
	"signature_verified" boolean NOT NULL,
	"payload_sha256" varchar(64) NOT NULL,
	"result_status" varchar(64) NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"subscription_id" uuid,
	"request_id" uuid,
	"payment_reference" varchar(140) NOT NULL,
	"gateway_order_id" varchar(140),
	"gateway_payment_id" varchar(140),
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"status" "subscription_payment_status" DEFAULT 'PENDING' NOT NULL,
	"verification_source" "subscription_payment_verification_source",
	"verified_by_platform_user_id" uuid,
	"verified_by_reason" text,
	"webhook_event_id" varchar(160),
	"paid_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"idempotency_key" varchar(128),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_payments_amount_pos_chk" CHECK ("subscription_payments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "subscription_plan_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_version_id" uuid NOT NULL,
	"feature_key" varchar(80) NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_plan_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"price_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"duration_value" integer DEFAULT 1 NOT NULL,
	"duration_unit" "subscription_duration_unit" DEFAULT 'MONTHS' NOT NULL,
	"max_buildings" integer NOT NULL,
	"max_students" integer NOT NULL,
	"storage_quota_bytes" bigint NOT NULL,
	"grace_period_days" integer DEFAULT 7 NOT NULL,
	"feature_entitlements_json" jsonb NOT NULL,
	"is_published" boolean DEFAULT true NOT NULL,
	"created_by_platform_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_plan_versions_price_nonneg_chk" CHECK ("subscription_plan_versions"."price_paise" >= 0),
	CONSTRAINT "subscription_plan_versions_max_buildings_pos_chk" CHECK ("subscription_plan_versions"."max_buildings" > 0),
	CONSTRAINT "subscription_plan_versions_max_students_nonneg_chk" CHECK ("subscription_plan_versions"."max_students" >= 0)
);
--> statement-breakpoint
CREATE TABLE "subscription_renewals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"request_id" uuid,
	"payment_id" uuid,
	"plan_id" uuid NOT NULL,
	"plan_version_id" uuid NOT NULL,
	"plan_code" varchar(64) NOT NULL,
	"plan_version_number" integer NOT NULL,
	"action_type" "subscription_renewal_action" NOT NULL,
	"agreed_price_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"grace_until" timestamp with time zone,
	"max_buildings_snapshot" integer NOT NULL,
	"max_students_snapshot" integer NOT NULL,
	"actor_platform_user_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"current_subscription_id" uuid,
	"requested_plan_id" uuid NOT NULL,
	"requested_plan_version_id" uuid NOT NULL,
	"requested_plan_code" varchar(64) NOT NULL,
	"requested_plan_name" varchar(120) NOT NULL,
	"requested_version_number" integer NOT NULL,
	"requested_by_hostel_user_id" uuid,
	"requested_by_email" varchar(320) NOT NULL,
	"request_type" "subscription_request_type" DEFAULT 'UPGRADE' NOT NULL,
	"status" "subscription_request_status" DEFAULT 'PENDING' NOT NULL,
	"proposed_price_paise" integer NOT NULL,
	"confirmed_price_paise" integer,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"duration_value" integer DEFAULT 1 NOT NULL,
	"duration_unit" "subscription_duration_unit" DEFAULT 'MONTHS' NOT NULL,
	"custom_start_date" timestamp with time zone,
	"custom_end_date" timestamp with time zone,
	"request_notes" text,
	"reviewed_by_platform_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"review_notes" text,
	"rejection_reason" text,
	"payment_verified_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"idempotency_key" varchar(128),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "plan_version_id" uuid;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "plan_version_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "restriction_mode" "subscription_restriction_mode" DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "agreed_price_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "currency" varchar(8) DEFAULT 'INR' NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "custom_duration_value" integer;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "custom_duration_unit" "subscription_duration_unit";--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "grace_period_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "max_buildings_snapshot" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "max_students_snapshot" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "feature_entitlements_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "expired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "activated_by_platform_user_id" uuid;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "activated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "renewal_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "duration_value" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "duration_unit" "subscription_duration_unit" DEFAULT 'MONTHS' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "max_buildings" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "default_grace_period_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "display_order" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "lifecycle_status" "subscription_plan_lifecycle" DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "current_version_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "created_by_platform_user_id" uuid;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_subscription_id_hostel_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."hostel_subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_request_id_subscription_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."subscription_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_payment_id_subscription_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."subscription_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_actor_platform_user_id_platform_users_id_fk" FOREIGN KEY ("actor_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_subscription_id_hostel_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."hostel_subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_request_id_subscription_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."subscription_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_verified_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("verified_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_plan_entitlements" ADD CONSTRAINT "subscription_plan_entitlements_plan_version_id_subscription_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."subscription_plan_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_plan_versions" ADD CONSTRAINT "subscription_plan_versions_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_plan_versions" ADD CONSTRAINT "subscription_plan_versions_created_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("created_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_subscription_id_hostel_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."hostel_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_request_id_subscription_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."subscription_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_payment_id_subscription_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."subscription_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_plan_version_id_subscription_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."subscription_plan_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_renewals" ADD CONSTRAINT "subscription_renewals_actor_platform_user_id_platform_users_id_fk" FOREIGN KEY ("actor_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_requests" ADD CONSTRAINT "subscription_requests_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_requests" ADD CONSTRAINT "subscription_requests_current_subscription_id_hostel_subscriptions_id_fk" FOREIGN KEY ("current_subscription_id") REFERENCES "public"."hostel_subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_requests" ADD CONSTRAINT "subscription_requests_requested_plan_id_subscription_plans_id_fk" FOREIGN KEY ("requested_plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_requests" ADD CONSTRAINT "subscription_requests_requested_plan_version_id_subscription_plan_versions_id_fk" FOREIGN KEY ("requested_plan_version_id") REFERENCES "public"."subscription_plan_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_requests" ADD CONSTRAINT "subscription_requests_reviewed_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("reviewed_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subscription_audit_logs_hostel_created_idx" ON "subscription_audit_logs" USING btree ("hostel_id","created_at");--> statement-breakpoint
CREATE INDEX "subscription_audit_logs_action_created_idx" ON "subscription_audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_payment_webhooks_prov_evt_uq" ON "subscription_payment_webhooks" USING btree ("provider","event_id");--> statement-breakpoint
CREATE INDEX "subscription_payments_hostel_created_idx" ON "subscription_payments" USING btree ("hostel_id","created_at");--> statement-breakpoint
CREATE INDEX "subscription_payments_status_idx" ON "subscription_payments" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_payments_gateway_pay_uq" ON "subscription_payments" USING btree ("gateway_payment_id") WHERE "subscription_payments"."gateway_payment_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_payments_idempotency_uq" ON "subscription_payments" USING btree ("idempotency_key") WHERE "subscription_payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_plan_entitlements_ver_feature_uq" ON "subscription_plan_entitlements" USING btree ("plan_version_id","feature_key");--> statement-breakpoint
CREATE INDEX "subscription_plan_entitlements_feature_idx" ON "subscription_plan_entitlements" USING btree ("feature_key");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_plan_versions_plan_ver_uq" ON "subscription_plan_versions" USING btree ("plan_id","version_number");--> statement-breakpoint
CREATE INDEX "subscription_plan_versions_plan_idx" ON "subscription_plan_versions" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "subscription_renewals_hostel_created_idx" ON "subscription_renewals" USING btree ("hostel_id","created_at");--> statement-breakpoint
CREATE INDEX "subscription_renewals_sub_created_idx" ON "subscription_renewals" USING btree ("subscription_id","created_at");--> statement-breakpoint
CREATE INDEX "subscription_requests_hostel_status_idx" ON "subscription_requests" USING btree ("hostel_id","status");--> statement-breakpoint
CREATE INDEX "subscription_requests_status_created_idx" ON "subscription_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_requests_idempotency_uq" ON "subscription_requests" USING btree ("idempotency_key") WHERE "subscription_requests"."idempotency_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD CONSTRAINT "hostel_subscriptions_plan_version_id_subscription_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."subscription_plan_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD CONSTRAINT "hostel_subscriptions_activated_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("activated_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_created_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("created_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hostel_subscriptions_period_end_idx" ON "hostel_subscriptions" USING btree ("current_period_end");--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_max_buildings_pos_chk" CHECK ("subscription_plans"."max_buildings" > 0);--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_grace_nonneg_chk" CHECK ("subscription_plans"."default_grace_period_days" >= 0);