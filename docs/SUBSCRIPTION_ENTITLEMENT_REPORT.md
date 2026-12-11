# Hostel Management SaaS — Platform Subscription & Entitlement Management Report

**Milestone:** Stage 05 — Dynamic Platform Subscription Plans, Versioned Entitlements, Capacity Limits, Grace Periods & Super Master Billing Ownership

## 1. Architecture Overview

The Platform Subscription & Entitlement system spans the dual-plane Neon PostgreSQL architecture while preserving strict separation between platform billing and student fee billing:

- **Control Plane (`Neon Control DB`)**: Stores dynamic subscription plans (`subscription_plans`), immutable version snapshots (`subscription_plan_versions`), per-version feature toggles (`subscription_plan_entitlements`), hostel subscription state (`hostel_subscriptions`), upgrade/renewal requests (`subscription_requests`), verified B2B subscription payments (`subscription_payments`), replay-safe webhook deliveries (`subscription_payment_webhooks`), renewal ledger entries (`subscription_renewals`), audit trail (`subscription_audit_logs`), and encrypted platform-level gateway credentials (`RAZORPAY_PLATFORM_BILLING` in `integration_configurations`).
- **Tenant Plane (`Independent Neon Hostel DB`)**: Remains strictly isolated per hostel for operational resources (`buildings`, `hostel_users`, `rooms`, `beds`, `fee_plans`, `invoices`, `payments`). When enforcing capacity or feature access, the tenant routes resolve `TenantEntitlementSnapshot` from Control DB via `PlatformSubscriptionService.getTenantEntitlementSnapshot(hostelId)` and verify live counts in the hostel database inside a per-tenant async mutex (`runWithTenantCapacityLock`).

## 2. Database Schema & Migrations Applied

- **Control Schema**: Updated [schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts) and [relations.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/relations.ts).
- **Control Migration**: Generated and applied `0007_boring_mad_thinker` ([0007_boring_mad_thinker.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0007_boring_mad_thinker.sql)) against the live Neon Control Database.
- **Health & Verification Parity**: Updated `EXPECTED_CONTROL_TABLES` in [health.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/databases/health.service.ts) and [verify-control-db.mjs](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/scripts/verify-control-db.mjs) to check all 18 Control DB tables.
- **Tenant Schema**: Zero breaking schema changes required; tenant counting uses existing `buildings` and `hostel_users` (`role = 'STUDENT' AND status = 'ACTIVE'`) columns cleanly.

### Control DB Table Summary (18 Total, 7 Newly Added + 2 Extended)

1. `subscription_plans` (extended with `duration_value`, `duration_unit`, `default_grace_period_days`, `lifecycle_status`, `current_version`, `display_order`, `is_system_seeded`)
2. `subscription_plan_versions` (immutable version snapshots of pricing, limits, and duration)
3. `subscription_plan_entitlements` (per-version boolean `is_enabled` flags across the 13 feature keys)
4. `hostel_subscriptions` (extended with `plan_version_id`, `duration_value`, `duration_unit`, `agreed_price_paise`, `grace_period_days`, `grace_ends_at`, `suspended_at`, `restriction_mode`, `version_locked`, `last_payment_id`)
5. `subscription_requests` (`PENDING -> APPROVED -> PAYMENT_PENDING -> PAYMENT_VERIFIED -> ACTIVATED | REJECTED | CANCELLED`)
6. `subscription_payments` (B2B SaaS payment records isolated from tenant student `payments`)
7. `subscription_payment_webhooks` (idempotency via `provider_event_id` unique index + `payload_sha256`)
8. `subscription_renewals` (`ASSIGNED`, `UPGRADED`, `DOWNGRADED`, `RENEWED`, `EXPIRED_TO_GRACE`, `SUSPENDED`, `RESTORED`, `VERSION_MIGRATED`)
9. `subscription_audit_logs` (`actor_type`: `SUPER_MASTER | HOSTEL_ADMIN | SYSTEM | WEBHOOK`)

