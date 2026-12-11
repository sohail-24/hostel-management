# Stage 04 — Hostel Fee Management & Flexible Pro-Rata Billing Verification Report

## 1. Inspected Existing Architecture
- Preserved the dual-plane Neon architecture: **Platform Control DB** (`worker/src/database/control/schema.ts`) holds global hostel registry, domains, database references, and Super Master governance; all tenant operational, fee, gateway, notification, and audit data live exclusively inside each hostel's independent Neon PostgreSQL database (`worker/src/database/hostel/schema.ts`).
- Extended the existing 14-table hostel schema additively without replacing existing tables (`rooms`, `beds`, `student_profiles`, `fee_structures`, `student_fee_records`, `student_payments`).

## 2. Drizzle Schema & Migration Changes (`worker/src/database/hostel/`)
- Updated [schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/hostel/schema.ts) and [relations.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/hostel/relations.ts), generated [0002_fine_harry_osborn.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/hostel/migrations/0002_fine_harry_osborn.sql), embedded `MIGRATION_0002_SQL` in [migrations.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/hostel/migrations.ts), and registered all 30 expected tables in [health.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/databases/health.service.ts).
- Added 15 PostgreSQL enums (`billing_cycle`, `pricing_scope`, `allocation_event_type`, `invoice_line_kind`, `ledger_direction`, `adjustment_type`, `adjustment_mode`, `pro_rata_status`, `payment_gateway_provider`, `payment_gateway_mode`, `payment_attempt_status`, `refund_status`, `notification_event_type`, `notification_channel`, `notification_delivery_status`).
- Extended `rooms` (`building_id`) and `student_fee_records` (`fee_plan_id`, `invoice_number`, `billing_cycle`, `period_start`, `period_end`, `currency`, `subtotal_paise`, `discount_paise`, `late_fee_paise`, `credit_paise`, `idempotency_key`, `created_by_user_id`).
- Added 16 tables: `buildings`, `fee_plans`, `accommodation_pricing_rules`, `student_bed_allocations`, `student_fee_assignments`, `student_fee_overrides`, `invoice_line_items`, `pro_rata_calculations`, `billing_adjustments`, `hostel_payment_gateways`, `payment_attempts`, `payment_refunds`, `payment_webhook_events`, `hostel_notification_templates`, `hostel_notification_logs`, and `financial_audit_logs`.

## 3. Billing Cycles, Capacity-Decoupled Pricing & Overrides
- Supports `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`, and `ANNUAL` billing cycles (`BillingCycle`) with optional default discounts, late fees, and grace period days.
- Effective-dated `accommodation_pricing_rules` resolve in strict specificity order (`BED` → `ROOM` → `ROOM_TYPE` → `BUILDING` → `HOSTEL_DEFAULT`), strictly decoupled from physical `rooms.capacity` and occupancy.
- Individual `student_fee_overrides` preserve `originalStandardAmountPaise`, record `adjustedAmountPaise`, enforce a mandatory `reason`, track `effectiveFrom`/`effectiveTo`, chain history via `previousOverrideId`, and never overwrite standard fee plans or pricing rules.

## 4. Pro-Rata Engine & Allocation Transitions (`worker/src/modules/billing/proration.ts`)
- Deterministic integer paise calculations using UTC calendar day boundaries (`ACTUAL_DAYS`), leap-year aware (`isLeapYear`, Feb 28 vs Feb 29, 365 vs 366 days), and bounded strictly inside the student's residency window (`checkInDate`..`checkOutDate`).
- Supports all 5 transition events (`ADMISSION`, `ROOM_CHANGE`, `BED_CHANGE`, `BUILDING_TRANSFER`, `CHECKOUT`) with a two-step Admin workflow (`PREVIEWED` breakdown generated on transition → Admin confirms via `POST /admin/pro-rata/:proRataId/confirm` to post a separate `PRO_RATA_CHARGE` / `PRO_RATA_CREDIT` line item without silently altering the original base line).

