ALTER TABLE "hostel_subscriptions" ADD COLUMN "feature_levels_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "subscription_plan_entitlements" ADD COLUMN "feature_level" varchar(32);--> statement-breakpoint
ALTER TABLE "subscription_plan_versions" ADD COLUMN "subtitle" varchar(180);--> statement-breakpoint
ALTER TABLE "subscription_plan_versions" ADD COLUMN "recommended_label" varchar(48);--> statement-breakpoint
ALTER TABLE "subscription_plan_versions" ADD COLUMN "feature_levels_json" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plan_versions" ADD COLUMN "policy_config_json" jsonb;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "subtitle" varchar(180);--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "recommended_label" varchar(48);--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "is_recommended" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "custom_start_policy" varchar(32) DEFAULT 'IMMEDIATE' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "renewal_policy" varchar(32) DEFAULT 'AUTO_REMINDER' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "upgrade_eligible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "downgrade_eligible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "accept_new_subscriptions" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "accept_upgrade_requests" boolean DEFAULT true NOT NULL;