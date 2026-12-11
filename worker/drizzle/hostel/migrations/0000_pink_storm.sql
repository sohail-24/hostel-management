CREATE TYPE "public"."admission_status" AS ENUM('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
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
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"attendance_date" date NOT NULL,
	"status" "attendance_status" NOT NULL,
	"marked_by_user_id" uuid,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "beds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"bed_code" varchar(32) NOT NULL,
	"assigned_student_id" uuid,
	"status" "bed_status" DEFAULT 'VACANT' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "complaints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"room_id" uuid,
	"category" varchar(64) NOT NULL,
	"title" varchar(180) NOT NULL,
	"description" text NOT NULL,
	"priority" "complaint_priority" DEFAULT 'MEDIUM' NOT NULL,
	"status" "complaint_status" DEFAULT 'OPEN' NOT NULL,
	"assigned_to_user_id" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_structures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(140) NOT NULL,
	"description" text,
	"frequency" "fee_frequency" DEFAULT 'MONTHLY' NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_structures_amount_nonneg_chk" CHECK ("fee_structures"."amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "hostel_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_user_id" uuid NOT NULL,
	"role" "hostel_user_role" NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"csrf_token_hash" varchar(128) NOT NULL,
	"bound_domain" varchar(253) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_name" varchar(180) NOT NULL,
	"tagline" varchar(240),
	"contact_email" varchar(320),
	"contact_phone" varchar(32),
	"address_line1" varchar(240),
	"city" varchar(120),
	"state" varchar(120),
	"postal_code" varchar(24),
	"country" varchar(80) DEFAULT 'IN' NOT NULL,
	"logo_object_key" varchar(512),
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"timezone" varchar(64) DEFAULT 'Asia/Kolkata' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostel_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(320) NOT NULL,
	"phone" varchar(32),
	"full_name" varchar(160) NOT NULL,
	"role" "hostel_user_role" NOT NULL,
	"password_hash" text,
	"password_algo" varchar(32),
	"must_reset_password" boolean DEFAULT false NOT NULL,
	"status" "hostel_user_status" DEFAULT 'INVITED' NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(180) NOT NULL,
	"body" text NOT NULL,
	"audience" "notice_audience" DEFAULT 'ALL' NOT NULL,
	"is_pinned" boolean DEFAULT false NOT NULL,
	"published_by_user_id" uuid,
	"published_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"status" "notice_status" DEFAULT 'DRAFT' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_number" varchar(32) NOT NULL,
	"block_name" varchar(64) DEFAULT 'MAIN' NOT NULL,
	"floor_label" varchar(32),
	"capacity" integer NOT NULL,
	"room_type" varchar(64) DEFAULT 'SHARED' NOT NULL,
	"status" "room_status" DEFAULT 'AVAILABLE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_capacity_positive_chk" CHECK ("rooms"."capacity" > 0)
);
--> statement-breakpoint
CREATE TABLE "student_admissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"academic_term" varchar(64),
	"requested_room_type" varchar(64),
	"assigned_bed_id" uuid,
	"document_object_key" varchar(512),
	"status" "admission_status" DEFAULT 'DRAFT' NOT NULL,
	"reviewed_by_user_id" uuid,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_fee_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"fee_structure_id" uuid,
	"billing_period_label" varchar(64) NOT NULL,
	"amount_due_paise" integer NOT NULL,
	"amount_paid_paise" integer DEFAULT 0 NOT NULL,
	"due_date" date NOT NULL,
	"status" "fee_record_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_fee_records_due_nonneg_chk" CHECK ("student_fee_records"."amount_due_paise" >= 0),
	CONSTRAINT "student_fee_records_paid_nonneg_chk" CHECK ("student_fee_records"."amount_paid_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "student_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fee_record_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(8) DEFAULT 'INR' NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"gateway_order_id" varchar(128),
	"gateway_payment_id" varchar(128),
	"receipt_object_key" varchar(512),
	"status" "payment_status" DEFAULT 'INITIATED' NOT NULL,
	"paid_at" timestamp with time zone,
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_payments_amount_positive_chk" CHECK ("student_payments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "student_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"expected_role" "hostel_user_role" DEFAULT 'STUDENT' NOT NULL,
	"student_code" varchar(64) NOT NULL,
	"date_of_birth" date,
	"gender" varchar(32),
	"guardian_name" varchar(160),
	"guardian_phone" varchar(32),
	"emergency_contact" varchar(32),
	"photo_object_key" varchar(512),
	"residency_status" "student_residency_status" DEFAULT 'APPLICANT' NOT NULL,
	"check_in_date" date,
	"check_out_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_profiles_role_student_chk" CHECK ("student_profiles"."expected_role" = 'STUDENT')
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
CREATE INDEX "student_profiles_residency_status_idx" ON "student_profiles" USING btree ("residency_status");