## 3. Centralized Entitlement Registry & Versioning

- **Centralized Feature Registry**: Defined in [entitlements.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/entitlements.ts) covering all 13 feature keys:
  - `STUDENT_MANAGEMENT`, `BUILDING_MANAGEMENT`, `ROOMS_AND_BEDS`, `ADMISSIONS`, `ATTENDANCE`, `COMPLAINTS_AND_MAINTENANCE`, `NOTICES`, `FEE_MANAGEMENT`, `INVOICES_AND_PAYMENTS`, `FINANCIAL_REPORTS`, `ADVANCED_ANALYTICS`, `NOTIFICATIONS`, `ADDITIONAL_INTEGRATIONS`
- **Default Dynamic Plans Seeded Idempotently**:
  - `BASIC`: `maxBuildings = 1`, `maxStudents = 30`, default core/operations + financial suite enabled (`ADDITIONAL_INTEGRATIONS` disabled by default), `1` month, `₹2,499` (`249900` paise).
  - `ADVANCED`: `maxBuildings = 2`, `maxStudents = 60`, all 13 features enabled including `ADDITIONAL_INTEGRATIONS`, `1` month, `₹4,999` (`499900` paise).
  - Both plans are ordinary database records — Super Master can edit price, duration, limits, or feature flags (which publishes an immutable `v2`, `v3`, ... snapshot), or set lifecycle to `INACTIVE`/`ARCHIVED`. Existing subscribers stay pinned to their subscribed `planVersionId` (`versionLocked = true`) until renewed or explicitly migrated.

## 4. Subscription Lifecycle, Expiry, Grace Period & Enforcement

Implemented in [subscription.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.service.ts) and [subscription.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.repository.ts):

- **State Transitions Evaluated on Read**:
  - Within `currentPeriodEnd` -> `ACTIVE`, `restrictionMode = 'NONE'`.
  - Past `currentPeriodEnd` within `graceEndsAt` -> `GRACE_PERIOD`, `restrictionMode = 'GRACE_LOCK_NEW_CAPACITY'` (read/collections allowed; new buildings and new active students/reactivations blocked with `403 SUBSCRIPTION_GRACE_CAPACITY_LOCKED`).
  - Past `graceEndsAt` -> `SUSPENDED`, `restrictionMode = 'SUSPENDED'` (all entitlement-protected creation/operational mutations blocked with `403 SUBSCRIPTION_SUSPENDED`).
- **Custom Durations**: Supports `DAYS`, `MONTHS`, `YEARS`, and `CUSTOM` (`customStartDate` + `customEndDate`) during assignment, renewal, and upgrade review.

## 5. Backend Capacity & Feature Enforcement

Wired in [billing.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.repository.ts) and [billing.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.service.ts):

- **Buildings Count**: Enforces exact limit against `COUNT(*) FROM buildings` under `runWithTenantCapacityLock(hostelId, 'BUILDINGS', ...)` plus post-insert verification guard (rollbacks/deletes newly inserted building row if concurrent limit overflow detected, returning `403 BUILDING_LIMIT_REACHED`).
- **Active Student Accounts Count**: Enforces exact limit against `COUNT(*) FROM hostel_users WHERE role = 'STUDENT' AND status = 'ACTIVE'` under `runWithTenantCapacityLock(hostelId, 'ACTIVE_STUDENTS', ...)`:
  - Creating pending `INVITED` applicant accounts without `activateAccount` does **not** consume an active student slot.
  - Checking out a student keeps their `ACTIVE` account slot consumed unless the Admin explicitly deactivates it (`POST .../admin/students/:studentId/deactivate`), which frees a slot immediately.
  - Reactivating a deactivated student (`POST .../admin/students/:studentId/activate`) re-checks `activeStudentAccountsCount < maxStudents` and rejects with `403 STUDENT_LIMIT_REACHED` when at capacity.
