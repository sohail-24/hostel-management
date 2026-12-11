# Stage 03D Fix Report — Hostel A Admin Portal Unavailable Error

**Date:** 2026-12-01  
**Project Directory:** `/Users/sohal/Downloads/testing-project/hostel-management`  
**Target Hostel:** Sohail Student Residency (`sohail-student-residency`)  
**Status:** Root causes identified, fixed, and verified with automated tests (`17 test files, 60 tests passed`); ready for manual browser verification via `npm run dev:all`.

---

## 1. Root Cause Identified

Two runtime bugs inside [`worker/src/database/connection-manager.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/connection-manager.ts) broke Stage 03D live Wrangler authentication against Hostel A (`sohail-student-residency`), even though earlier mocked tests passed:

1. **Primary Root Cause (`openHostelDatabase` rejected `PENDING` dev tenants):**
   - [`DatabaseConnectionManager.openHostelDatabase`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/connection-manager.ts#L84-L115) unconditionally executed `if (tenantContext.tenantStatus !== 'ACTIVE') throw new TenantSuspendedError();`.
   - Stage 03D updated [`assertActiveTenantContext`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/plane-guard.ts#L31-L55) to permit `hostelStatus = 'PENDING'` when `resolutionMode === 'DEV_SLUG'`, because `Sohail Student Residency` is in `PENDING` (`onboarding_status = 'DOMAIN_PENDING'`) until Option B DNS verification.
   - However, `openHostelDatabase` did **not** check `resolutionMode === 'DEV_SLUG'`, and Stage 03D's original test mocked `tenantAuthServiceRunner` in memory (bypassing `DatabaseConnectionManager`), so every real Worker call to `/api/dev/hostels/sohail-student-residency/*` that opened the hostel Neon DB failed in `openHostelDatabase` with `403 TENANT_SUSPENDED` (`"This hostel portal is currently unavailable."`).

2. **Secondary Root Cause (`withHostelDatabase` swallowed `AppError` subclasses into HTTP 500):**
   - [`DatabaseConnectionManager.withHostelDatabase`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/connection-manager.ts#L117-L132) caught all exceptions inside `operation` and converted any `Error` into a plain `new Error(sanitizeSensitiveText(error.message))`.
   - That stripped [`AppError`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/types/errors.ts#L5-L15) subclasses (`InvalidCredentialsError`, `UnauthenticatedError`, `RateLimitExceededError`), causing [`app.onError`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/app.ts#L272-L329) to return `500 INTERNAL_ERROR` instead of `401 Invalid credentials.` / `401 Authentication is required.`.

---

## 2. Why the Unavailable Message Appeared

When testing `http://localhost:5173/hostel/sohail-student-residency/admin/login`:
1. The route `/hostel/:hostelSlug/admin/login` rendered the form properly in React.
2. Submitting login (or visiting `/admin` first and being redirected) triggered `/api/dev/hostels/sohail-student-residency/auth/...`.
3. `createDevTenantResolverMiddleware` resolved `sohail-student-residency` (`tenantStatus: 'PENDING'`, `resolutionMode: 'DEV_SLUG'`, `dbConfig.status: 'ACTIVE'`), and `requireTenantContext` (`assertActiveTenantContext`) permitted it.
4. `defaultTenantAuthServiceRunner` invoked `connectionManager.withHostelDatabase(tenantContext, ...)` -> `openHostelDatabase(tenantContext)`, which hit `if (tenantContext.tenantStatus !== 'ACTIVE') throw new TenantSuspendedError();`.
5. `TenantSuspendedError`'s default message `"This hostel portal is currently unavailable."` was serialized as `403 TENANT_SUSPENDED` and rendered verbatim in the login error banner.

---

## 3. Files Changed

| File | Summary of Fix |
|---|---|
| [`worker/src/security/plane-guard.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/plane-guard.ts) | Extracted shared `assertTenantLifecycleAccessible(tenantContext)` permitting `PENDING` **only** for `'DEV_SLUG'` while continuing to require `'ACTIVE'` in `'DOMAIN'` mode and always blocking `'SUSPENDED'` / `'ARCHIVED'` |
| [`worker/src/database/connection-manager.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/connection-manager.ts) | Replaced duplicate check with `assertTenantLifecycleAccessible(tenantContext)`, added clear `Hostel database unavailable.` errors, and preserved `AppError` instances inside `withHostelDatabase` |
| [`worker/src/modules/domains/repository.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/repository.ts) | Included `databaseHealthStatus` and `databaseSchemaCompatibility` on `DomainResolutionRecord` |
| [`worker/src/services/tenant-resolution.service.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/services/tenant-resolution.service.ts) | Emitted specific safe error messages in `resolveFromDevSlug`: `Tenant not found.`, `Tenant suspended.`, `Tenant configuration missing.`, `Hostel database unavailable.`, `Schema not initialized.` |
| [`worker/src/modules/routes/tenant.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant.ts) | Added non-sensitive `GET /status` availability endpoint restricted strictly to `resolutionMode === 'DEV_SLUG'` |
| [`worker/src/app.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/app.ts) | Added secret-free structured development error logging (`[worker:dev-diagnostic]`) identifying failed layer, `code`, `statusCode`, `path`, and `requestId` when `APP_ENV` is `'local'` or `'development'` |
| [`src/lib/auth-api.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/auth-api.ts) | Added `fetchDevTenantAvailability(hostelSlug)` and clearer `Authentication service unavailable.` network fallback |
| [`src/features/entry/portal-login-page.tsx`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/entry/portal-login-page.tsx) | Ran dev tenant availability check on mount, displayed resolved hostel name (`Sohail Student Residency`), surfaced safe diagnostic errors clearly, and fixed bottom portal-switch links to preserve `/hostel/:hostelSlug/...` |
| [`worker/tests/connection-manager.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/connection-manager.test.ts) | Added regression tests for `DEV_SLUG` `PENDING` allowance, `DOMAIN` `PENDING` rejection, and `AppError` preservation inside `withHostelDatabase` |
| [`worker/tests/dev-tenant-routing-03d.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/dev-tenant-routing-03d.test.ts) | Added `/status` diagnostics checks and full `DatabaseConnectionManager` + `EnvelopeSecretProvider` sealed-envelope regression test |
| [`docs/STAGE_03D_ADMIN_LOGIN_FIX_REPORT.md`](file:///Users/sohal/Downloads/testing-project/hostel-management/docs/STAGE_03D_ADMIN_LOGIN_FIX_REPORT.md) | This diagnostic and fix report |

---

## 4. Backend & Frontend Fixes

- **Backend:**
  - Unified tenant lifecycle checks via `assertTenantLifecycleAccessible` across middleware (`assertActiveTenantContext`) and database opening (`openHostelDatabase`), fixing both the false `TENANT_SUSPENDED` failure and keeping `SUSPENDED` / `ARCHIVED` / production `PENDING` blocked.
  - Preserved `AppError` inside `withHostelDatabase` so bad credentials, expired sessions, and rate limits return proper `401` / `403` / `429` status codes instead of `500`.
  - Added schema/health diagnostics in `resolveFromDevSlug`, `GET /api/dev/hostels/:hostelSlug/status`, and structured secret-free `[worker:dev-diagnostic]` logging in `app.onError`.
- **Frontend:**
  - `PortalLoginPage` verifies `/api/dev/hostels/:hostelSlug/status` on mount when accessed via `/hostel/:hostelSlug/.../login`, showing the connected hostel display name cleanly or exact safe diagnostics (`Tenant not found.`, `Tenant suspended.`, `Hostel database unavailable.`, `Schema not initialized.`, `Tenant configuration missing.`, `Authentication service unavailable.`).
  - Portal switch links inside `/hostel/:hostelSlug/admin/login` and `/hostel/:hostelSlug/student/login` now stay scoped to `:hostelSlug`.

---

## 5. Security Implications

- Production domain resolution (`resolutionMode === 'DOMAIN'`) still strictly rejects `PENDING` domains, unverified DNS TXT records, suspended/archived hostels, and dev-only routes (`/api/dev/hostels/*` returns `403 DEV_ROUTING_DISABLED` whenever `APP_ENV` is not `'local'`/`'development'` or `ENABLE_DEV_TENANT_PATH_ROUTING !== 'true'`).
- Control Plane (`hm_platform_session`, `Path=/api/platform`) and tenant cookies (`hm_tenant_session`, `Path=/api/dev/hostels/<slug>`) remain completely isolated.
- `[worker:dev-diagnostic]` logs only in `APP_ENV = local | development` and never prints passwords, password hashes, Neon URLs, API keys, cookies, tokens, or env secrets.
- `GET /api/dev/hostels/:hostelSlug/status` returns only `{ available, tenantId, tenantSlug, displayName, canonicalDomain }` when dev routing is enabled.

---

## 6. Tests Added

1. [`worker/tests/connection-manager.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/connection-manager.test.ts):
   - Verifies `openHostelDatabase` rejects `PENDING` in `'DOMAIN'` mode, permits `PENDING` in `'DEV_SLUG'` mode, still blocks `SUSPENDED` / `DISABLED` DBs, and preserves `InvalidCredentialsError` (`AppError`) thrown inside `withHostelDatabase` while closing handles.
2. [`worker/tests/dev-tenant-routing-03d.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/dev-tenant-routing-03d.test.ts):
   - Covers all 14 required Stage 03D cases: registered Hostel A `/status` resolution, Admin login endpoint reachability, invalid credential rejection (`401`), valid encrypted-envelope authentication via real `DatabaseConnectionManager` + `EnvelopeSecretProvider` with `PENDING` `DEV_SLUG` context, mandatory first-login password reset enforcement + change-password rotation, session validation, logout revocation & expiration, Student isolation, Hostel A <-> Hostel B isolation, unknown slug (`404`), suspended hostel (`403`), disabled/uninitialized DB (`403` / `503`), Super Master independence, and production rejection (`403 DEV_ROUTING_DISABLED`).

---

## 7. Full Verification Results

Executed cleanly after all code edits:
- `npm run typecheck`: **Passed** (`tsc -b --pretty false`)
- `npm run build`: **Passed** (`tsc -b && vite build`, 1,633 modules)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit` + `tsc -p tsconfig.tooling.json --noEmit`)
- `npm run worker:test`: **Passed** (**17 test files, 60 tests passed**, 0 failed, 0 skipped)
- Hardcoded pilot check (`grep -rnE "Sohail Student Residency|sohail-student-residency|sohailkhan88008" src/ worker/src/`): **CLEAN**

---

## 8. Remaining Manual Setup

- Ensure `worker/.dev.vars` remains present locally with `CONTROL_DATABASE_URL`, `SECRET_MASTER_KEK_B64`, and `SECRET_KEY_VERSION` (already verified configured).
- No Cloudflare DNS, Tunnel, Neon DB credential changes, duplicate admin accounts, or Stage 04 features were introduced.

---

## 9. Exact Steps for Local Browser Verification

1. Start local frontend + Wrangler backend in `/Users/sohal/Downloads/testing-project/hostel-management`:
   ```sh
   npm run dev:all
   ```
   *(If you already have an older `npm run dev:all` terminal open, stop it with `Ctrl+C` and restart it so Wrangler loads the updated worker code.)*
2. Verify Super Master remains intact:
   - Open `http://localhost:5173/super-master`
3. Open Hostel A Admin Login:
   - `http://localhost:5173/hostel/sohail-student-residency/admin/login`
4. Verify the expected flow:
   - Confirm the login page loads cleanly showing `Connected to Sohail Student Residency (sohail-student-residency) via its isolated Neon database.` and **no** unavailable error.
   - Sign in with `sohailkhan88008@gmail.com` and the initial password configured in Stage 03C.2.
   - Confirm login succeeds and presents the **First-Login Security Step — Set your permanent password** prompt (`must_reset_password = true`).
   - Enter the initial password and set a new permanent password (minimum 8 characters), then sign in again with the new password.
   - Confirm `http://localhost:5173/hostel/sohail-student-residency/admin` opens cleanly, refreshing the browser preserves the session, and **Sign Out** returns cleanly to `/hostel/sohail-student-residency/admin/login`.
