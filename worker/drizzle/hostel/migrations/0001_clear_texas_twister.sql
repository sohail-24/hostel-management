CREATE TABLE "hostel_auth_rate_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bucket_key" varchar(255) NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"first_failed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_failed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hostel_auth_rate_limits_failure_count_nonneg_chk" CHECK ("hostel_auth_rate_limits"."failure_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "hostel_auth_rate_limits_bucket_key_uq" ON "hostel_auth_rate_limits" USING btree ("bucket_key");--> statement-breakpoint
CREATE INDEX "hostel_auth_rate_limits_locked_until_idx" ON "hostel_auth_rate_limits" USING btree ("locked_until");