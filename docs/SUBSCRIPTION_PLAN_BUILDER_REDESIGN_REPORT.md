# Hostel Management SaaS — Subscription Management Redesign & Dynamic Plan Builder Report

## 1. Existing Architecture Inspected

Inspected the complete dual-plane subscription, billing, and integration architecture prior to modifying any file:

- **Control Plane Schema & Migrations**: [schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts), `0007_boring_mad_thinker.sql`
- **Backend Entitlements, Repository, Service & Routes**: [entitlements.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/entitlements.ts), [subscription.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.repository.ts), [subscription.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.service.ts), [subscriptions.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/subscriptions.ts), [tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts), [billing.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.service.ts)
- **Hostel Registry & Per-Hostel Integrations (`F. Integrations`)**: Inspected [hostel-edit-modal.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/components/hostel-edit-modal.tsx) and `worker/src/modules/hostels/integrations.service.ts` to ensure zero duplication or disruption to `RAZORPAY_STUDENT_FEES`, Resend, and WhatsApp integrations.
- **Frontend Portals & Navigation**: [router.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/app/router.tsx), [portals.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/portals.ts), [portal-shell.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/components/layout/portal-shell.tsx), [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx), [subscription-management-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-management-dashboard.tsx), [subscription-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/subscription-panel.tsx).

## 2. Subscription Dashboard Redesign

Redesigned [subscription-management-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-management-dashboard.tsx):

- **Header**: Title `Subscription Management`, description `Create subscription plans, manage hostel subscriptions and control platform entitlements.`, and prominent top-right `+ Create Plan` button navigating to `/super-master/subscription-management/plans/new`.
- **Duplicate Razorpay Card Removed**: Completely removed the `Platform SaaS Billing Gateway (RAZORPAY_PLATFORM_BILLING)` credential form and secrets fields from the Subscription Management UI (and removed `savePlatformGateway` from [subscription-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/subscription-api.ts)) while keeping backend authorized payment verification workflows intact.
- **Overview KPIs**: Replaced gateway form clutter with real backend counters across 8 KPIs (`Active Subscriptions`, `Available Plans`, `Basic / Advanced / Other`, `Pending Upgrade Requests`, `Payments Awaiting Verification`, `Expiring Subscriptions`, `In Grace / Past Due`, `Suspended Subscriptions`) plus quick workspace summaries for configured plans and registered hostels.
- **7 Tabs Preserved & Enhanced**: `Overview`, `Plans`, `Hostel Subscriptions`, `Upgrade Requests`, `Subscription Payments`, `Expiring & Grace`, and `History & Audit`.
- **Hostel Subscription Assignment**: Preserved strict separation from plan creation, displaying real registered hostels from Control DB, inspecting current subscription & usage, filtering eligible `ACTIVE` plans, confirming payment reference & audit reason, and supporting suspend/restore governance.

## 3. Full-Page Plan Builder, Live Preview & Plan Details

Wired URL sub-routes in [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx) and created three dedicated workspace components:

- [plan-builder-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-builder/plan-builder-page.tsx) (`/super-master/subscription-management/plans/new` and `/super-master/subscription-management/plans/:planId/edit`):
  - Left sticky section stepper (`01` to `07`).
  - **01 Plan Identity**: Plan Name, Unique Plan Code, Subtitle, Short Description, Display Order, Recommended/Popular toggle & label.
  - **02 Pricing & Duration**: Price, Currency (`INR` / `USD`), Duration Unit (`DAYS` / `MONTHS` / `YEARS` / `CUSTOM`), Duration Value, Custom Start-Date Policy, Renewal Policy, Default Grace Period Days.
  - **03 Capacity Entitlements**: Maximum Buildings (`>= 1`) and Maximum Active Student Accounts (`>= 0`).
  - **04 Core Feature Entitlements**: 24 centralized feature toggles grouped across `Hostel Operations`, `Daily Management`, `Finance`, `Communication`, and `Advanced Tools`. Future unimplemented capabilities (`LEAVE_REQUESTS`, `VISITOR_MANAGEMENT`, `SMS_NOTIFICATIONS`, `AUTOMATION`) are explicitly tagged `Future Entitlement Reserved`.
  - **05 Advanced Feature Levels**: Segmented `BASIC`, `ADVANCED`, and `PREMIUM` capability selectors for `FINANCIAL_REPORTS`, `ADVANCED_ANALYTICS`, and `NOTIFICATIONS`.
  - **06 Subscription Policies**: `acceptNewSubscriptions`, `acceptUpgradeRequests`, `upgradeEligible`, and `downgradeEligible`.
  - **07 Review & Publish**: Summary grid, pre-flight validation checklist, optional version change reason, and `Create Subscription Plan` (or `Publish Plan Version vN`). Redirects on save to Plan Details without auto-assigning any hostel.
