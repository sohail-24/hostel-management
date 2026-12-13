# Stage 17F.2 — Student Portal Session Persistence Fix Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Target Tenant:** `sohail-student-residency` (Hostel-A)  
**Date:** 2026-12-13  

---

## 1. Root Cause Analysis

Inspection of the authentication lifecycle (`worker/src/security/session.ts`, `worker/src/modules/auth/tenant-auth.service.ts`, `worker/src/modules/auth/tenant-auth.repository.ts`, `worker/src/middleware/auth-session.ts`, `worker/src/modules/routes/tenant.ts`, and `src/features/auth/protected-portal-route.tsx`) established:

1. **Non-renewing fixed session `expiresAt`:**  
   `loginHostelAdmin` and `loginStudent` set `expiresAt = now + SESSION_TTL_SECONDS` (previously 12 hours), and `SESSION_IDLE_TIMEOUT_SECONDS` was 2 hours.
2. **`touchSession` did not slide `expiresAt`:**  
   After `SESSION_TOUCH_INTERVAL_SECONDS` (5 minutes), `verifySession` called `repo.touchSession(sessionId, now)`, which only updated `last_seen_at` without extending `expires_at`.
3. **No cookie `Max-Age` synchronization on activity:**  
   `writeSessionCookie` was only called at login, never refreshed when a session was touched/extended, and did not accept a dynamic `maxAgeSeconds`.
4. **No 30-day absolute lifetime cap check:**  
   `verifySession` did not enforce an absolute maximum session lifetime from `hostel_sessions.created_at`.
5. **No DB migration required:**  
   `hostel_sessions` in `worker/src/database/hostel/schema.ts` already includes `created_at`, `last_seen_at`, `expires_at`, and `revoked_at`.

---

## 2. Implemented Changes

### Session Policy & Cookie Helpers (`worker/src/security/session.ts`)
- Set `SESSION_IDLE_TIMEOUT_SECONDS = 60 * 60 * 24 * 7` (7 days = 604,800 seconds).
- Added `SESSION_ABSOLUTE_MAX_SECONDS = 60 * 60 * 24 * 30` (30 days = 2,592,000 seconds).
- Kept `SESSION_TTL_SECONDS = SESSION_ABSOLUTE_MAX_SECONDS` and `SESSION_TOUCH_INTERVAL_SECONDS = 60 * 5` (5-minute write throttle).
- Added shared `getTenantCookiePath(tenantContext)` helper.
- Updated `writeSessionCookie(..., maxAgeSeconds = SESSION_IDLE_TIMEOUT_SECONDS)` so cookie `Max-Age` matches the server-side session expiration while preserving `HttpOnly`, `SameSite=Lax`, `Secure` (when HTTPS), and tenant-scoped `Path`.

### Tenant Session Repository & Service (`worker/src/modules/auth/tenant-auth.repository.ts`, `worker/src/modules/auth/tenant-auth.service.ts`)
- Selected `createdAt: hostelSessions.createdAt` in `DrizzleTenantAuthRepository.findActiveSessionByTokenHash`.
- Extended `touchSession(sessionId, now, expiresAt?)` to update both `lastSeenAt` and `expiresAt`.
- Updated `loginHostelAdmin` and `loginStudent` to initialize `expiresAt = now + SESSION_IDLE_TIMEOUT_SECONDS` (7 days).
- Updated `verifySession` to:
  - Enforce the 30-day absolute lifetime (`createdAt + 30 days`) and revoke expired sessions.
  - Enforce the 7-day idle timeout (`now - lastSeenAt > 7 days`) and revoke idle-expired sessions.
  - Slide `expiresAt` on activity (throttled to every 5 minutes) to `min(now + 7 days, createdAt + 30 days)` and return `renewedMaxAgeSeconds`.

### Middleware & Route Cookie Refresh (`worker/src/middleware/auth-session.ts`, `worker/src/modules/routes/tenant.ts`)
- Updated `createRequireTenantSession` and `GET /auth/session` to re-issue the `hm_tenant_session` cookie with `renewedMaxAgeSeconds` whenever a session is touched/extended.

### Regression Tests (`worker/tests/tenant-auth.test.ts`, `worker/tests/dev-tenant-routing-03d.test.ts`)
- Added `Stage 17F.2 — Student & Tenant Session Persistence Policy` test suite in `worker/tests/tenant-auth.test.ts` using `vi.useFakeTimers()` / `vi.setSystemTime()` covering:
  - 7-day `Max-Age` and cookie security attributes at login.
  - Persistence past 5 minutes and 1 hour.
  - Sliding 7-day idle renewal across active days with synchronized `Set-Cookie` `Max-Age`.
  - Strict 30-day absolute lifetime cap (day 27 renewal caps at remaining 3 days; day 30+1s rejects with 401).
  - >7-day idle expiration and rejection.
  - Explicit logout revocation and non-revivability.
  - Student/Admin role isolation and cross-tenant isolation.
- Updated `worker/tests/dev-tenant-routing-03d.test.ts` idle-expiry clock offset from `+3h` to `+7d 1h` to match the 7-day idle policy.

---

## 3. Verification Results

Executed after final edits:
- `npm run typecheck`: **PASS**
- `npm run worker:typecheck`: **PASS**
- `npm run build`: **PASS** (`vite build` succeeded)
- `npm run worker:test`: **PASS** (`49` test files passed, `190` tests passed, `0` failed)
