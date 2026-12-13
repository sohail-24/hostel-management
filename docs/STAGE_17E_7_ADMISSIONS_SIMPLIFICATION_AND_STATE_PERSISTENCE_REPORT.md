# Stage 17E.7 — Admissions Simplification, Join-Date Billing & Application State Persistence Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Date:** 2026-12-13  
**Status:** Completed and Verified

---

## 1. Summary of Changes

### 1.1 Admission Form & Live Fee Review Simplification
- **File:** `src/features/hostel-admin/admissions-qr-panel.tsx`
- Removed unnecessary inputs from the admission allocation form:
  - `First Invoice Due Date` (`allocDueDate` state and input removed)
  - `Admission & Allocation Remarks (Optional)` (`approveNotes` state and input removed)
- Removed pro-rata UI clutter from **Live Admission, Accommodation & Fee Review**:
  - Removed the `Pro-Rata` badge from the review header
  - Removed the `First Invoice Amount` card and pro-rata remaining-days explanation
  - Replaced with a clean **Residency Start Date** + **Next Monthly Payment Date** summary and the three-column **Advance Payment Summary** (`Requested Advance`, `Advance Received`, `Outstanding Advance`).
- Preserved all underlying backend invoice and advance payment calculations.

### 1.2 Join-Date Anchored Monthly Payment Date
- **Files:**
  - `worker/src/modules/billing/proration.ts` (`computeRecurringMonthlyPaymentDate(joinIsoDate, monthsAhead)`)
  - `worker/src/modules/admissions/admissions.service.ts` (`nextMonthlyPaymentDate` in `previewAdmissionAllocation`, and default `dueDate` in `confirmAdmissionAndAllocateBed`)
  - `src/lib/admissions-api.ts` (`nextMonthlyPaymentDate?: string` on `AdmissionPreviewDto`)
  - `src/features/hostel-admin/admissions-qr-panel.tsx` (`computeNextMonthlyPaymentDate` fallback for display)
- Anchors recurring monthly payment dates to the student's **Residency Start Date** (e.g., `2026-12-13` → `2027-01-13` → `2027-02-13` → `2027-03-13`), clamping end-of-month dates (`Jan 31` → `Feb 28`/`Feb 29` → `Mar 31`) in UTC while preserving the original joining day anchor.

### 1.3 Application Selection & Draft State Persistence
- **File:** `src/features/hostel-admin/admissions-qr-panel.tsx`
- Replaced ephemeral `useState` for `selectedId` with URL query parameter persistence (`?applicationId=...`) via `useSearchParams()`. Refreshing the browser keeps the administrator on the currently opened application.
- Updated `handleSaveAdvanceRequest` and `handleRecordAdvancePayment` to update `detail.advanceSummary` and `allocPreview.advanceSummary` in place instead of calling `loadDetail(id)`, preventing accidental loss of Building, Floor, Room, Bed, and Price selections when saving or recording advance payments.
- Added live-validated `sessionStorage` draft persistence (`adm-alloc-draft:<hostelSlug>:<applicationId>`) for Building, Floor, Rooms, Beds, Billing Cycle, Residency Start Date, Final Agreed Price, and Adjustment Reason:
  - Drafts are validated against fresh `getApplicationAllocationOptions(id)` data on reload.
  - If previously selected beds are no longer available, invalid beds are stripped and `allocRestoreWarning` is displayed.
  - Drafts are cleared when admission is confirmed or an application is deleted.

### 1.4 Multi-Room Selection Checkboxes
- **File:** `src/features/hostel-admin/admissions-qr-panel.tsx`
- Converted **3. Select Room \*** from single-select `role="radiogroup"` / `role="radio"` to multi-select `role="group"` / `role="checkbox"` (`allocRoomIds: string[]`).
- Selecting multiple rooms displays eligible beds across all selected rooms under **4. Available Beds \***; deselecting a room removes only that room's beds from `allocBedIds`.

---

## 2. Verification Results

- **Frontend TypeScript Check (`npm run typecheck`):** Passed (`tsc -b --pretty false`, exit code 0).
- **Worker TypeScript Check (`npm run worker:typecheck`):** Passed (`tsc --noEmit` + `tsconfig.tooling.json`, exit code 0).
- **Frontend Production Build (`npm run build`):** Passed (`vite build`, 1709 modules transformed, exit code 0).
- **Worker Test Suite (`npm run worker:test`):** Passed — **47 test files passed (47), 177 tests passed (177)**, including Stage 17E.7 regression tests in `worker/tests/applications-queue-17e.test.ts`:
  - Removed fields and pro-rata UI assertions
  - `computeRecurringMonthlyPaymentDate` anchor, end-of-month clamping, and leap-year tests
  - URL `?applicationId=` persistence, in-place Advance Save/Record without `loadDetail`, `sessionStorage` live-validated draft restore + unavailable-bed warning, and multi-room selection assertions.
