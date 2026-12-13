# Stage 17E.10 — Fix Student Username Generation (`STC-` + Last 6 Mobile Digits) Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Date:** 2026-12-13  
**Status:** Completed and Verified

---

## 1. Actual Root Cause & Investigation Findings

1. **Username format & prefix:** Stage 17E.9 generated raw 6-digit codes without the required `STC-` prefix (`266853` instead of `STC-266853`), and lacked explicit validation rejecting registered mobile numbers with fewer than 6 digits before account creation.
2. **Pre-existing linked students / legacy records:** In `confirmAdmissionAndAllocateBed` (`worker/src/modules/admissions/admissions.service.ts`), newly created student accounts (`!studentId || !userId`) are the only path that generates a new `studentCode` and inserts into `student_profiles.student_code` via `createInvitedStudentFromApplication`. Pre-existing `STU-` linked accounts retain their existing `studentCode` so historical logins are never broken.
3. **Frontend label:** In `src/features/hostel-admin/admissions-qr-panel.tsx`, the Student Account label had been shortened from `Username (Student Code)` to `Username`. Restored `Username (Student Code)` while displaying the exact persisted `detail.linkedStudent.studentCode` without hardcoding or prepending `STC-` in the frontend.

---

## 2. Files Modified

- `worker/src/modules/admissions/admissions.service.ts`
- `src/features/hostel-admin/admissions-qr-panel.tsx`
- `src/lib/portals.ts`
- `worker/tests/applications-queue-17e.test.ts`
- `worker/tests/student-login-12.test.ts`

---

## 3. Complete New Account Creation Flow

1. **Admission Confirmation (`confirmAdmissionAndAllocateBed`):**
   - Validates `app.status` (`PENDING_REVIEW` / `UNDER_REVIEW`), `requestedAdvancePaise`, building/floor/room/bed eligibility, and pricing.
   - Queries existing `studentCode` values in the tenant database via `billingStore.listStudents()`.
   - Calls `generateUniqueStudentUsernameFromMobile(app.mobile, existingStudentCodes)`:
     - Extracts digits from `app.mobile` and throws `INVALID_MOBILE_NUMBER` (HTTP 400) if fewer than 6 digits exist.
     - Builds `STC-${digits.slice(-6)}`.
     - If that code already exists in `student_profiles`, appends `-2`, `-3`, ... deterministically (`STC-266853-2`, `STC-266853-3`, etc.).
2. **Database Persistence (`createInvitedStudentFromApplication`):**
   - Inserts into `hostel_users` (role `STUDENT`, `mustResetPassword: true`, `status: 'ACTIVE'`, random `generateTemporaryPassword()` hashed with PBKDF2-SHA256) and `student_profiles` (`student_code = studentCode`, constrained by `student_profiles_student_code_uq`).
   - Permanent: later changes to a student's mobile number do not modify `student_profiles.student_code`.
3. **Authentication (`DrizzleTenantAuthRepository`):**
   - Looks up `studentProfiles.studentCode` (`eq(studentProfiles.studentCode, rawStudentCode)` / `.toUpperCase()`), supporting both new `STC-XXXXXX` usernames and legacy `STU-` usernames.
4. **Invitation Email & Admin UI:**
   - Invitation email sends `Username: STC-XXXXXX` and the one-time temporary password.
   - Admin **Student Login Credentials** renders `Username (Student Code)` with the exact persisted `detail.linkedStudent.studentCode` and copies it verbatim via **Copy Username**.

---

## 4. Before / After Examples

| Registered Mobile | Previous Format | New Format (`STC-` + Last 6 Digits) | Collision Example |
|---|---|---|---|
| `9797979798` | `STU-26XXXX` / `979798` | `STC-979798` | `STC-979798-2` |
| `9898989697` | `STU-26XXXX` / `989697` | `STC-989697` | `STC-989697-2` |
| `98765266853` | `STU-266853` / `266853` | `STC-266853` | `STC-266853-2`, `STC-266853-3` |
| `+91 98765-43210` | `STU-26XXXX` / `543210` | `STC-543210` | `STC-543210-2` |

*(Existing `STU-` accounts remain unchanged and fully functional.)*

---

## 5. Verification Results

- `npm run typecheck`: **Passed** (`tsc -b --pretty false`, exit code 0)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit` + `tsconfig.tooling.json`, exit code 0)
- `npm run build`: **Passed** (`vite build`, 1709 modules transformed, exit code 0)
- `npm run worker:test`: **Passed** — **47 test files passed (47), 181 tests passed (181)**
  - `worker/tests/applications-queue-17e.test.ts`: verified `STC-979798`, `STC-989697`, `STC-266853`, `STC-543210`, `< 6` digit rejection, deterministic collision suffixes `-2` / `-3`, legacy `STU-` coexistence, `confirmAdmissionAndAllocateBed` end-to-end username persistence & credentials, auth repository lookup, and `Username (Student Code)` UI label.
  - `worker/tests/student-login-12.test.ts`: verified full admission → `STC-` username creation → student login → mandatory first-login password reset flow.
