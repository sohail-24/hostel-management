# Stage Report: Student Login Account Creation & First-Login Password Change

**Workspace:** `/Users/sohal/Downloads/testing-project/hostel-management` (Project A only; Project B untouched)  
**Date:** 2026-12-10

---

## 1. Summary of Architecture & Changes

Reused the existing multi-tenant `hostel_users` + `hostel_sessions` authentication system (`PBKDF2-SHA512` password hashing via `@worker/security/password`, `mustResetPassword`, `ProtectedPortalRoute`, and `MandatoryPasswordResetPanel`). No new database migration or second authentication system was introduced.

### Files Modified / Added

- **Backend Admissions**
  - `worker/src/modules/admissions/admissions.repository.ts`:
    - Updated `findStudentUserByEmail` to include `mustResetPassword`.
    - Updated `createInvitedStudentFromApplication` to accept `passwordHash`, `status`, and `mustResetPassword`.
    - Added `resetStudentUserPassword` to update `passwordHash`, set `mustResetPassword = true`, set `status = 'ACTIVE'`, and revoke all active `hostel_sessions` for the user.
  - `worker/src/modules/admissions/admissions.service.ts`:
    - Added `generateTemporaryPassword()` using `crypto.getRandomValues` (12 characters, mixed upper/lower/digits/symbols).
    - Updated `confirmAdmissionAndAllocateBed` to create/activate the student login (`status: 'ACTIVE'`, `mustResetPassword: true`) with a hashed temporary password and return one-time `credentials` (`username: studentCode`, `temporaryPassword`, `mustResetPassword: true`).
    - Updated `dispatchStudentInvitationInternal` to email the Student Code username and login URL (and temporary password in-memory only when newly issued; never logged to DB or audit tables).
    - Updated `createOrResendStudentInvitation` to allow resending invitations for `APPROVED` + linked students without creating duplicate accounts or exposing old passwords.
    - Added `resetStudentPassword` for `APPROVED`, `ACTIVE`, bed-allocated students.
    - Updated `getApplicationDetail` to include `mustResetPassword` on `linkedStudent`.
  - `worker/src/modules/routes/tenant-admissions.ts`:
    - Added `POST /admin/applications/:applicationId/reset-password` protected by `adminGuard`, `requireCsrf`, and `Cache-Control: no-store`.
- **Backend Tenant Auth**
  - `worker/src/modules/auth/tenant-auth.repository.ts`:
    - Added `hasActiveBedAllocation` (`EXISTS(SELECT 1 FROM beds WHERE assigned_student_id = ... AND status = 'OCCUPIED')`) and case-insensitive `studentCode` matching in `findStudentByIdentifier` and `findActiveSessionByTokenHash`.
  - `worker/src/modules/auth/tenant-auth.service.ts`:
    - Tightened `loginStudent` and `verifySession` so only `ACTIVE` users linked to an `ACTIVE` resident with an active bed allocation (`hasActiveBedAllocation !== false`) can authenticate or maintain a session.
- **Frontend**
  - `src/lib/portals.ts`: Updated Student Portal login label/placeholder to `Student Code or Email` / `STU-267298`.
  - `src/lib/admissions-api.ts`: Added `mustResetPassword?` on `linkedStudent`, `credentials?` on `confirmAdmissionAndAllocateBed` response, and `resetStudentPassword(applicationId)`.
  - `src/features/hostel-admin/admissions-qr-panel.tsx`: Added the **Student Login Credentials** card inside **Approved & Bed Allocated** with Student Code + Copy, account status, invitation delivery status & last attempt, one-time temporary password display (Copy & Dismiss), **Resend Invitation / Retry Delivery**, and **Reset Password**.
- **Tests**
  - `worker/tests/student-login-12.test.ts`: Added 8 test cases covering all 14 required scenarios.
  - `worker/tests/root-entry-03d2.test.ts`: Updated expected label assertion from `Student Email or Roll Number` to `Student Code or Email`.

---

## 2. Student Account Creation & Eligibility Rules

1. Student accounts are provisioned automatically when `confirmAdmissionAndAllocateBed` completes approval and bed allocation.
2. Username is the unique `studentCode` (e.g. `STU-267298`), matched case-insensitively on login (email fallback also preserved).
3. Duplicate approvals (idempotent replays) and invitation resends reuse the existing `hostel_users` / `student_profiles` records without creating duplicates.
4. `loginStudent` and `verifySession` reject rejected, deleted, suspended/archived, checked-out, or unallocated students (`401`).

---

## 3. Password Hashing, First-Login Reset & Security Controls

- Temporary passwords are generated with `crypto.getRandomValues` and hashed immediately via `hashPassword` (`v2$pbkdf2_sha512$100000$...`). Plaintext passwords are never stored in `hostel_users`, `application_history`, `financial_audit_log`, or `email_delivery_logs`.
- New accounts and admin-reset accounts have `mustResetPassword = true`.
- `ProtectedPortalRoute` enforces `MandatoryPasswordResetPanel` before granting access to `<StudentPortalPage />`.
- Completing `POST /auth/change-password` clears `mustResetPassword`, updates `passwordHash`, and revokes all prior sessions (`revokeAllUserSessions`), rejecting the old temporary password thereafter.
- Admin `resetStudentPassword` is protected by `adminGuard`, `requireCsrf`, tenant isolation, and `Cache-Control: no-store`.

---

## 4. Verification Results

Executed in Project A (`/Users/sohal/Downloads/testing-project/hostel-management`):

- `npm run typecheck`: **Passed** (exit code `0`)
- `npm run worker:typecheck`: **Passed** (exit code `0`)
- `npm run build`: **Passed** (exit code `0`)
- `npm run worker:test`: **Passed** — **33/33 test files**, **137/137 tests passed** (including all 8 test cases in `worker/tests/student-login-12.test.ts`)

No database migrations were executed and no live Hostel-A Neon records were modified.
