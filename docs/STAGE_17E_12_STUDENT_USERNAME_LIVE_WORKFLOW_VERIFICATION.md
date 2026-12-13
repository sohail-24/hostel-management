# Stage 17E.12 — Student Username Generation Live Workflow Verification

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Mode:** Strict Read-Only Investigation (no source edits, no DB writes, no migrations, no credential resets)  
**Target Tenant:** `sohail-student-residency` (Hostel-A Neon `neondb`)  
**Date:** 2026-12-13

---

## 1. Clear Verdict

**Stage 17E.10 is working correctly and there is NO defect in the `STC-XXXXXX` generation or display code.**

- **Saif (`APP-202612-937281`)** displays `STU-266853` because Saif's student profile was created at **`2026-12-13T15:26:01.597Z` (`20:56:01 IST`)** — *before* Stage 17E.9 (`21:04 IST`) and Stage 17E.10 (`21:22 IST`) were implemented. Existing `STU-` accounts are intentionally preserved.
- **Yoyo (`APP-202612-917966`)** is still `PENDING_REVIEW` with `linked_student_id = null` and no collision on `STC-969698`. When confirmed with a freshly started `npm run dev:all`, Yoyo will receive **`STC-969698`** while `APP-202612-917966` remains unchanged.

---

## 2. Actual Database Findings (Verified Read-Only)

### 2.1 Saif (`APP-202612-937281`)
- **`student_applications`:**
  - `id`: `e2ea68f7-7e74-49b8-8bcd-daf682c4e523`
  - `application_ref`: `APP-202612-937281`
  - `status`: `APPROVED`
  - `linked_student_id`: `0cf40fb3-77dc-467c-97ea-37687961bf0a`
  - `submitted_at`: `2026-12-13T12:10:58.306Z` (`17:40:58 IST`)
  - `approved_at`: `2026-12-13T15:26:01.597Z` (`20:56:01 IST`)
  - Last 6 mobile digits (`mobile_last6`): `979798`
- **`student_profiles` & `hostel_users`:**
  - `student_id`: `0cf40fb3-77dc-467c-97ea-37687961bf0a`
  - `student_code`: `STU-266853`
  - `residency_status`: `ACTIVE`
  - `account_status`: `ACTIVE`
  - `profile_created_at`: `2026-12-13T15:26:01.597Z` (`20:56:01 IST`)
  - `profile_updated_at`: `2026-12-13T15:26:01.816Z` (`20:56:01 IST`)
- **`application_history` Timeline:**
  1. `12:10:58.306Z` (`17:40:58 IST`): `SUBMITTED`
  2. `14:09:49.887Z` (`19:39:49 IST`): `ADVANCE_REQUEST_UPDATED` (`200000` paise)
  3. `15:26:01.597Z` (`20:56:01 IST`): `APPROVED_AND_ALLOCATED` + `INVITATION_SENT` — `studentCode: "STU-266853"`, bed `102-B2`
  4. `16:12:49.427Z` (`21:42:49 IST`): `STUDENT_PASSWORD_RESET` + `INVITATION_SENT` — `studentCode: "STU-266853"`
- **Which branch ran & why `STU-` was retained:**
  - At `20:56:01 IST` (prior to Stage 17E.9/17E.10), `confirmAdmissionAndAllocateBed` executed the pre-17E.9 `STU-` random 4-digit generator and persisted `STU-266853`.
  - When password reset ran later at `21:42:49 IST`, it read `linkedStudent.studentCode` (`STU-266853`) without modifying it. If `confirmAdmissionAndAllocateBed` were ever called again on a linked student, it takes the `else` branch (`admissions.service.ts:2057-2060`) and preserves `st.studentCode` (`STU-266853`).

### 2.2 Yoyo (`APP-202612-917966`)
- **`student_applications`:**
  - `id`: `0165a99e-3ff4-4aa6-8497-6ab8e35bdf93`
  - `application_ref`: `APP-202612-917966`
  - `status`: `PENDING_REVIEW`
  - `linked_student_id`: `null`
  - `submitted_at`: `2026-12-13T16:16:36.055Z` (`21:46:36 IST`)
  - Last 6 mobile digits (`mobile_last6`): `969698`
- **Student profile & collision check:**
  - No `student_profiles` record exists for Yoyo (`linked_student_id = null`).
  - Existing `student_profiles` in Hostel-A (4 total): `STU-261020`, `STU-267298`, `STU-267815`, `STU-266853`.
  - Zero `STC-969698*` records exist.
- **Expected outcome on confirmation:**
  - `confirmAdmissionAndAllocateBed` takes the `!studentId || !userId` branch (`admissions.service.ts:2037-2056`) and generates **`STC-969698`**, while `application_ref` remains **`APP-202612-917966`**.

---

## 3. Existing vs. Newly Created Student Behavior

| Scenario | Behavior |
|---|---|
| **Existing `STU-` student (e.g., Saif `STU-266853`)** | Never renamed; continues logging in with `STU-266853` and keeps `STU-266853` across Student Profile, Admin UI, and password resets. |
| **Newly approved student (e.g., Yoyo `9696969698`)** | Generates `STC-` + last 6 digits (`STC-969698`), or `STC-969698-2`, `STC-969698-3` on collision. Stored permanently in `student_profiles.student_code`. |

---

## 4. Runtime Verification

- Checked `ps aux | grep -E "vite|wrangler|workerd|dev:all"` and `lsof -i :5173 -i :8787`: **no Vite or Wrangler/Workerd processes are currently running** (`NO_LISTENERS`).
- Starting `npm run dev:all` now will load the latest Stage 17E.10 Worker and Vite code cleanly.

---

## 5. Username Display Locations Verified

1. **Admission Confirmation Response (`admissions.service.ts:2244,2250`):** Returns `studentCode` and `credentials.username = studentCode`.
2. **Admin Admission Details (`admissions.service.ts:807`):** Returns `linkedStudent.studentCode` directly from `student_profiles.student_code`.
3. **Student Login Credentials UI (`admissions-qr-panel.tsx:3763-3783`):** Renders `{detail.linkedStudent.studentCode}` under `Username (Student Code)` and copies `detail.linkedStudent!.studentCode`.
4. **Invitation Email (`admissions.service.ts:2814-2818`):** Sends `Username: ${input.studentCode ?? ''}`.
5. **Student Profile (`admissions.repository.ts:1890,1901`):** Returns `studentCode: prof.studentCode` and `applicationRef: apps[0]?.applicationRef ?? null` as distinct fields.
6. **Student Login Authentication (`tenant-auth.repository.ts:128-144`):** Matches `studentProfiles.studentCode` directly (supporting both `STC-969698` and legacy `STU-266853`).

---

## 6. Recommended Minimal Fix

- **No code change is required.** Stage 17E.10 is functioning as designed.
- Start `npm run dev:all` freshly and confirm Yoyo (`APP-202612-917966`) when ready to verify **`STC-969698`** live.