- **Downgrades & Existing Data**: Downgrading a hostel from `maxBuildings = 2, maxStudents = 60` (with 2 existing buildings) to `maxBuildings = 1, maxStudents = 30` preserves existing buildings and active accounts (`existing buildings / students are not deleted`), while blocking new building/active-student additions until usage falls below limit or plan is upgraded.
- **Feature Gates**: Tenant routes and services enforce centralized `assertFeature(...)` checks across buildings, rooms/beds, students, fee plans, invoices/payments, and financial overview (`403 FEATURE_DISABLED`).

## 6. Upgrade Workflow & Platform Payment Security

- **API Routes**: Implemented in [subscriptions.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/subscriptions.ts) and mounted at `/api/platform/subscriptions/*` + `/api/platform/webhooks/subscription-payment` in [platform.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/platform.ts) and [app.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/app.ts), alongside tenant endpoints `/admin/subscription`, `/admin/subscription/requests`, `/admin/subscription/requests/:requestId/cancel` in [tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts).
- **Security Controls**:
  - Client/browser redirect payment confirmations (`/api/platform/subscriptions/payments/confirm-redirect`) always reject with `403 CLIENT_CONFIRMATION_REJECTED`.
  - Razorpay platform billing webhook (`/api/platform/webhooks/subscription-payment`) requires valid HMAC-SHA256 signature computed from the encrypted `RAZORPAY_PLATFORM_BILLING` webhook secret stored in `integration_configurations`, verifies order/payment match, deduplicates via `providerEventId` + `payloadSha256`, and atomically marks `PAYMENT_VERIFIED`.
  - Duplicate activation attempts on already `ACTIVATED` requests return `409 DUPLICATE_ACTIVATION`.
  - Manual payment verification requires explicit Super Master `paymentReference` and audit `reason`.

## 7. Removal of Payment Gateway Credentials from Hostel Admin

- **Frontend**: Removed `GatewaysConfigPanel` from [gateways-notifications-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/gateways-notifications-panel.tsx), removed `gateways` tab from [portals.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/portals.ts) and [admin-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/admin-portal-page.tsx), and removed `getGateways`/`saveGateway` from [hostel-billing-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/hostel-billing-api.ts).
- **Backend**: `PUT /admin/gateways` returns `403 PLATFORM_OWNED_INTEGRATION`. Replaced with read-only `GET /admin/integration-status` exposing non-secret enabled/mode indicators managed by Super Master, and wired `controlManagedGatewayResolver` in [payment-gateway.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/payment-gateway.service.ts) so student fee checkouts resolve Super Master's encrypted `RAZORPAY_STUDENT_FEES` integration.

## 8. Frontend Portals Added / Updated

- **Super Master Console** ([subscription-management-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-management-dashboard.tsx), wired in [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx)): 7-tab workspace covering Overview (with Platform Razorpay Billing Gateway setup), Plans & Versions (create, publish new immutable version, lifecycle transitions), Hostel Subscriptions (live usage, custom durations, assign/upgrade/downgrade/renew/suspend/restore), Upgrade Requests (approve, reject, generate payment order, manual verify with reason, activate), Payments ledger, Expiring & Grace monitor, and Renewals & Audit History.
- **Hostel Admin Portal** ([subscription-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/subscription-panel.tsx), wired in [admin-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/admin-portal-page.tsx)): Current plan & version card, building/student usage progress bars, grace/expiry banners, 13-feature availability grid, safe non-secret integration status, available active plans catalog, and upgrade/renewal request submission & history (`Cancel` support).
- **Student Slot Controls** ([students-transitions-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/students-transitions-panel.tsx)): Account activation toggle on intake, slot-consumption indicators, and explicit `Activate` / `Deactivate` account actions.

## 9. Files Created & Modified

### Created
- [0007_boring_mad_thinker.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0007_boring_mad_thinker.sql)
- [entitlements.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/entitlements.ts)
- [subscription.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.repository.ts)
- [subscription.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.service.ts)
- [subscriptions.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/subscriptions.ts)
- [subscription-entitlements-05.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/subscription-entitlements-05.test.ts)
- [subscription-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/subscription-api.ts)
- [subscription-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/subscription-panel.tsx)
- [subscription-management-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-management-dashboard.tsx)

