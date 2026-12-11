CREATE TYPE "public"."application_doc_kind" AS ENUM('PHOTO', 'IDENTITY_DOCUMENT', 'SUPPORTING_DOCUMENT');--> statement-breakpoint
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
CREATE INDEX "student_invitations_student_idx" ON "student_invitations" USING btree ("student_id");