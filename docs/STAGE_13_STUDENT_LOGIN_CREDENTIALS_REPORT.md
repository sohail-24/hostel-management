# Stage 13 Report: Student Login Link & Temporary Password Management

**Workspace:** `/Users/sohal/Downloads/testing-project/hostel-management` (Project A only; Project B untouched)  
**Date:** 2026-12-10

---

## 1. Files Changed

- **Frontend**
  - `src/features/hostel-admin/admissions-qr-panel.tsx`: Upgraded the **Student Login Credentials** card inside **Approved & Bed Allocated** into four structured sections (**Student Login**, **Student Account**, **Student Password Management**, and **Invitation**) with canonical login link resolution (`resolvePortalPaths`), **Copy Login Link**, **Open Login Page**, **Copy Username**, **Generate Temporary Password**, **Set Temporary Password** (with Show/Hide toggle), **Assign/Reset Password**, one-time temporary password display (Copy / Dismiss), and **Resend Invitation / Retry Delivery**.
  - `src/lib/admissions-api.ts`: Updated `resetStudentPassword(applicationId, options?)` to accept an optional `{ temporaryPassword }` payload.
- **Backend**
  - `worker/src/modules/admissions/admissions.service.ts`: Updated `resetStudentPassword` to accept an optional `temporaryPassword`, validate it against the password policy (`8–128` characters, non-empty/non-whitespace-only), hash via `hashPassword`, set `mustResetPassword = true`, and revoke all existing student sessions.
  - `worker/src/modules/routes/tenant-admissions.ts`: Updated `POST /admin/applications/:applicationId/reset-password` to forward optional `body.temporaryPassword` while retaining `adminGuard`, `requireCsrf`, and `Cache-Control: no-store`.
- **Tests**
  - `worker/tests/student-login-13.test.ts`: Added Stage 13 regression tests covering tenant-aware student login routing, manual temporary password policy validation, PBKDF2 hashing & no plaintext persistence, session revocation, and `403 PASSWORD_RESET_REQUIRED` enforcement before first-login password change.

---

## 2. Actual Student Login Route Used

The Student Portal login URL is resolved dynamically via `resolvePortalPaths('student', routeHostelSlug).loginPath` combined with `window.location.origin`:

- **Localhost / Dev Slug Routing:** `/hostel/:hostelSlug/student/login` (e.g., `/hostel/sohail-student-residency/student/login`)
- **Production Custom Domain Routing:** `/student/login`

Neither `localhost` nor a production hostname is hardcoded.

---

## 3. Password Assignment Workflow

1. **Automatic Generation:** Clicking **Generate Temporary Password** calls `POST /admin/applications/:applicationId/reset-password` without a manual password; the worker generates a 12-character cryptographically random temporary password via `crypto.getRandomValues`.
2. **Manual Assignment:** Entering a password in **Set Temporary Password** (minimum 8 characters, with Show/Hide toggle) and clicking **Assign/Reset Password** sends `{ temporaryPassword }` to the same endpoint, which validates length (`8–128` chars) before hashing.
3. **One-Time Display:** The assigned temporary password is displayed once in the **One-Time Temporary Password (Shown Once)** banner with **Copy Password** and **Dismiss** controls, and is cleared from component state when dismissed or switching applications.

---

## 4. Security Protections

- Passwords are hashed using `hashPassword` (`v2$pbkdf2_sha512$100000$...`). Plaintext passwords are never stored in `hostel_users`, `application_history`, `financial_audit_log`, `email_delivery_logs`, or browser persistent storage.
- `resetStudentUserPassword` sets `mustResetPassword = true`, `status = 'ACTIVE'`, and revokes all active rows in `hostel_sessions` for that user.
- Only `APPROVED`, `ACTIVE`, bed-allocated students can have passwords reset; rejected, deleted, inactive, or unallocated students are blocked from logging in (`401`).
- No API endpoint exists to retrieve an existing plaintext password.
- All admin endpoints enforce `adminGuard`, `requireCsrf`, tenant isolation, and `Cache-Control: no-store`.

---

## 5. First-Login Password-Change Workflow

1. Student opens the copied Student Portal login URL and signs in with their `studentCode` (e.g. `STU-267298`) and temporary password.
2. Backend returns `user.mustResetPassword = true`.
3. `ProtectedPortalRoute` redirects/renders `MandatoryPasswordResetPanel`, and backend routes (`GET /api/tenant/student/session`, `GET /api/tenant/context`, billing, admissions) reject access with `403 PASSWORD_RESET_REQUIRED` until password change is completed.
4. Student submits `POST /api/tenant/auth/change-password`, which updates the password hash, sets `mustResetPassword = false`, revokes old sessions, and requires re-login with the new permanent password before granting access to `<StudentPortalPage />`.

---

## 6. Verification Results

- `npm run typecheck`: **Passed** (`0`)
- `npm run worker:typecheck`: **Passed** (`0`)
- `npm run build`: **Passed** (`0`)
- `npm run worker:test`: **Passed** — **34/34 test files**, **140/140 tests passed** (including `worker/tests/student-login-13.test.ts`).

---

## 7. Remaining Limitations

- Full interactive browser verification of the UI card against a live local `npm run dev:all` session was not executed in this step (verified via TypeScript compilation, Vite production build, and Vitest API/service integration tests).
- No database migrations were needed or executed, and no live Hostel-A records were modified.
