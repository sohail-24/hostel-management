# Stage 14 Report: Student Profile Page & Personal Details Management

**Workspace:** `/Users/sohal/Downloads/testing-project/hostel-management` (Project A only; Project B untouched)  
**Date:** 2026-12-10

---

## 1. Files Changed

- **Frontend**
  - `src/lib/portals.ts`: Added `profile` (`Profile`) module to Student Portal navigation (`PORTAL_CONFIGS`).
  - `src/lib/admissions-api.ts`: Extended `StudentPortalSnapshotDto` with `admission` and `documents`; added `updateProfileName(fullName)` and `getDocumentUrl(documentId)` to `createStudentPortalApi(hostelSlug, csrfToken)`.
  - `src/features/student/student-portal-page.tsx`: Implemented the **Profile** view with:
    - **Personal Profile** card (Full Name, Student Code, Date of Birth, Gender, Mobile Number, Email Address, Residential Address, Admission Application Reference, Admission/Residency Status) and inline **Edit Profile** (Full Name only, `2–160` characters, Save / Cancel, success/error alerts).
    - **Accommodation Summary** card (Building, Floor, Room, Bed allocation, Effective Date).
    - **Admission Details** card (read-only original submitted values: Application reference, Submitted name, Date of birth, Gender, Mobile number, Email, Residential address, Source campaign, Submission date, Current admission status).
    - **My Documents** card listing submitted admission documents with authorized **Open / Preview** links.
- **Backend**
  - `worker/src/modules/admissions/admissions.repository.ts`: Extended `getStudentPortalData(userId)` to return original `admission` details and safe `documents` metadata (`id`, `documentType`, `fileName`, `mimeType`, `sizeBytes`, `createdAt`, omitting R2 `objectKey` and `privateBlobBase64`); added `updateStudentProfileName` and `findLinkedApplicationIdForStudentUser`.
  - `worker/src/modules/admissions/admissions.service.ts`: Added `updateStudentOwnName` (validates `2–160` chars, updates only `hostel_users.full_name` for `session.userId`) and `downloadStudentOwnDocument` (verifies document ownership via the student's linked application before delegating to `downloadAuthorizedDocument`).
  - `worker/src/modules/routes/tenant-admissions.ts`: Added `PATCH /student/profile` (`requireStudentSession`, `requireCsrf`, `assertResetCompleted`) and `GET /student/documents/:documentId` (`requireStudentSession`, `assertResetCompleted`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
- **Tests**
  - `worker/tests/student-profile-14.test.ts`: Added regression tests covering profile retrieval, name update, invalid name rejection, IDOR prevention, preservation of original admission & history, tenant isolation, and authorized document access.

---

## 2. API & Database Changes

- **No database migrations** were required or executed. Existing `hostel_users`, `student_profiles`, `student_applications`, and `application_documents` tables were reused.
- **Endpoints Added / Extended** (all scoped under `/api/tenant` and `/api/dev/hostels/:hostelSlug`):
  - `GET /student/portal`: Extended response with `admission` and `documents` (safe metadata only).
  - `PATCH /student/profile`: Updates `hostel_users.full_name` for the authenticated `session.userId` only.
  - `GET /student/documents/:documentId`: Streams authorized document bytes inline only if the document belongs to the authenticated student's linked application.

---

## 3. Security Protections

- **Authentication & First-Login Reset:** Every student route enforces `requireStudentSession` and `assertResetCompleted(session)` (`403 PASSWORD_RESET_REQUIRED` if `mustResetPassword === true`).
- **CSRF & Tenant Isolation:** `PATCH /student/profile` enforces `requireCsrf`; all routes run inside the resolved tenant database and bind sessions to `boundDomain`.
- **IDOR Prevention:** `PATCH /student/profile` ignores any `userId`/`studentId` in the request body and updates only `session.userId`. `GET /student/documents/:documentId` verifies `doc.applicationId` matches the authenticated student's linked application (`404` otherwise).
- **No Sensitive Leakage:** Raw R2 `objectKey`, `storageBackend`, `privateBlobBase64`, `passwordHash`, and internal `applicationId` are excluded from the `/student/portal` JSON response.
- **Admission Preservation:** Updating `hostel_users.full_name` never modifies `student_applications`, `application_history`, `student_profiles.student_code`, `student_fee_records`, `student_payments`, or `student_bed_allocations`.

---

## 4. Verification Results

- `npm run typecheck`: **Passed** (`0`)
- `npm run worker:typecheck`: **Passed** (`0`)
- `npm run build`: **Passed** (`0`)
- `npm run worker:test`: **Passed** — **35/35 test files**, **141/141 tests passed** (including `worker/tests/student-profile-14.test.ts`).

---

## 5. Limitations / Schema Dependencies

- `student_profiles` does not store a separate `fullName` column; the student's current display name is stored on `hostel_users.full_name` (`varchar(160)`), while the original submitted name remains preserved in `student_applications.full_name`.
- Verified via TypeScript compilation, Vite production build, and Vitest integration tests; no live Hostel-A writes or database migrations were executed.
