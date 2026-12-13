# Stage 17E.11 — Student Username Generation Root-Cause Investigation

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Mode:** Read-Only Investigation (no source files edited, no database writes, no migrations)  
**Date:** 2026-12-13

---

## 1. Executive Summary

End-to-end inspection of the current Project A codebase confirms that **Stage 17E.10 is properly wired from admission confirmation through database persistence, API response, authentication, invitation email, and Admin UI**:

- For a newly admitted student with registered mobile `9121969231` and application reference `APP-202612-636716`:
  - `application_ref` (`APP-202612-636716`) remains completely separate and untouched.
  - `generateUniqueStudentUsernameFromMobile('9121969231', existingStudentCodes)` produces `STC-969231`.
  - `DrizzleAdmissionsRepository.createInvitedStudentFromApplication` persists `'STC-969231'` into `student_profiles.student_code`.
  - No database default, trigger, or subsequent update overwrites `student_profiles.student_code`.
  - `confirmAdmissionAndAllocateBed`, `getApplicationDetail`, and `AdmissionsQrPanel` all return, display, and copy `student_profiles.student_code` directly.
- **Why `STU-` can still appear in practice:**
  1. **Pre-existing linked students (`app.linkedStudentId != null`):** Applications whose student profile was created before Stage 17E.10 take the `else` branch in `confirmAdmissionAndAllocateBed` (`admissions.service.ts:2057-2060`) and intentionally retain their existing `STU-` `studentCode`.
  2. **Stale running Worker / frontend process:** If `npm run dev:all` or a deployed Worker was running prior to Stage 17E.10 edits without a restart/redeploy, it would still execute the older `STU-` code.

---

## 2. Complete End-to-End Execution Flow

1. **Application Submission:**
   - `student_applications.application_ref` is generated as `APP-YYYYMM-XXXXXX` (e.g., `APP-202612-636716`) and `student_applications.mobile` stores `9121969231`.
2. **Admin Admission Confirmation:**
   - Frontend (`src/features/hostel-admin/admissions-qr-panel.tsx:3588`) calls `admissionsApi.confirmAdmissionAndAllocateBed(...)`.
   - API client (`src/lib/admissions-api.ts:681`) sends `POST /admin/applications/:applicationId/confirm-and-allocate`.
   - Route handler (`worker/src/modules/routes/tenant-admissions.ts:618`) invokes `HostelAdmissionsService.confirmAdmissionAndAllocateBed`.
3. **Student Code Generation (`worker/src/modules/admissions/admissions.service.ts`):**
   - Lines `2037-2042`: When `!studentId || !userId`, fetches all existing student codes via `this.billingStore.listStudents()` (`worker/src/modules/billing/billing.repository.ts:1610`) and calls `generateUniqueStudentUsernameFromMobile(app.mobile, existingStudents.map((s) => s.studentCode))` (lines `156-192`).
   - Extracts digits from `app.mobile`, validates `digits.length >= 6` (otherwise throws `INVALID_MOBILE_NUMBER`), forms `STC-${digits.slice(-6)}` (`STC-969231`), and resolves any collision deterministically with `-2`, `-3`, etc.
4. **Database Insertion (`worker/src/modules/admissions/admissions.repository.ts:1288-1332`):**
   - `createInvitedStudentFromApplication` inserts into `hostel_users` (`role: 'STUDENT'`, `mustResetPassword: true`, `status: 'ACTIVE'`) and inserts into `student_profiles` with `studentCode: input.studentCode` (`student_profiles.student_code`, constrained by `student_profiles_student_code_uq`).
   - **No** database default or subsequent update overwrites `student_profiles.student_code`.
5. **API Response & Detail Retrieval:**
   - `confirmAdmissionAndAllocateBed` (`admissions.service.ts:2240-2261`) returns `{ studentId, studentCode, credentials: { username: studentCode, temporaryPassword, mustResetPassword: true }, ... }`.
   - `getApplicationDetail` (`admissions.service.ts:780-814`) loads `linkedStudent` via `billingStore.findStudentById(app.linkedStudentId)` and returns `linkedStudent.studentCode` directly from `student_profiles.student_code`.
6. **Authentication (`worker/src/modules/auth/tenant-auth.repository.ts:128-147`):**
   - Student login queries `or(eq(hostelUsers.email, normalizedEmail), eq(studentProfiles.studentCode, rawStudentCode), eq(studentProfiles.studentCode, rawStudentCode.toUpperCase()))`.
   - Both new `STC-969231` and legacy `STU-` usernames authenticate without renaming existing accounts.
7. **Invitation Email (`admissions.service.ts:2772-2820`):**
   - `dispatchStudentInvitationInternal` receives `studentCode` and renders `Username: ${input.studentCode ?? ''}` in both plain text and HTML email bodies.
8. **Frontend Display (`src/features/hostel-admin/admissions-qr-panel.tsx:3763-3783`):**
   - **Student Login Credentials → Student Account** renders `{detail.linkedStudent.studentCode}` under `Username (Student Code)` and copies `detail.linkedStudent!.studentCode` via **Copy Username**. It does not read `applicationRef` and does not prepend `STC-` in the UI.

---

## 3. Every `studentCode` Generation & Insertion Location

| Location | Function / Symbol | Behavior |
|---|---|---|
| `worker/src/modules/admissions/admissions.service.ts:156-192` | `generateUniqueStudentUsernameFromMobile` | Generates `STC-` + last 6 digits of `app.mobile` with `-2`, `-3` collision suffixes. |
| `worker/src/modules/admissions/admissions.service.ts:2038-2055` | `confirmAdmissionAndAllocateBed` | Generates `STC-XXXXXX` for new students and passes it to `createInvitedStudentFromApplication`. |
| `worker/src/modules/admissions/admissions.service.ts:2057-2060` | `confirmAdmissionAndAllocateBed` (`else` branch) | Preserves existing `st.studentCode` if `app.linkedStudentId` already exists (fallback `'STU-LINKED'` only if `findStudentById` returns null). |
| `worker/src/modules/admissions/admissions.repository.ts:1288-1332` | `createInvitedStudentFromApplication` | Inserts `studentCode: input.studentCode` into `student_profiles.student_code`. |
| `worker/src/modules/billing/billing.repository.ts:1665-1699` | `DrizzleBillingRepository.createStudent` | Manual admin student creation (`POST /admin/students` via `billing.service.ts:1380`); uses admin-supplied `input.studentCode`. |

---

## 4. Recommended Minimal Fix & Regression Tests

- **Minimal Fix:** No code defect was found in the current `main` source tree; ensure the local dev Worker/Vite processes are restarted (`npm run dev:all`) and verify with a fresh unapproved application (mobile `9121969231`, ref `APP-202612-636716`).
- **Regression Test to Add (in the implementation stage):**
  - Add an explicit test in `worker/tests/applications-queue-17e.test.ts` with `mobile: '9121969231'` and `applicationRef: 'APP-202612-636716'` verifying:
    - Persisted `student_profiles.student_code === 'STC-969231'`
    - `applicationRef` remains `'APP-202612-636716'`
    - `confirmAdmissionAndAllocateBed` returns `studentCode: 'STC-969231'` and `credentials.username: 'STC-969231'`
    - `getApplicationDetail` returns `linkedStudent.studentCode === 'STC-969231'`
    - Collision produces `'STC-969231-2'` while existing `'STU-'` accounts remain untouched.
