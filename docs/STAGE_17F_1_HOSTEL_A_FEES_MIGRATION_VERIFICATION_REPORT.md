# Stage 17F.1 — Hostel-A Fees Database Migration & Verification Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Target Tenant:** `sohail-student-residency` (Hostel-A)  
**Date:** 2026-12-13  
**Status:** Investigation & Code Fix Complete — Migration `0011` Paused Pending Fresh Neon Snapshot Confirmation

---

## 1. Root Cause Analysis

1. **Why `GET /student/fees` returned `503 TENANT_SCHEMA_OUTDATED`:**
   - Stage 17F added `0011_student_cash_payment_requests` (`student_cash_payment_requests` table), which has not yet been applied to the live Hostel-A Neon database (`appliedCount = 11`, covering `0000`–`0010` only).
   - Although `DrizzleBillingRepository.listCashPaymentRequests()` had a `try/catch` for PostgreSQL error code `42P01`, Drizzle + `neon-http` wraps `NeonDbError` inside `error.cause` (`err.code` is `undefined`, while `err.cause.code === '42P01'`).
   - As a result, `42P01` propagated to `DatabaseConnectionManager.withHostelDatabase` (`worker/src/database/connection-manager.ts:149`), whose `isSchemaOutdatedError()` helper *does* walk `error.cause` and threw `503 TENANT_SCHEMA_OUTDATED`.
   - **Code Fix Applied:** Updated `listCashPaymentRequests()` in `worker/src/modules/billing/billing.repository.ts` to walk `error.cause` up to depth 5 when checking for `42P01`, so `GET /student/fees` no longer crashes with 503 even on pre-0011 tenant DBs.

2. **Why `403 FORBIDDEN_ROLE` occurred (Task 5 — Session Isolation):**
   - Verified in `worker/src/middleware/auth-session.ts:90` and `worker/src/modules/routes/tenant.ts:94`.
   - `requireStudentSession` strictly permits `STUDENT` role only, while `adminGuard` permits `HOSTEL_ADMIN` / `STAFF` roles only.
   - Because browser cookies are shared per origin (`localhost:5173`), opening `/student` in the same browser session while logged in as a Hostel Admin sends the Admin session cookie to `/student/fees` / `/student/portal` and triggers `403 FORBIDDEN_ROLE`.
   - This is the intended security boundary; no authentication or role restrictions were weakened.

---

## 2. Existing Database Identity Verification (Read-Only)

- **Hostel Slug:** `sohail-student-residency`
- **Hostel ID:** `b7719c4e-6c9d-43ce-bbb8-d63c1149912e`
- **Neon Project ID:** `ep-dawn-feather-bis3lv85`
- **Database Name:** `neondb` (single shared tenant database for both Hostel Admin and Student Portal)
- **Existing Live Record Counts:**
  - `student_profiles`: `5`
  - `student_fee_records` (invoices): `5`
  - `student_payments`: `1`
  - `hostel_users`: `6`
  - `student_cash_payment_requests` table exists: `false`

---

## 3. Pending Migrations & Backup / Snapshot Status (Blocker)

- **Applied in Hostel-A (`drizzle.__drizzle_migrations`):** `0000` through `0010_admission_advance_payments` (11 migrations).
- **Pending Migration Identified:** `0011_student_cash_payment_requests` (100% additive: `CREATE TABLE IF NOT EXISTS "student_cash_payment_requests"`, foreign keys with `ON DELETE restrict` / `set null`, `CREATE INDEX IF NOT EXISTS`).
- **Backup / Snapshot Blocker:** `NEON_API_KEY` is not present in `worker/.dev.vars`, and the existing `student_profiles` (`5`) and `student_fee_records` (`5`) counts indicate writes occurred after the earlier snapshot (`2026-12-13 13:54:38 UTC`). Per Task 2 safety rules, migration `0011` was **not** executed against Hostel-A until a fresh Neon snapshot is confirmed by the user.

---

## 4. Verification Results

- `npm run typecheck`: **Passed** (`tsc -b --pretty false`, exit code 0)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit` + `tsconfig.tooling.json`, exit code 0)
- `npm run build`: **Passed** (`vite build`, 1710 modules transformed, exit code 0)
- `npm run worker:test`: **Passed** — **49 test files passed (49), 188 tests passed (188)**

---

## 5. Next Step & Remaining Razorpay Requirements

1. **Create a fresh Neon snapshot** for Hostel-A (`ep-dawn-feather-bis3lv85` → `production`) in the Neon Console and confirm, so we can apply `0011_student_cash_payment_requests` to `neondb` and run Tasks 3 & 4 live end-to-end verification (Admin invoice creation → Student cash request → Admin approval → Cash ledger & receipt).
2. **Razorpay UPI:** Configure per-hostel `RAZORPAY_STUDENT_FEES` (`keyId`, `keySecret`, `webhookSecret`) via Super Master Integrations when ready for live/test UPI Checkout.