## 5. Manual Adjustments, Duplicate Guard & Financial Immutability
- Supports `ADDITIONAL_CHARGE`, `DISCOUNT`, `CREDIT_ADJUSTMENT`, `BILLING_CORRECTION`, and `TRANSFER_CHECKOUT_ADJUSTMENT` via `POST /admin/adjustments`, enforcing a non-empty `reason`, recording `previousOutstandingPaise` / `newOutstandingPaise`, and writing immutable `financial_audit_logs`.
- Prevents duplicate billing across both `AUTOMATIC` and `MANUAL` workflows via `idempotency_key` checks and `relatedAllocationId` / `proRataCalculationId` collision guards (`409` on duplicate adjustment/post; idempotent replay on allocation `idempotencyKey`).
- Captured payments in `student_payments` remain immutable; partial or full refunds create separate `payment_refunds` records bounded by total captured amount.

## 6. Per-Hostel Payment Gateway Security & Webhooks (`worker/src/modules/billing/payment-gateway.service.ts`)
- Each Hostel Admin stores isolated payment gateway credentials (`RAZORPAY`, `STRIPE`, `MANUAL_OFFLINE`) in `hostel_payment_gateways`, encrypted with AES-256-GCM envelope encryption bound to `HOSTEL/<tenantId>/PAYMENT_GATEWAY_CREDENTIALS` (`v1`).
- Secrets are never echoed back in API responses (`keyIdMasked` only).
- `POST /admin/payments/confirm-redirect` explicitly rejects browser redirect confirmation (`403`).
- Payment success is confirmed exclusively by server-side webhook (`POST /webhooks/payment/:provider`) verified via constant-time HMAC-SHA256 signature validation (`401` on invalid/missing signature) with replay deduplication stored in `payment_webhook_events`.

## 7. Notifications & Idempotent Delivery (`worker/src/modules/billing/notification.service.ts`)
- Customizable per-hostel templates & channel toggles (`EMAIL`, `IN_APP`, `SMS`, `WHATSAPP`) for `INVOICE_GENERATED`, `UPCOMING_DUE_DATE`, `OVERDUE_PAYMENT`, `PAYMENT_SUCCEEDED`, `PAYMENT_FAILED`, and `REFUND_OR_CREDIT`.
- Delivery attempts in `hostel_notification_logs` deduplicate on deterministic `idempotency_key` values to avoid duplicate reminders across retries/sweeps.

## 8. API & Frontend Admin Workspace (`src/features/hostel-admin/`)
- Mounted tenant billing & webhook endpoints in [tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts) under both `/api/tenant` and `/api/dev/hostels/:hostelSlug`.
- Built typed client [hostel-billing-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/hostel-billing-api.ts) and replaced the Admin placeholder view in [admin-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/admin-portal-page.tsx) with modular screens:
  - [overview-reports-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/overview-reports-panel.tsx)
  - [accommodations-pricing-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/accommodations-pricing-panel.tsx)
  - [students-transitions-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/students-transitions-panel.tsx)
  - [invoices-audit-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/invoices-audit-panel.tsx)
  - [gateways-notifications-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/gateways-notifications-panel.tsx)

## 9. Verification Commands & Results
- `npm run typecheck`: passed
- `npm run build`: passed (`vite build`, 1639 modules transformed)
- `npm run worker:typecheck`: passed (`tsc --noEmit` & `tsconfig.tooling.json`)
- `npm run worker:test`: **20 test files passed (20)**, **70 tests passed (70)**, including [billing-proration-04.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/billing-proration-04.test.ts) (4 tests covering UTC boundaries/leap years, all 5 transitions + pro-rata math + capacity decoupling + overrides + duplicate blocking + AES-256-GCM gateways + HMAC webhooks + redirect rejection + notification deduping + cross-tenant isolation + RBAC) and updated [hostel-onboarding-03c2.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/hostel-onboarding-03c2.test.ts) (`0002_fine_harry_osborn`).
- Existing live Neon tenant databases (such as `sohail-student-residency`) must run the `POST /api/platform/hostels/:hostelId/database/migrate` action before live Neon usage so migration `0002_fine_harry_osborn` is applied to their independent database.
