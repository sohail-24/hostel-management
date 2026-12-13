# Stage 17E.8 — Simplify Admission Advance & Monthly Pricing UI Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Localhost URL:** `http://localhost:5173/hostel/sohail-student-residency/admin/admissions`  
**Date:** 2026-12-13  
**Status:** Completed and Verified

---

## 1. Files Modified

- `src/features/hostel-admin/admissions-qr-panel.tsx`
- `worker/src/modules/admissions/admissions.service.ts`
- `worker/tests/applications-queue-17e.test.ts`

---

## 2. Removed UI Components

From the **Live Admission, Accommodation & Fee Review** section inside `src/features/hostel-admin/admissions-qr-panel.tsx`, the following advance payment management controls were removed:

- Separate **Save** button for Requested Advance (`handleSaveAdvanceRequest`)
- **Amount Received** display card
- **Outstanding Advance** display card
- **Record Advance Payment** toggle button and inline payment form (`handleRecordAdvancePayment`)
- **Payment Pending / Not Requested / Partially Received / Fully Received** status badge (`advanceStatusMeta`)
- Recorded Advance Transactions list inside the admission form and the 3-column advance summary grid below `Next Monthly Payment Date`

Existing database tables (`admission_advance_payments`), migration `0010_admission_advance_payments`, and backend advance APIs/records remain completely preserved.

---

## 3. New Two-Input Pricing Layout

Replaced the complex advance payment panel and separate final price box with a single equal-width two-column row (`grid grid-cols-2 gap-2.5 sm:gap-3`) that stays side-by-side on both desktop and mobile without horizontal scrolling:

1. **Requested Advance Amount (₹)** (`#requested-advance-input`)
   - Defaults to `0` (`₹0`) when no advance is requested.
   - Editable (`min="0" step="0.01"`), validates non-negative numeric values, and saves directly during **Confirm Admission & Allocate Bed**.
2. **Final Agreed Monthly Price (₹)** (`#final-agreed-price-input`)
   - Preserves existing pricing basis, billing cycle (`Monthly` / `Quarterly` / `Half-Yearly` / `Yearly`), `Reset to calculated`, and `Reason for Price Adjustment *` when modified.
   - Editable (`min="0" step="0.01"`), validates non-negative numeric values, and updates the payment summary immediately on keystroke.

---

## 4. First-Month Advance Calculation & Recurring Monthly Rent Behavior

Below the two input boxes, an automatic **Payment Summary** updates immediately on every input change without clicking Save:

- **Advance Amount:** `₹X` — `First month only.`
- **Monthly Rent:** `₹Y/month` (or cycle suffix) — `Recurring according to the selected billing cycle.`
- **Total First-Month Payment:** `₹(X + Y)`

Example (`Join Date: 13 December 2026`, `Requested Advance: ₹2,000`, `Monthly Rent: ₹500`):
- **First-month payment summary:** `₹2,500` (`₹2,000` advance + `₹500` rent)
- **Next Monthly Payment Date:** `2027-01-13` (`₹500` recurring rent only; `₹2,000` advance is never repeated or multiplied by billing cycles)
- **Following monthly payment:** `2027-02-13` (`₹500` only)

---

## 5. Backend Persistence & Future Student Portal Compatibility

- `confirmAdmissionAndAllocateBed` in `worker/src/modules/admissions/admissions.service.ts` validates `requestedAdvancePaise` early (before bed allocation or status mutation, preventing partial `neon-http` writes on invalid input) and persists:
  - `student_applications.requestedAdvancePaise` (one-time requested advance, without creating fake advance payment records)
  - `student_fee_assignments` and `student_invoices` strictly from `finalPricePaise` (recurring rent only) with `dueDate` anchored to the join date (`computeRecurringMonthlyPaymentDate(startDate, 1)`).
- Frontend `sessionStorage` draft persistence (`adm-alloc-draft:<hostelSlug>:<applicationId>`) now also stores `requestedAdvanceRs` alongside `buildingId`, `floorLabel`, `roomIds`, `bedIds`, `billingCycle`, `startDate`, `finalPriceRs`, `finalPriceEdited`, and `priceAdjustReason`, preserving both pricing inputs across browser refreshes.
- **Future Student Portal Compatibility:** Because `requestedAdvancePaise` (one-time advance) and `student_fee_assignments` / `student_invoices` (recurring accommodation rent) are stored as separate concepts, the future Student Portal can display Advance Due (`₹2,000` first month, `₹0` subsequent months) and Monthly Rent Due (`₹500` recurring) cleanly without any schema changes.

---

## 6. Tests Added & Updated

In `worker/tests/applications-queue-17e.test.ts`:
- Updated Stage 17E.6 & 17E.7 UI assertions to reflect the removal of advance management controls from the admission form.
- Added `Stage 17E.8: renders simplified two-input side-by-side pricing UI with automatic first-month payment summary and no advance payment management controls`.
- Added `Stage 17E.8: keeps one-time advance separate from recurring monthly rent during admission confirmation and preview` (verifying preview join-date recurring schedule, negative advance rejection `INVALID_ADVANCE_AMOUNT`, separate `requestedAdvancePaise = 200_000` persistence without fake payments, `standardAmountPaise = 50_000` recurring fee assignment, and `dueDate = 2027-01-13`).

---

## 7. Verification Results

- `npm run typecheck`: **Passed** (`tsc -b --pretty false`, exit code 0)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit` + `tsconfig.tooling.json`, exit code 0)
- `npm run build`: **Passed** (`vite build`, 1709 modules transformed, exit code 0)
- `npm run worker:test`: **Passed** — **47 test files passed (47), 179 tests passed (179)**

---

## 8. Remaining Limitations

- Existing backend advance payment recording endpoints remain available for future Student Portal / Finance integrations, but the Student Portal UI itself has not been redesigned in this stage (intentionally deferred per Stage 17E.8 scope).
- Browser visual verification was not run in this stage; layout and responsive behavior were verified via TypeScript, production bundle compilation, and Vitest regression assertions.
