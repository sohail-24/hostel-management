# Stage 15 — Student Profile Final Polish Report

**Active Project:** `/Users/sohal/Downloads/testing-project/hostel-management` (Project A only; Project B untouched)  
**Date:** 2026-12-11

---

## 1. Objective

Implement four targeted polish improvements identified in the Stage 14 Student Profile audit without rebuilding the Student Profile or introducing database migrations:

1. **Profile Deep-Link Navigation** (`/hostel/:hostelSlug/student/profile` and `/student/profile`).
2. **Immediate Header Name Synchronization** in `PortalShell` after a successful profile name update.
3. **Linked Application Query Safety** in `getStudentPortalData` and `findLinkedApplicationIdForStudentUser`.
4. **Secure `Content-Disposition` Filename Headers** for authorized document downloads.

---

## 2. Existing Implementation Reused

- Wildcard student routes `/student/*` and `/hostel/:hostelSlug/student/*` in `src/app/router.tsx`.
- `ProtectedPortalRoute` (`src/features/auth/protected-portal-route.tsx`) and `fetchPortalSession` (`src/lib/auth-api.ts`).
- `resolvePortalPaths` (`src/lib/portals.ts`) and `PortalShell` (`src/components/layout/portal-shell.tsx`).
- Existing `hostel_users`, `student_profiles`, `student_applications`, and `application_documents` tables and tenant-isolated Drizzle queries.

---

## 3. Files Modified / Added

- `src/features/auth/protected-portal-route.tsx`: Added `onRefreshSession` callback (calls `fetchPortalSession(role, activeHostelSlug)` and updates `session` state without unmounting or triggering full-screen loading).
- `src/app/router.tsx`: Passed `onRefreshSession` to `<StudentPortalPage />` on both `/student/*` and `/hostel/:hostelSlug/student/*`.
- `src/components/layout/portal-shell.tsx`: Added `case 'profile'` icon mapping (`Users`) in `getModuleIcon`.
- `src/features/student/student-portal-page.tsx`:
  - Added `resolveStudentModuleFromPath(pathname, workspaceBasePath, validModuleIds)`.
  - Replaced local `useState` module selection with URL-derived `activeModuleId` and `navigate(...)` in `handleSelectModule`.
  - Updated `updateProfileName` success handler to run `Promise.all([loadSnapshot(), onRefreshSession?.()])`.
- `worker/src/modules/admissions/admissions.repository.ts`: Added deterministic ordering (`deleted_at IS NULL` first, then `submitted_at DESC`, `created_at DESC`) to `getStudentPortalData` and `findLinkedApplicationIdForStudentUser`.
- `worker/src/modules/routes/tenant-admissions.ts`: Added `buildSafeContentDisposition(disposition, rawFileName)` and applied it to both `/admin/applications/:applicationId/documents/:documentId` and `/student/documents/:documentId`.
- `worker/tests/student-profile-15.test.ts`: Added Stage 15 regression tests.

---

## 4. Changes Implemented

1. **Profile Deep-Link Navigation:** `StudentPortalPage` now derives the active tab from `location.pathname` relative to `resolvePortalPaths('student', hostelSlug).workspacePath`, and `handleSelectModule` navigates to `${workspaceBasePath}/${moduleId}` (or `workspaceBasePath` for `overview`). Direct navigation, browser refresh, and Back/Forward navigation all preserve the selected module.
2. **Header Name Refresh:** On successful `PATCH /student/profile`, `StudentPortalPage` invokes `onRefreshSession()`, which refreshes `session.user.fullName` in `ProtectedPortalRoute` and updates `PortalShell` immediately without logout or page reload. Failed updates do not call `onRefreshSession()`.
3. **Linked Application Query Safety:** Inspection of `worker/src/database/hostel/schema.ts` confirmed `student_applications.linked_student_id` is a nullable foreign key without a unique constraint. Both `getStudentPortalData` and `findLinkedApplicationIdForStudentUser` now deterministically prioritize non-deleted rows (`deleted_at IS NULL`) ordered by `submitted_at DESC, created_at DESC`.
4. **Secure Document Filename Headers:** `buildSafeContentDisposition` strips ASCII control characters (`\r`, `\n`, `\0`, `0x00–0x1F`, `0x7F`), replaces `"`, `\`, `/`, and `;` with `_`, provides an ASCII fallback in `filename="..."`, and emits RFC 5987 `filename*=UTF-8''...` when non-ASCII characters are present, while retaining `Content-Type`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.

---

## 5. API & Database Changes

- **API Changes:** None (existing `GET /student/portal`, `PATCH /student/profile`, `GET /student/documents/:documentId`, and `GET /auth/session` endpoints reused; response headers hardened on document downloads).
- **Database Changes:** **None.** No migrations or schema changes were required or executed.

---

## 6. Security Improvements

- Eliminated HTTP header / parameter injection risk in `Content-Disposition` for both student and admin document download endpoints (`buildSafeContentDisposition`).
- Preserved all existing protections: `requireStudentSession`, `assertResetCompleted`, `requireCsrf`, tenant isolation, document ownership checks, and original admission record preservation.

---

## 7. Tests Executed & Results

Executed in Project A (`/Users/sohal/Downloads/testing-project/hostel-management`):

- `npm run typecheck`: **Passed** (exit code `0`)
- `npm run worker:typecheck`: **Passed** (exit code `0`)
- `npm run build`: **Passed** (exit code `0`)
- `npm run worker:test`: **Passed** — **36/36 test files**, **144/144 tests passed**, including `worker/tests/student-profile-15.test.ts` (3 tests covering deep-link URL resolution & refresh, session header name refresh vs failed update, `Content-Disposition` sanitization for ordinary/malicious/Unicode filenames, document ownership `404`, and cross-tenant `401`).

---

## 8. Remaining Limitations

- Automated React tests verify `resolveStudentModuleFromPath` via Vite SSR and backend session/API behavior via `workerApp.request`; full interactive browser testing under `npm run dev:all` is left for manual verification using the checklist below.

---

## 9. Manual Browser Testing Checklist (`npm run dev:all`)

1. Start local dev servers with `npm run dev:all`.
2. Log in as an active, bed-allocated test student at `http://localhost:5173/hostel/<hostelSlug>/student/login` (complete mandatory password change if prompted).
3. Click **Profile** in the navigation and verify the URL changes to `/hostel/<hostelSlug>/student/profile`.
4. Refresh the browser (`Cmd+R` / `F5`) and confirm the **Profile** page remains active.
5. Switch between **Home**, **Room & Bed**, **Fees & Receipts**, **Notices**, and **Profile**, then test browser **Back** and **Forward** buttons.
6. Directly paste `http://localhost:5173/hostel/<hostelSlug>/student/profile` into a new tab and verify the **Profile** page opens directly.
7. Click **Edit Profile**, enter an invalid name (e.g. `A`), click **Save**, and confirm an error is shown and the `PortalShell` header name does not change.
8. Enter a valid updated name, click **Save**, and confirm:
   - The **Personal Profile** Full Name updates.
   - The top `PortalShell` header updates immediately without page reload or logout.
   - **Admission Details → Submitted Name** still shows the original submitted name.
9. In **My Documents**, click **Open / Preview** on an uploaded document and confirm it opens inline.

---

## 10. Recommended Next Milestone

- **Cloudflare Staging Deployment** (deploy Worker + Pages to staging, verify custom-domain routing, R2 document storage, and Resend email delivery end-to-end).
