# Stage 17F — Student Portal Fees & Receipts Complete UI Redesign Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Target:** Student Portal → Fees & Receipts (`sohail-student-residency` / Hostel-A)  
**Date:** 2026-12-13  
**Status:** Completed and Verified

---

## 1. Existing Architecture Findings

1. **Billing & Gateway Foundation:** `student_fee_records`, `student_payments`, `payment_attempts`, `payment_webhook_events`, and `hostel_payment_gateways` already existed in `worker/src/database/hostel/schema.ts`, along with `TenantPaymentGatewayService` (`payment-gateway.service.ts`) and per-hostel `RAZORPAY_STUDENT_FEES` envelope credentials in Control DB (`worker/src/app.ts`).
2. **Missing Pieces Identified:**
   - `GET /student/fees` existed in `tenant-billing.ts`, but lacked `paymentAttempts`, `cashRequests`, `razorpayEnabled`, and aggregated `summary` metrics.
   - No student-scoped Razorpay order-creation or checkout signature-verification endpoints existed (`/admin/payments/attempts` was admin-only).
   - `controlManagedGatewayResolver` in `worker/src/app.ts` only returned `webhookSecret`, omitting `keyId` and `keySecret` needed for Razorpay Orders API and checkout signature verification.
   - No `student_cash_payment_requests` table or `PENDING_VERIFICATION` → Admin Approve/Reject cash request workflow existed.

---

## 2. UI Changes

Created `src/features/student/student-fees-panel.tsx` and wired it into `src/features/student/student-portal-page.tsx` (`activeModuleId === 'fees'`):

- **Section A — Financial Overview:** 4 live KPI cards (`Total Outstanding`, `Total Paid`, `Pending Requests`, `Next Due Date`).
- **Section B — Current Dues & Invoices:** Multi-invoice list with invoice number, billing period, description, invoiced amount, amount paid, remaining balance, due date, and status badges (`Paid`, `Partially Paid`, `Overdue`, `Pending`, `Waived`). Clicking an unpaid invoice selects it for payment.
- **Section C — Choose Payment Method:**
  - **Option 1: Razorpay UPI:** Displays selected invoice and server-derived outstanding amount, **Pay Now** button loading Razorpay Checkout (`https://checkout.razorpay.com/v1/checkout.js` with UPI instrument focus), and handles success, failure, cancellation, and unconfigured gateway states cleanly.
  - **Option 2: Cash Payment:** **Submit Cash Payment Request** form (invoice selection, outstanding balance, cash amount handed over, date, optional note) creating a `PENDING_VERIFICATION` request without marking the invoice paid.
- **Section D — Payment History:** Unified chronological ledger across captured payments, online attempts, and cash requests (`SUCCESSFUL`, `PENDING`, `FAILED`, `PENDING_VERIFICATION`, `REJECTED`).
- **Section E — Verified Payment Receipts:** Lists only `CAPTURED` payments (never unverified cash requests or failed transactions) with a printable / PDF-saveable **Official Payment Receipt** modal (`window.print()`).

---

## 3. Backend, Razorpay & Cash Payment Workflow

- **`worker/src/app.ts`:** Updated `controlManagedGatewayResolver` to also return `keyId` and `keySecret` from `RAZORPAY_STUDENT_FEES` decrypted envelopes (secrets never leave the Worker).
- **`worker/src/modules/billing/payment-gateway.service.ts`:**
  - Added `isRazorpayEnabled()`, `createStudentRazorpayOrder(...)` (validates student ownership, computes outstanding balance server-side, calls Razorpay `https://api.razorpay.com/v1/orders`, returns public `keyId` + `orderId`), and `verifyStudentRazorpayPayment(...)` (verifies `HMAC-SHA256(keySecret, "${orderId}|${paymentId}")`, deduplicates by `gatewayPaymentId`, captures `student_payments`, updates `student_fee_records`, and writes audit log).
  - Enhanced `processVerifiedWebhook` to parse both standard Razorpay webhook payloads (`payload.payment.entity.*`) and existing internal test payloads.
