# Stage 14 — Student Profile Implementation Audit Report

**Project Directory:** `/Users/sohal/Downloads/testing-project/hostel-management` (Project A only; Project B untouched)  
**Audit Date:** 2026-12-11  
**Mode:** Read-Only Audit (no source edits, no database migrations, no database writes)

---

## 1. Stage 14 Implementation Status

**Status:** **Implemented and Verified (with minor non-blocking gaps noted in Section 8).**

All core Stage 14 requirements are present and working:
- **Profile** tab is registered in Student Portal navigation (`src/lib/portals.ts`) and rendered in `StudentPortalPage` (`src/features/student/student-portal-page.tsx`).
- Displays Personal Profile, Accommodation Summary, read-only Admission Details (original submission), and My Documents.
- Allows editing **Full Name only** via `PATCH /student/profile`, updating `hostel_users.full_name` while leaving `student_applications`, `application_history`, `student_profiles.student_code`, invoices, payments, and bed allocations untouched.
- Serves admission documents securely via `GET /student/documents/:documentId` with ownership verification.

---

## 2. Files Inspected

- `docs/STAGE_14_STUDENT_PROFILE_REPORT.md`
- `src/lib/portals.ts`
- `src/app/router.tsx`
- `src/lib/admissions-api.ts`
- `src/features/student/student-portal-page.tsx`
- `worker/src/modules/routes/tenant-admissions.ts`
- `worker/src/modules/admissions/admissions.service.ts`
- `worker/src/modules/admissions/admissions.repository.ts`
- `worker/tests/student-profile-14.test.ts`

---

## 3. Files Changed

**NONE.** (Only this audit report `docs/STAGE_14_STUDENT_PROFILE_AUDIT_REPORT.md` was created.)

---

## 4. Existing API and Database Implementation

- **Database Schema:** No new tables or migrations were added. Reuses `hostel_users`, `student_profiles`, `student_applications`, `application_documents`, `student_bed_allocations`, `buildings`, `rooms`, `beds`, `student_fee_assignments`, `student_fee_records`, `student_payments`, and `notices`.
- **`GET /student/portal`** (`worker/src/modules/routes/tenant-admissions.ts` → `HostelAdmissionsService.getStudentPortalSnapshot` → `DrizzleAdmissionsRepository.getStudentPortalData`):
  - Returns `hostel`, `profile`, `accommodation`, `notices`, `activeFeePlan`, `invoices`, `payments`, `admission` (original submitted fields: `applicationRef`, `fullName`, `dateOfBirth`, `gender`, `mobile`, `email`, `residentialAddress`, `campaignNameSnapshot`, `submittedAt`, `status`), and `documents` (safe metadata: `id`, `documentType`, `fileName`, `mimeType`, `sizeBytes`, `createdAt`).
- **`PATCH /student/profile`** (`worker/src/modules/routes/tenant-admissions.ts` → `HostelAdmissionsService.updateStudentOwnName` → `DrizzleAdmissionsRepository.updateStudentProfileName`):
  - Normalizes whitespace and validates length (`2–160` characters).
  - Updates `hostel_users.full_name` and `updated_at` where `id = session.userId` and `role = 'STUDENT'`.
- **`GET /student/documents/:documentId`** (`worker/src/modules/routes/tenant-admissions.ts` → `HostelAdmissionsService.downloadStudentOwnDocument` → `findLinkedApplicationIdForStudentUser` + `downloadAuthorizedDocument`):
  - Resolves the student's linked `applicationId` from `student_profiles` + `student_applications` and verifies `doc.applicationId === applicationId` before streaming bytes with `Content-Type`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.

---

## 5. Security Findings

- **Authentication & Mandatory Password Reset:** All three student endpoints (`GET /student/portal`, `PATCH /student/profile`, `GET /student/documents/:documentId`) enforce `requireStudentSession` and `assertResetCompleted(session)` (`403 PASSWORD_RESET_REQUIRED` if `mustResetPassword === true`).
- **CSRF Protection:** `PATCH /student/profile` enforces `requireCsrf`.
- **IDOR Prevention:** `PATCH /student/profile` ignores any `userId` or `studentId` in the JSON body and always uses `session.userId`. `GET /student/documents/:documentId` enforces ownership against the student's linked `applicationId` (`404` if owned by another student).
- **Sensitive Data Exposure:** Raw R2 `objectKey`, `storageBackend`, `privateBlobBase64`, `passwordHash`, and internal `applicationId` are excluded from `/student/portal`.
- **Low-Severity Hardening Note:** `Content-Disposition: inline; filename="${doc.fileName}"` interpolates `doc.fileName` directly without stripping `"` or control characters (mitigated by upload-time filename sanitization, but worth quoting safely in a future pass).

---

## 6. Tenant Isolation Findings

- All endpoints execute inside `runWithTenantAdmissions` against the resolved tenant's isolated Neon database.
- `TenantAuthService.verifySession` binds sessions to `canonicalDomain`, rejecting cross-tenant session cookies with `401`.
- Verified in `worker/tests/student-profile-14.test.ts` that a Hostel A student cookie is rejected with `401` on Hostel B.

---

## 7. Test Coverage and Actual Results

Read-only checks executed during this audit:

- `npm run typecheck`: **Passed** (exit code `0`)
- `npm run worker:typecheck`: **Passed** (exit code `0`)
- `npm run worker:test -- tests/student-profile-14.test.ts`: **Passed** — **1/1 test file**, **1/1 test passed** (`439ms`).
  - Covers: own profile + admission + documents retrieval, no R2 key or `passwordHash` leakage, `400` on invalid name, `200` on valid name update with IDOR body fields ignored, preservation of `studentApplications.fullName` and `applicationHistory`, `401` cross-tenant access, and `200` own document vs `404` another student's document.

---

## 8. Missing Functionality or Bugs

No critical defects or security vulnerabilities were found. Minor non-blocking gaps identified:

1. **No Deep-Link URL for Profile:** `Profile` is a module tab (`activeModuleId === 'profile'`) inside `StudentPortalPage` rather than a dedicated `/student/profile` or `/hostel/:hostelSlug/student/profile` URL route. Navigating directly to `/student/profile` renders the default `Home` tab.
2. **Header Name Not Refreshed After Edit:** `loadSnapshot()` refreshes the Profile page after `PATCH /student/profile`, but `session.user.fullName` in the top `PortalShell` header is not refreshed until the next session fetch or page reload.
3. **Linked Application Ordering:** `getStudentPortalData` and `findLinkedApplicationIdForStudentUser` query `studentApplications` by `linkedStudentId` without `orderBy(desc(studentApplications.createdAt))` (safe while 1:1).
4. **Frontend UI Test Coverage:** `student-profile-14.test.ts` covers the Worker API/service layer with an in-memory store; there are no automated React/DOM tests for `StudentPortalPage`'s Profile UI.

---

## 9. Recommended Next Steps

1. *(Optional)* Wire `StudentPortalPage` module selection to URL sub-paths (`/student/profile`) and refresh auth session state after `updateProfileName` so the header reflects the new name immediately.
2. *(Optional)* Sanitize quotes/control characters in `Content-Disposition` filenames in `tenant-admissions.ts`.
3. Proceed with manual UI verification under `npm run dev:all` or await further instructions before making any code edits.