- [plan-preview-card.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-builder/plan-preview-card.tsx): Sticky real-time unsaved draft preview displaying plan name, code, price/duration, building/student caps, enabled feature count, and hybrid capability levels.
- [plan-detail-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-builder/plan-detail-page.tsx) (`/super-master/subscription-management/plans/:planId`): Reloads live plan & version data via `GET /api/platform/subscriptions/plans/:planId`, displays assigned hostels count, full hybrid entitlements, and immutable version history (`v1`, `v2`, ...).

## 4. Hybrid Entitlement Model

- Defined in [entitlements.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/entitlements.ts) (`FeatureLevel = 'BASIC' | 'ADVANCED' | 'PREMIUM'`, `FEATURE_LEVEL_RANK`) and enforced by `PlatformSubscriptionService.assertFeatureLevelAtLeast(...)`:
  - `FINANCIAL_REPORTS` (`BASIC | ADVANCED | PREMIUM`): Enforced live inside `HostelBillingService.getFinancialOverviewReport()` in [billing.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.service.ts) (`reportLevel`, selective refund/discount/override/credit breakdowns).
  - `ADVANCED_ANALYTICS` (`BASIC | ADVANCED | PREMIUM`): Exposes `analyticsLevel` & `collectionRatePct` in overview reports strictly when enabled.
  - `NOTIFICATIONS` (`BASIC | ADVANCED | PREMIUM`): Enforced on `PUT /admin/notifications/templates` in [tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts) — WhatsApp template enablement requires `WHATSAPP_NOTIFICATIONS` and `NOTIFICATIONS` level `PREMIUM`.
- Disabled modules (`features[key] === false`) strip any level override (`normalizeIncomingFeatureLevels`) and are rejected with `400 FEATURE_DEPENDENCY_VIOLATION` if passed in plan payloads.
- Updated Hostel Admin view in [subscription-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/subscription-panel.tsx) to display active hybrid levels cleanly by category.

## 5. Feature Dependency Behavior

- Authoritative dependency rules in [entitlements.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/entitlements.ts) and UI mirror in [subscription-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/subscription-api.ts):
  - `ROOMS_AND_BEDS` → `BUILDING_MANAGEMENT`
  - `ROOM_ALLOCATION` → `ROOMS_AND_BEDS`, `STUDENT_MANAGEMENT`
  - `ADMISSIONS`, `ATTENDANCE`, `COMPLAINTS_AND_MAINTENANCE`, `LEAVE_REQUESTS` → `STUDENT_MANAGEMENT`
  - `ACCOMMODATION_PRICING` → `FEE_MANAGEMENT`, `ROOMS_AND_BEDS`
  - `INVOICES_AND_PAYMENTS`, `FINANCIAL_REPORTS` → `FEE_MANAGEMENT`
  - `FINANCIAL_ADJUSTMENTS` → `INVOICES_AND_PAYMENTS`
  - `ADVANCED_ANALYTICS` → `FINANCIAL_REPORTS`
  - `IN_APP_NOTIFICATIONS`, `EMAIL_NOTIFICATIONS`, `SMS_NOTIFICATIONS`, `AUTOMATION` → `NOTIFICATIONS`
  - `WHATSAPP_NOTIFICATIONS` → `NOTIFICATIONS`, `ADDITIONAL_INTEGRATIONS`
- Backend rejects dependency violations via `findFeatureDependencyViolations()` (`400 FEATURE_DEPENDENCY_VIOLATION`); frontend disables dependent toggles with explanatory helper text and auto-cascades disables via `cascadeDisableDependentFeatures()`.

## 6. Plan Versioning Behavior

- Creating a plan persists `v1` across `subscription_plans`, `subscription_plan_versions`, and normalized `subscription_plan_entitlements` (including `feature_level`).
- Editing a plan via `PUT /api/platform/subscriptions/plans/:planId` publishes immutable version `v(N+1)`.
- Existing hostel subscriptions remain pinned to `plan_version_id`, `max_buildings_snapshot`, `max_students_snapshot`, `feature_entitlements_snapshot`, and `feature_levels_snapshot` until renewed, upgraded, or migrated.
- Deactivating (`INACTIVE`) or archiving (`ARCHIVED`) preserves active subscriptions while blocking new requests/assignments for retired plans. Seeded `BASIC` and `ADVANCED` plans remain intact.

## 7. Database Changes & Migrations

Reused existing Control DB tables with zero duplicate tables or tenant schema changes:

- Migration generated and applied live to Neon Control DB: [0008_big_leech.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0008_big_leech.sql)
  - `subscription_plans`: added `subtitle`, `recommended_label`, `is_recommended`, `custom_start_policy`, `renewal_policy`, `upgrade_eligible`, `downgrade_eligible`, `accept_new_subscriptions`, `accept_upgrade_requests`
  - `subscription_plan_versions`: added `subtitle`, `recommended_label`, `feature_levels_json`, `policy_config_json`
  - `subscription_plan_entitlements`: added `feature_level`
  - `hostel_subscriptions`: added `feature_levels_snapshot`

## 8. Files Created & Modified

