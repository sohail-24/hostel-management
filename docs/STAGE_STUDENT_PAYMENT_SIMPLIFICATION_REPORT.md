# Stage: Simplify Student Income — Record Student Payment Report

## 1. Scope & Safety
- **Project Path (Project A only):** `/Users/sohal/Downloads/testing-project/hostel-management`
- **Project B Status:** Untouched.
- **Database Migration Required:** **No.** Existing schema (`student_payments`, `student_fee_records`, `financial_accounts`, `account_transactions`, `financial_audit_logs`) already supports all required fields. No live Hostel-A records were modified.

## 2. Files Modified / Added
1. [worker/src/modules/finance/finance.types.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/finance/finance.types.ts) & [worker/src/modules/finance/finance.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/finance/finance.repository.ts): Added `recordStudentPaymentCredit` to idempotently credit `account_transactions` (`sourceType: 'STUDENT_PAYMENT'`).
2. [worker/src/modules/finance/finance.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/finance/finance.service.ts): Added `resolveAccountForStudentPayment` and `creditStudentPaymentToAccount` (reusing `resolveOrCreateDefaultCashAccount` for Cash).
3. [worker/src/modules/billing/payment-gateway.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/payment-gateway.service.ts): Made `referenceCode` optional in `recordOfflinePayment`, enforced `amountPaise <= remainingPaise` (`400 EXCEEDS_OUTSTANDING`) and `remainingPaise > 0` (`409 INVOICE_ALREADY_PAID`), added `paymentDate` and `idempotencyKey` duplicate protection.
4. [worker/src/modules/routes/tenant-billing.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts): Updated `POST /admin/payments/offline` to resolve/validate the payment account and credit `account_transactions` when recording a student payment.
5. [src/lib/hostel-billing-api.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/hostel-billing-api.ts), [src/features/hostel-admin/invoices-audit-panel.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/invoices-audit-panel.tsx), and [src/features/hostel-admin/finance/student-income-tab.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/finance/student-income-tab.tsx): Simplified **Record Student Payment** to 5 essential fields with auto-prefilled outstanding amount, large Cash/Bank/UPI buttons, conditional Bank/UPI account dropdowns, inline field validation, and duplicate-submit protection.
6. [worker/tests/student-payment-simplification-11.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/student-payment-simplification-11.test.ts): Added comprehensive regression tests.

## 3. Before / After Workflow
- **Before:** Selecting an invoice left the amount empty, required a mandatory receipt/UTR reference even for Cash, used a plain `<select>` for method, did not prefill outstanding balance, and did not credit `financial_accounts`.
- **After:**
  1. Selecting an unpaid invoice automatically prefills its remaining outstanding balance.
  2. **Cash** is selected by default with no account dropdown; backend automatically resolves or creates `'Cash in Hand'` and credits it.
  3. **Bank** shows only active `BANK` accounts (required); **UPI** shows only active `UPI` accounts (required).
  4. **Payment Date** defaults to today; **Receipt / UTR Reference** is optional.
  5. Overpayments (`> outstanding`), zero/negative amounts, and duplicate submissions are rejected.

## 4. Verification Results
- Verified via `npm run typecheck`, `npm run worker:typecheck`, `npm run build`, and `npm run worker:test` (see latest run results in conversation).
