CREATE TYPE "public"."database_health_status" AS ENUM('UNCONFIGURED', 'CONNECTING', 'CONNECTED', 'DEGRADED', 'DISCONNECTED', 'DISABLED', 'SCHEMA_MISMATCH');--> statement-breakpoint
CREATE TYPE "public"."database_target_kind" AS ENUM('PLATFORM_CONTROL', 'HOSTEL');--> statement-breakpoint
CREATE TABLE "database_health_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_kind" "database_target_kind" NOT NULL,
	"hostel_id" uuid,
	"database_config_id" uuid,
	"status" "database_health_status" NOT NULL,
	"latency_ms" integer,
	"postgres_version" varchar(120),
	"database_identity" varchar(160),
	"schema_status" varchar(64),
	"error_category" varchar(64),
	"checked_by_platform_user_id" uuid,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "database_health_checks_target_hostel_chk" CHECK (("database_health_checks"."target_kind" = 'PLATFORM_CONTROL' AND "database_health_checks"."hostel_id" IS NULL) OR ("database_health_checks"."target_kind" = 'HOSTEL' AND "database_health_checks"."hostel_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "endpoint_host" varchar(253);--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "region_label" varchar(64);--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "health_status" "database_health_status" DEFAULT 'UNCONFIGURED' NOT NULL;--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "postgres_version" varchar(120);--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "schema_compatibility" varchar(64) DEFAULT 'UNCHECKED' NOT NULL;--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "last_latency_ms" integer;--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "last_successful_check_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "last_failed_check_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "database_configurations" ADD COLUMN "last_error_category" varchar(64);--> statement-breakpoint
ALTER TABLE "hostels" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "database_health_checks" ADD CONSTRAINT "database_health_checks_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "database_health_checks" ADD CONSTRAINT "database_health_checks_database_config_id_database_configurations_id_fk" FOREIGN KEY ("database_config_id") REFERENCES "public"."database_configurations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "database_health_checks" ADD CONSTRAINT "database_health_checks_checked_by_platform_user_id_platform_users_id_fk" FOREIGN KEY ("checked_by_platform_user_id") REFERENCES "public"."platform_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "database_health_checks_target_checked_idx" ON "database_health_checks" USING btree ("target_kind","checked_at");--> statement-breakpoint
CREATE INDEX "database_health_checks_hostel_checked_idx" ON "database_health_checks" USING btree ("hostel_id","checked_at");