### Created
- [0008_big_leech.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0008_big_leech.sql)
- [plan-preview-card.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-builder/plan-preview-card.tsx)
- [plan-builder-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-builder/plan-builder-page.tsx)
- [plan-detail-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-builder/plan-detail-page.tsx)

### Modified
- [schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts)
- [entitlements.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/entitlements.ts)
- [subscription.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.repository.ts)
- [subscription.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/subscriptions/subscription.service.ts)
- [subscriptions.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/subscriptions.ts)
- [tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts)
- [billing.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.service.ts)
- [subscription-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/subscription-api.ts)
- [subscription-management-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/subscription-management-dashboard.tsx)
- [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx)
- [subscription-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/subscription-panel.tsx)
- [subscription-entitlements-05.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/subscription-entitlements-05.test.ts)

## 9. Existing Integrations Preserved

- Confirmed zero modifications to `HostelRegistryDashboard` and [hostel-edit-modal.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/components/hostel-edit-modal.tsx) (`F. Integrations` tab for Resend Email, Razorpay Student Fees, WhatsApp, etc.).
- Verified `grep -rn "RAZORPAY_PLATFORM_BILLING" src` returns zero hits in frontend code.

## 10. Automated Test & Live Database Verification

- **Vitest Suite (`npm run worker:test`, in-memory mock repositories)**:
  - **21 test files passed (21), 74 tests passed (74)**, including the new Part 13 builder/hybrid-level/dependency/RBAC test in [subscription-entitlements-05.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/subscription-entitlements-05.test.ts) and all existing student billing (`billing-proration-04.test.ts`), auth, tenant routing, and registry tests.
- **Live Neon Control Database Verification**:
  - `npm --prefix worker run drizzle:check:control && npm --prefix worker run drizzle:check:hostel` → passed (`Everything's fine`)
  - `npm --prefix worker run drizzle:migrate:control` → applied `0008_big_leech.sql` cleanly
  - `npm --prefix worker run db:verify:control` → connected to live Neon PostgreSQL 18.7; all 18 Control DB tables passed
  - Live `npm run dev:all` end-to-end check against Neon Control DB + Wrangler + Vite:
    - `POST /api/platform/auth/login` → `200`
    - `GET /api/platform/subscriptions/overview` → `200` (`catalogCount: 24`, `availablePlansCount: 2`)
    - `GET /api/platform/subscriptions/plans/:id` → `200` (`reloadedPlanCode: "BASIC"`)
    - `POST /api/platform/subscriptions/plans` (invalid dependency payload) → `400 FEATURE_DEPENDENCY_VIOLATION`
    - `GET http://localhost:5173/super-master/subscription-management/plans/new` → `200`

## 11. Build & Typecheck Results

- `npm run typecheck` → passed (`tsc -b --pretty false`)
- `npm run build` → passed (`vite build`, `1645 modules transformed`, built in `1.06s`)
- `npm run worker:typecheck` → passed (`tsc --noEmit` + `tsc -p tsconfig.tooling.json --noEmit`)

## 12. Known Limitations

- Modules flagged `Future Entitlement Reserved` (`LEAVE_REQUESTS`, `VISITOR_MANAGEMENT`, `SMS_NOTIFICATIONS`, `AUTOMATION`) persist boolean entitlements in the plan version catalog cleanly but do not yet have corresponding interactive resident/admin modules implemented in the hostel database.
- `SubscriptionPlanBuilder` unit behavior and full 16 API/role/dependency/hybrid-level assertions ran against real Worker Hono routes backed by faithful in-memory store implementations (`subscription-entitlements-05.test.ts`), while live Neon Control DB verification checked schema migration `0008_big_leech.sql`, read/reload endpoints, and live dependency validation without writing permanent synthetic test plans into your production Control DB.

## 13. Local Manual Testing Instructions (`npm run dev:all`)

1. Start local full-stack development servers:
   ```bash
   npm run dev:all
   ```
2. Open `http://localhost:5173/` and sign in with your Super Master credentials.
3. Click **Subscription Management** in the left navigation bar:
   - Verify the header displays `Subscription Management` and `+ Create Plan` in the top-right corner, and confirm **no Razorpay API Key/Secret form** appears in Overview.
4. Click **`+ Create Plan`** (navigates to `/super-master/subscription-management/plans/new`):
   - Observe the 7-section left navigation, live right preview (`Unsaved Draft`), parent dependency locking in Section 04 (e.g., toggle off `Fee Management & Pro-Rata` and watch `Financial Reports` & Section 05 report level lock automatically), and hybrid level pickers (`Basic / Advanced / Premium`) in Section 05.
   - Create `Starter`, `Professional`, or `Business` plans and verify redirect to `/super-master/subscription-management/plans/:planId` and reload persistence (Refresh browser `Cmd+R`).
5. Return to **Hostel Subscriptions** tab to assign a plan to `sohail-student-residency` with verified payment reason, then verify the Hostel Admin subscription page (`/hostel/sohail-student-residency/admin`) reflects the assigned version, limits, and capability levels.
