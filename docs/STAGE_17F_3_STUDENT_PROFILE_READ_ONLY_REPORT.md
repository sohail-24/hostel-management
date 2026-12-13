# Stage 17F.3 — Student Profile Read-Only Refinement Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Target:** Student Portal → Profile → Personal Profile  
**Date:** 2026-12-13  

---

## 1. Root Cause / Previous Behaviour

Previously, Stage 14 allowed authenticated students to edit their own `Full Name` in the Student Portal under **Profile → Personal Profile**:
- `src/features/student/student-portal-page.tsx` rendered an **Edit Profile** button, an inline editable `Full Name` input (`#student-profile-fullname`), and **Save** / **Cancel** buttons.
- `src/lib/admissions-api.ts` exposed `updateProfileName(fullName)` calling `PATCH /student/profile`.
- `worker/src/modules/routes/tenant-admissions.ts` (`PATCH /student/profile`) and `worker/src/modules/admissions/admissions.service.ts` (`updateStudentOwnName`) permitted students to update `hostel_users.full_name` and `student_profiles.full_name`.

---

## 2. Files Modified

1. `src/features/student/student-portal-page.tsx`
2. `src/lib/admissions-api.ts`
3. `worker/src/modules/routes/tenant-admissions.ts`
4. `worker/src/modules/admissions/admissions.service.ts`
5. `worker/tests/student-profile-14.test.ts`
6. `worker/tests/student-profile-15.test.ts`

---

## 3. UI Changes

In `src/features/student/student-portal-page.tsx`:
- Removed the **Edit Profile** button, inline `Full Name` input (`#student-profile-fullname`), **Save** button, **Cancel** button, and unused edit state (`editingName`, `nameDraft`, `savingName`, `profileNotice`, `Pencil` icon import).
- Preserved `Full Name` as a clean read-only `<dl>` field alongside all existing sections (`Student Code`, `Date of Birth`, `Gender`, `Mobile Number`, `Email Address`, `Residential Address`, `Application Reference`, `Residency Status`, `Accommodation Summary`, and `Admission Details`).
- Removed `updateProfileName` from `createStudentPortalApi` in `src/lib/admissions-api.ts`.

---

## 4. Backend Permission Changes & Security Verification

- **`worker/src/modules/routes/tenant-admissions.ts`**: Updated `PATCH /student/profile` (still guarded by `requireStudentSession`, `requireCsrf`, and `assertResetCompleted`) to immediately throw `AppError('FORBIDDEN', 'Students cannot edit profile identity details. Contact your Hostel Admin.', 403)`.
- **`worker/src/modules/admissions/admissions.service.ts`**: Updated `updateStudentOwnName()` to throw the same `403 FORBIDDEN` `AppError`, preventing any direct service-level or API-level bypass.
- **Preserved**: Student authentication, session persistence, Hostel Admin permissions, Fees & Receipts, Room & Bed, Complaints, Notices, and all existing database records (no migrations needed or added).

---

## 5. Tests Executed and Results

Updated `worker/tests/student-profile-14.test.ts` and `worker/tests/student-profile-15.test.ts` to verify:
- Direct `PATCH /api/tenant/student/profile` requests return HTTP `403 FORBIDDEN` and leave student profiles, session names, and original admission records unchanged.
- Personal Profile UI source displays `{profile.fullName}` read-only and no longer contains `Edit Profile`, `#student-profile-fullname`, or `updateProfileName`.
- Existing profile data, accommodation summary, document access, and cross-tenant isolation remain intact.

Commands executed after final edits:
- `npm run typecheck`: **PASS**
- `npm run worker:typecheck`: **PASS**
- `npm run build`: **PASS** (`vite build` succeeded)
- `npm run worker:test`: **PASS** (`49` test files passed, `191` tests passed, `0` failed)
