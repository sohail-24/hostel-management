CREATE TYPE "public"."audit_actor_type" AS ENUM('SUPER_MASTER', 'SYSTEM', 'WEBHOOK');--> statement-breakpoint
CREATE TYPE "public"."billing_cycle" AS ENUM('MONTHLY', 'ANNUAL');--> statement-breakpoint
CREATE TYPE "public"."db_config_status" AS ENUM('PROVISIONING', 'ACTIVE', 'ROTATING', 'DISABLED');--> statement-breakpoint
CREATE TYPE "public"."db_driver_mode" AS ENUM('NEON_HTTP', 'NEON_WEBSOCKET');--> statement-breakpoint
CREATE TYPE "public"."domain_ssl_status" AS ENUM('PENDING', 'ACTIVE', 'ERROR');--> statement-breakpoint
CREATE TYPE "public"."domain_status" AS ENUM('ACTIVE', 'DISABLED');--> statement-breakpoint
CREATE TYPE "public"."domain_verification_status" AS ENUM('PENDING', 'VERIFIED', 'FAILED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."hostel_status" AS ENUM('PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."integration_provider" AS ENUM('RAZORPAY_STUDENT_FEES', 'RAZORPAY_PLATFORM_BILLING', 'RESEND', 'GOOGLE_OAUTH', 'WHATSAPP_BUSINESS', 'CLOUDFLARE_R2', 'GEMINI_AI');--> statement-breakpoint
CREATE TYPE "public"."integration_scope" AS ENUM('GLOBAL', 'HOSTEL');--> statement-breakpoint
CREATE TYPE "public"."integration_status" AS ENUM('PENDING', 'ACTIVE', 'DISABLED');--> statement-breakpoint
CREATE TYPE "public"."platform_user_role" AS ENUM('SUPER_MASTER');--> statement-breakpoint
CREATE TYPE "public"."platform_user_status" AS ENUM('INVITED', 'ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "database_configurations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"neon_project_id" varchar(128) NOT NULL,
	"neon_branch_id" varchar(128),
	"database_name" varchar(128) NOT NULL,
	"secret_reference" varchar(255) NOT NULL,
	"encrypted_envelope" text,
	"key_version" varchar(64),
	"driver_mode" "db_driver_mode" DEFAULT 'NEON_HTTP' NOT NULL,
	"schema_version" varchar(64),
	"status" "db_config_status" DEFAULT 'PROVISIONING' NOT NULL,
	"last_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"hostname" varchar(253) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"verification_status" "domain_verification_status" DEFAULT 'PENDING' NOT NULL,
	"ssl_status" "domain_ssl_status" DEFAULT 'PENDING' NOT NULL,
	"status" "domain_status" DEFAULT 'ACTIVE' NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"status" "subscription_status" DEFAULT 'TRIALING' NOT NULL,
	"billing_provider" varchar(64) DEFAULT 'RAZORPAY_PLATFORM_BILLING' NOT NULL,
	"external_subscription_ref" varchar(180),
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"grace_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(64) NOT NULL,
	"display_name" varchar(180) NOT NULL,
	"legal_name" varchar(240),
	"status" "hostel_status" DEFAULT 'PENDING' NOT NULL,
	"neon_project_ref" varchar(128) NOT NULL,
	"r2_storage_prefix" varchar(128) NOT NULL,
	"r2_quota_bytes" bigint DEFAULT 1073741824 NOT NULL,
	"r2_used_bytes" bigint DEFAULT 0 NOT NULL,
	"branding_config" jsonb,
	"activated_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"created_by_platform_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hostels_r2_quota_positive_chk" CHECK ("hostels"."r2_quota_bytes" > 0),
	CONSTRAINT "hostels_r2_used_nonneg_chk" CHECK ("hostels"."r2_used_bytes" >= 0),
	CONSTRAINT "hostels_r2_used_within_quota_chk" CHECK ("hostels"."r2_used_bytes" <= "hostels"."r2_quota_bytes")
);
--> statement-breakpoint
CREATE TABLE "integration_configurations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "integration_scope" NOT NULL,
	"hostel_id" uuid,
	"provider" "integration_provider" NOT NULL,
	"secret_reference" varchar(255) NOT NULL,
	"encrypted_envelope" text,
	"key_version" varchar(64),
	"public_metadata" jsonb,
	"status" "integration_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_configs_scope_hostel_chk" CHECK (("integration_configurations"."scope" = 'GLOBAL' AND "integration_configurations"."hostel_id" IS NULL) OR ("integration_configurations"."scope" = 'HOSTEL' AND "integration_configurations"."hostel_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "platform_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_platform_user_id" uuid,
	"actor_type" "audit_actor_type" NOT NULL,
	"hostel_id" uuid,
	"action" varchar(120) NOT NULL,
	"target_entity" varchar(80) NOT NULL,
	"target_entity_id" varchar(128),
	"request_id" varchar(64),
	"source_ip" varchar(64),
	"user_agent" varchar(512),
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(320) NOT NULL,
	"full_name" varchar(160) NOT NULL,
	"role" "platform_user_role" DEFAULT 'SUPER_MASTER' NOT NULL,
	"password_hash" text,
	"status" "platform_user_status" DEFAULT 'INVITED' NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"billing_cycle" "billing_cycle" DEFAULT 'MONTHLY' NOT NULL,
	"price_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"max_students" integer,
	"storage_quota_bytes" bigint NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_plans_price_nonneg_chk" CHECK ("subscription_plans"."price_paise" >= 0),
	CONSTRAINT "subscription_plans_storage_pos_chk" CHECK ("subscription_plans"."storage_quota_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "database_configurations" ADD CONSTRAINT "database_configurations_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_domains" ADD CONSTRAINT "hostel_domains_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD CONSTRAINT "hostel_subscriptions_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostel_subscriptions" ADD CONSTRAINT "hostel_subscriptions_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hostels" ADD CONSTRAINT "hostels_created_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("created_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_configurations" ADD CONSTRAINT "integration_configurations_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_actor_platform_user_id_platform_users_id_fk" FOREIGN KEY ("actor_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "database_configurations_hostel_uq" ON "database_configurations" USING btree ("hostel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "database_configurations_secret_ref_uq" ON "database_configurations" USING btree ("secret_reference");--> statement-breakpoint
CREATE INDEX "database_configurations_status_idx" ON "database_configurations" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_domains_hostname_uq" ON "hostel_domains" USING btree ("hostname");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_domains_primary_uq" ON "hostel_domains" USING btree ("hostel_id") WHERE "hostel_domains"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "hostel_domains_hostel_id_idx" ON "hostel_domains" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "hostel_domains_resolution_idx" ON "hostel_domains" USING btree ("hostname","status","verification_status");--> statement-breakpoint
CREATE INDEX "hostel_subscriptions_hostel_id_idx" ON "hostel_subscriptions" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "hostel_subscriptions_status_idx" ON "hostel_subscriptions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_subscriptions_active_uq" ON "hostel_subscriptions" USING btree ("hostel_id") WHERE "hostel_subscriptions"."status" IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD');--> statement-breakpoint
CREATE UNIQUE INDEX "hostels_slug_uq" ON "hostels" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "hostels_neon_project_ref_uq" ON "hostels" USING btree ("neon_project_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "hostels_r2_prefix_uq" ON "hostels" USING btree ("r2_storage_prefix");--> statement-breakpoint
CREATE INDEX "hostels_status_idx" ON "hostels" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_configs_secret_ref_uq" ON "integration_configurations" USING btree ("secret_reference");--> statement-breakpoint
CREATE INDEX "integration_configs_hostel_provider_idx" ON "integration_configurations" USING btree ("hostel_id","provider");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_configs_hostel_provider_uq" ON "integration_configurations" USING btree ("hostel_id","provider") WHERE "integration_configurations"."scope" = 'HOSTEL';--> statement-breakpoint
CREATE UNIQUE INDEX "integration_configs_global_provider_uq" ON "integration_configurations" USING btree ("provider") WHERE "integration_configurations"."scope" = 'GLOBAL';--> statement-breakpoint
CREATE INDEX "platform_audit_logs_hostel_created_idx" ON "platform_audit_logs" USING btree ("hostel_id","created_at");--> statement-breakpoint
CREATE INDEX "platform_audit_logs_action_created_idx" ON "platform_audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "platform_audit_logs_actor_created_idx" ON "platform_audit_logs" USING btree ("actor_platform_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_users_email_uq" ON "platform_users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "platform_users_status_idx" ON "platform_users" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_plans_code_uq" ON "subscription_plans" USING btree ("code");