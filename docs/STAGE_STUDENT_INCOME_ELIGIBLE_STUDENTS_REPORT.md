# Stage: Student Income — Show Only Active, Assigned Students Report

## 1. Scope & Safety
- **Project Path (Project A only):** `/Users/sohal/Downloads/testing-project/hostel-management`
- **Project B Status:** Untouched.
- **Database Migration Required:** **No.** No live Hostel-A records or historical invoices/payments/audit logs were modified.

## 2. Eligibility Filtering Rules
A student is eligible for **Student Income** monitoring and **Record Student Payment** only when ALL of the following hold:
1. `residencyStatus === 'ACTIVE'`
2. `accountStatus === 'ACTIVE'` (excludes `APPLICANT`, `CHECKED_OUT`, `SUSPENDED`, `INVITED`, `ARCHIVED`)
3. At least one `OCCUPIED` bed in `beds` assigned to `studentId` whose `roomId` exists in `rooms` and `room.status !== 'INACTIVE'`, and whose `buildingId` (if set) exists in `buildings` and `building.isActive === true`.

Historical `incomeSummary` totals (`totalStudentInvoicedPaise`, `totalCapturedStudentPaymentsPaise`, `outstandingStudentFeesPaise`) and audit logs remain preserved.

## 3. Files Modified
1. [worker/src/modules/finance/finance.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/finance/finance.service.ts):
   - Added `isStudentEligibleForIncome(...)` helper and filtered `studentIncome` in `getOverviewAndReports`.
   - Added `assertStudentInvoiceEligible(feeRecordId)` to reject payments (`409 STUDENT_INELIGIBLE`) for ineligible students.
2. [worker/src/modules/routes/tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts):
   - Enforced `finance.assertStudentInvoiceEligible(feeRecordId)` in `POST /admin/payments/offline`.
3. [src/features/hostel-admin/finance/student-income-tab.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/finance/student-income-tab.tsx):
   - Filtered the **Record Student Payment → Student Invoice** dropdown to unpaid invoices belonging to eligible students (`eligibleStudentIds`).
4. [worker/tests/student-payment-simplification-11.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/student-payment-simplification-11.test.ts):
   - Added regression tests covering active+assigned inclusion, rejected/deleted/unassigned/stale-room exclusion, historical totals preservation, and `409 STUDENT_INELIGIBLE` backend guard.

## 4. Verification Results
- `npm run typecheck`, `npm run worker:typecheck`, `npm run build`, and `npm run worker:test` executed after final edits (see latest command results in conversation).
