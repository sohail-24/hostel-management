# Database Schema Design — Platform Control & Individual Hostels

**Document Status:** Stage 02B Drizzle ORM Definitions  
**Database Engine:** Neon PostgreSQL  
**ORM:** Drizzle ORM (`drizzle-orm/pg-core`)  
**Isolation Model:** Option B — Independent Neon PostgreSQL Project per Hostel + Separate Platform Control Project  

---

## 1. Strict Schema Separation

The backend maintains two completely independent Drizzle schemas and Drizzle Kit configurations:
1. **Platform Control Database:** [worker/src/database/control/schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts) + [worker/drizzle/control/drizzle.config.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/drizzle.config.ts)
2. **Individual Hostel Database (Reusable Template):** [worker/src/database/hostel/schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/hostel/schema.ts) + [worker/drizzle/hostel/drizzle.config.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/hostel/drizzle.config.ts)

These schemas are never merged into one database or queried together.

---

## 2. Platform Control Database (8 Tables)

Stores platform governance metadata only. Contains **zero** hostel student PII or operational hostel records.

| Table | Purpose | Key Constraints & Security Notes |
| :--- | :--- | :--- |
| `platform_users` | Super Master accounts for Control Plane access | UUID PK; unique `email`; `role = 'SUPER_MASTER'`; nullable `password_hash` (never plaintext); status index |
| `hostels` | Canonical tenant registry (1 row per independent Neon project) | UUID PK; unique `slug`, `neon_project_ref`, `r2_storage_prefix`; lifecycle `status` (`PENDING`, `ACTIVE`, `SUSPENDED`, `ARCHIVED`); positive `r2_quota_bytes` check |
| `hostel_domains` | Authoritative custom domain mappings (e.g., `www.hostela.com`) | UUID PK; FK `hostel_id -> hostels.id` (cascade); unique `hostname`; `verification_status`, `ssl_status`, `status`; composite resolution index |
| `database_configurations` | Neon project metadata & opaque secret references per hostel | UUID PK; unique FK `hostel_id -> hostels.id` (cascade); unique `secret_reference`; optional `encrypted_envelope` & `key_version`; **never stores plaintext connection URLs** |
| `integration_configurations` | Global & per-hostel integration secret references | UUID PK; `scope` (`GLOBAL` / `HOSTEL`); CHECK constraint enforcing `hostel_id IS NULL` for `GLOBAL` and `NOT NULL` for `HOSTEL`; partial unique indexes per scope+provider; unique `secret_reference` |
| `subscription_plans` | SaaS B2B billing tiers | UUID PK; unique `code`; non-negative `price_paise` check; positive `storage_quota_bytes` check |
| `hostel_subscriptions` | Hostel SaaS subscription lifecycle (logically separate from student fees) | UUID PK; FKs `hostel_id -> hostels.id` (cascade), `plan_id -> subscription_plans.id` (restrict); `status`, period timestamps, `grace_until` |
| `platform_audit_logs` | Append-only Control Plane & security event logs | UUID PK; nullable FKs to `platform_users` & `hostels` (`set null`); `actor_type`, `action`, `request_id`, `source_ip`, sanitized `metadata` |

---

## 3. Individual Hostel Database (12 Tables)

Reusable across every hostel's dedicated Neon PostgreSQL project. Because the entire Neon project belongs to one hostel, tables do not require a shared-database `tenant_id` discriminator.

| Table | Purpose | Key Constraints & Relationships |
| :--- | :--- | :--- |
| `hostel_settings` | Hostel operational profile, address, currency, timezone, R2 logo key | UUID PK; timestamps |
| `hostel_users` | Tenant-scoped accounts (`HOSTEL_ADMIN` and `STUDENT`) | UUID PK; unique `email`; composite unique `(id, role)` for strict role FK enforcement; `password_hash` (never plaintext) |
| `student_profiles` | Student residency profile (1:1 with `STUDENT` user) | UUID PK; unique `user_id`; unique `student_code`; `expected_role = 'STUDENT'` CHECK + composite FK `(user_id, expected_role) -> hostel_users(id, role)` preventing `HOSTEL_ADMIN` linkage |
| `rooms` | Physical rooms per block/floor | UUID PK; unique `(block_name, room_number)`; CHECK `capacity > 0`; `status` |
| `beds` | Bed units inside rooms | UUID PK; FK `room_id -> rooms.id` (cascade); unique `(room_id, bed_code)`; unique `assigned_student_id -> student_profiles.id` (`set null`) preventing double-bed assignment |
| `student_admissions` | Admission workflow & R2 admission document references | UUID PK; FKs `student_id -> student_profiles.id`, `assigned_bed_id -> beds.id`, `reviewed_by_user_id -> hostel_users.id` |
| `attendance_records` | Daily attendance tracking | UUID PK; FKs `student_id -> student_profiles.id`, `marked_by_user_id -> hostel_users.id`; unique `(student_id, attendance_date)` |
| `fee_structures` | Fee plan templates (minor units in `amount_paise`) | UUID PK; CHECK `amount_paise >= 0` |
| `student_fee_records` | Individual student fee invoices/dues | UUID PK; FKs `student_id -> student_profiles.id`, `fee_structure_id -> fee_structures.id`; non-negative due/paid checks |
| `student_payments` | B2C student fee payments (logically separate from B2B platform billing) | UUID PK; FKs `fee_record_id -> student_fee_records.id` (restrict), `student_id -> student_profiles.id` (restrict); unique `gateway_payment_id` for idempotent Razorpay webhooks; CHECK `amount_paise > 0` |
| `complaints` | Student support & maintenance tickets | UUID PK; FKs `student_id -> student_profiles.id`, `room_id -> rooms.id`, `assigned_to_user_id -> hostel_users.id` |
| `notices` | Hostel announcements & circulars | UUID PK; FK `published_by_user_id -> hostel_users.id`; `audience`, `status`, `is_pinned` |

---

## 4. Important Integrity Notes

- **Student Account ↔ Student Profile Invariant:** PostgreSQL composite foreign key `student_profiles_user_student_fk` ensures a `student_profiles` row can only reference a `hostel_users` row with `role = 'STUDENT'`. In Stage 03+ onboarding/auth services, creating a `STUDENT` user and its `student_profiles` row must execute inside a single database transaction (optionally reinforced by a PostgreSQL `DEFERRABLE` constraint trigger if desired during Stage 03).
- **Migrations:** Separate Drizzle migration histories (`worker/drizzle/control/migrations` and `worker/drizzle/hostel/migrations`) allow rolling out schema updates across N independent Neon projects without affecting the Platform Control Database.