- **`worker/src/modules/billing/billing.service.ts` & `billing.repository.ts`:**
  - Enhanced `getStudentFinancialPortalSummary(userId)` with `paymentAttempts`, `cashRequests`, and `summary`.
  - Added `submitStudentCashPaymentRequest`, `listAdminCashPaymentRequests`, and `reviewStudentCashPaymentRequest`.
  - Added `42P01` undefined-table fallback in `listCashPaymentRequests` so pre-0011 tenant databases do not fail before migration `0011` is applied.
- **`worker/src/modules/routes/tenant-billing.ts`:**
  - Updated `GET /student/fees` and added `POST /student/fees/razorpay/order`, `POST /student/fees/razorpay/verify`, `POST /student/fees/cash-requests`, `GET /admin/payments/cash-requests`, and `POST /admin/payments/cash-requests/:requestId/review`.

---

## 4. Admin Integration Status

- Integrated **Pending Student Cash Payment Requests** into **Hostel Admin Portal → Finance → Student Income** (`src/features/hostel-admin/finance/student-income-tab.tsx` and `src/lib/hostel-billing-api.ts`).
- Authorized Hostel Admins can review the student, invoice, amount, date, and note, then either **Confirm & Approve Cash** (which records a `CASH` `student_payments` row and credits the hostel Cash ledger account) or **Reject** with an optional rejection reason.

---

## 5. Database Changes

- Added additive migration `0011_student_cash_payment_requests`:
  - `worker/drizzle/hostel/migrations/0011_student_cash_payment_requests.sql`
  - `worker/src/database/hostel/schema.ts` (`studentCashPaymentRequests`)
  - `worker/src/database/hostel/migrations.ts` (`HOSTEL_MIGRATIONS` idx `11`)
- **Note:** Migration `0011` has **not** been executed against live Hostel-A Neon yet.

---

## 6. Files Modified & Created

- `worker/drizzle/hostel/migrations/0011_student_cash_payment_requests.sql` (created)
- `worker/src/database/hostel/schema.ts`
- `worker/src/database/hostel/migrations.ts`
- `worker/src/app.ts`
- `worker/src/modules/billing/billing.repository.ts`
- `worker/src/modules/billing/billing.service.ts`
- `worker/src/modules/billing/payment-gateway.service.ts`
- `worker/src/modules/routes/tenant-billing.ts`
- `src/lib/admissions-api.ts`
- `src/lib/hostel-billing-api.ts`
- `src/features/student/student-fees-panel.tsx` (created)
- `src/features/student/student-portal-page.tsx`
- `src/features/hostel-admin/finance/student-income-tab.tsx`
- `worker/tests/migration-health-07.test.ts`
- `worker/tests/student-fees-receipts-17f.test.ts` (created)

---

## 7. Verification Results

- `npm run typecheck`: **Passed** (`tsc -b --pretty false`, exit code 0)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit` + `tsconfig.tooling.json`, exit code 0)
- `npm run build`: **Passed** (`vite build`, 1710 modules transformed, exit code 0)
- `npm run worker:test`: **Passed** — **49 test files passed (49), 188 tests passed (188)**
  - Includes `worker/tests/student-fees-receipts-17f.test.ts` covering financial overview & student isolation, cash request validation/duplicate prevention/rejection/admin approval, Razorpay order ownership & HMAC-SHA256 signature verification, webhook deduplication, and Student/Admin UI assertions.

---

## 8. Remaining Work & Deployment Requirements

1. **Apply Migration `0011_student_cash_payment_requests`:** Create a fresh Neon snapshot and apply migration `0011` to Hostel-A (`sohail-student-residency`) before using the Cash Payment Request workflow in live/staging databases.
2. **Razorpay Credentials & Webhook URL:** Ensure `RAZORPAY_STUDENT_FEES` credentials (`keyId`, `keySecret`, `webhookSecret`) are configured for the hostel via Super Master Integrations, and point Razorpay webhooks to `POST /api/tenant/webhooks/payment/RAZORPAY` (or `/api/dev/hostels/:slug/webhooks/payment/RAZORPAY` locally).