### Modified
- [schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts)
- [relations.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/relations.ts)
- [health.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/databases/health.service.ts)
- [verify-control-db.mjs](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/scripts/verify-control-db.mjs)
- [billing.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.repository.ts)
- [billing.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.service.ts)
- [payment-gateway.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/payment-gateway.service.ts)
- [tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts)
- [platform.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/platform.ts)
- [app.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/app.ts)
- [billing-proration-04.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/billing-proration-04.test.ts)
- [portals.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/portals.ts)
- [portal-shell.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/components/layout/portal-shell.tsx)
- [hostel-billing-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/hostel-billing-api.ts)
- [gateways-notifications-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/gateways-notifications-panel.tsx)
- [students-transitions-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/students-transitions-panel.tsx)
- [admin-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/admin-portal-page.tsx)
- [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx)

## 10. Verification & Test Coverage

All verification commands passed after the final edit:

- `npm --prefix worker run drizzle:check:control && npm --prefix worker run drizzle:check:hostel` -> `Everything's fine`
- `npm --prefix worker run db:verify:control` -> Live Neon PostgreSQL 18.7 connected; all 18 Control DB tables verified present (`Control DB read/write verification passed cleanly.`)
- `npm run typecheck` -> Exit 0 (`tsc -b --pretty false`)
- `npm run build` -> Exit 0 (`vite build`, `1642 modules transformed`)
- `npm run worker:typecheck` -> Exit 0 (`tsc --noEmit` + `tsc -p tsconfig.tooling.json --noEmit`)
- `npm run worker:test` -> **21 test files passed (21), 73 tests passed (73)**, including 3 comprehensive end-to-end subscription/entitlement/concurrency/webhook/isolation tests in [subscription-entitlements-05.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/subscription-entitlements-05.test.ts) (using in-memory store implementations matching Control + Tenant repositories).
- Live local `npm run dev:all` endpoint verification (against live Neon Control DB + Wrangler + Vite):
  - `GET /api/platform/status` (unauthenticated) -> `401`
  - `GET /api/platform/subscriptions/overview` (unauthenticated) -> `401`
  - `GET /api/dev/hostels/sohail-student-residency/admin/subscription` (unauthenticated) -> `401`
  - `POST /api/platform/auth/login` -> `200`, followed by `GET /api/platform/subscriptions/overview` -> `200` (verified live DB queries across the 18 Control DB tables and idempotent seeding of `BASIC` and `ADVANCED` plans; `subscriptionCount: 0`, `hostelCount: 1`)
  - `GET http://localhost:5173/` -> `200`

## 11. Local Dev Notes (`npm run dev:all`)

- Ensure Super Master assigns a subscription (`BASIC`, `ADVANCED`, or custom plan) to any active hostel in **Super Master -> Subscription Management -> Subscriptions** before performing quota-restricted Hostel Admin mutations (`POST /admin/accommodations`, `POST /admin/students`, etc.).
- Note on unsubscribed tenants in `app.ts`: if a hostel has no active subscription yet, `getTenantEntitlementSnapshot(hostelId)` resolves `status: null` and `maxBuildings: 0, maxStudents: 0` with empty feature access (`403 SUBSCRIPTION_REQUIRED`), prompting the Hostel Admin on `Subscription & Plan` to request a plan or the Super Master to assign one.

## 12. Security & Architecture Guarantees

- No database URLs, AES keys, webhook secrets, or gateway secrets are ever returned in Admin API responses or logged.
- `PUT /admin/gateways` returns `403 PLATFORM_OWNED_INTEGRATION`.
- Subscription payments cannot be confirmed from client redirects (`403 CLIENT_CONFIRMATION_REJECTED`).
- All subscription mutations require Super Master session + CSRF token, while upgrade requests are strictly scoped to the authenticated hostel tenant and `HOSTEL_ADMIN` role.
