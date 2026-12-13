# STAGE 17E.6 — Room Selection & Advance Payment Management Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Status:** Implemented & Verified (migration `0010_admission_advance_payments` created & registered; not executed against live Hostel-A Neon)  
**Target URL:** `http://localhost:5173/hostel/sohail-student-residency/admin/admissions`

---

## 1. Objective

1. Replace the **3. Room \*** dropdown with single-selection checkbox-style room cards consistent with Available Beds cards.
2. Introduce customizable **Advance Payment Management** inside **Live Admission, Accommodation & Fee Review** (immediately above **Final Agreed Monthly Price (₹)**) with persistent backend storage, payment recording, status tracking, and audit logging.

---

## 2. Previous Implementation Analysis

- Room selection used `<select id="alloc-room-select">` inside `src/features/hostel-admin/admissions-qr-panel.tsx`.
- `student_applications` had no column or transaction table for advance requests or advance payments.

---

## 3. Room Selection Changes

- Replaced the Room `<select>` with **3. Select Room \*** (`role="radiogroup"` / `role="radio"`, `aria-checked={selected}`) in a responsive grid (`grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3`).
- Each card shows a checkbox-style visual indicator, Room number (`Room {r.roomNumber}`), Room type & floor (`{r.roomType} · {r.floorLabel || 'Ground'}`), and availability (`{r.availableBedsCount}/{r.capacity} Available`).
- Selecting a room highlights it (`border-indigo-600 bg-indigo-50`), deselects the previous room, and clears `allocBedIds`, `allocFinalPriceEdited`, `allocPreview`, and `confirmExplicit`.
- Changing Building or Floor continues to reset `allocRoomId` and `allocBedIds`; all policy, gender, and legacy-room filters remain intact.

---

## 4. Advance Payment Functionality & Status

- Added **Advance Payment (₹)** inside **Live Admission, Accommodation & Fee Review** immediately above **Final Agreed Monthly Price (₹)**:
  - **Requested Advance Amount**: editable non-negative integer input (defaults to ₹0) with **Save** action (`PATCH /admin/applications/:applicationId/advance-request`).
  - **Amount Received**: read-only sum of recorded payment transactions.
  - **Outstanding Advance**: computed server-side and client-side as `max(0, Requested - Received)`.
  - **Status Badge**:
    - `NOT REQUESTED` (requested ₹0, received ₹0)
    - `PAYMENT PENDING` (requested > 0, received ₹0)
    - `PARTIALLY RECEIVED` (0 < received < requested)
    - `FULLY RECEIVED` (received >= requested > 0)
  - **Record Advance Payment**: inline form supporting payment amount, date, method (`CASH`, `BANK_TRANSFER`, `UPI_MANUAL`), optional reference number, optional remarks, and idempotency key (`POST /admin/applications/:applicationId/advance-payments`), plus a compact list of recorded advance transactions.
- **Confirmation Integration:**
  - Confirmation summary displays Requested Advance, Advance Received, Outstanding Advance, Final Agreed Monthly Price, and First Invoice Amount separately.
  - Requested advance never counts as received revenue, never alters monthly accommodation pricing, and never adds to or deducts from the first invoice.

---

## 5. Backend, Database & Migration Details

- **Migration:** `0010_admission_advance_payments` (`worker/drizzle/hostel/migrations/0010_admission_advance_payments.sql`), registered in `worker/src/database/hostel/migrations.ts` (`idx: 10`), added `'application_advance_payments'` to `EXPECTED_HOSTEL_TABLES` in `worker/src/modules/databases/health.service.ts`, and updated `worker/src/database/hostel/schema.ts`:
  - `student_applications.requested_advance_paise` (`integer NOT NULL DEFAULT 0`)
  - `application_advance_payments` table (`id`, `application_id`, `student_id`, `amount_paise > 0`, `currency`, `payment_date`, `payment_method`, `reference_number`, `remarks`, `idempotency_key`, `recorded_by_user_id`, `created_at`, unique index on `(application_id, idempotency_key)`).
- **Security & Validation:**
  - Endpoints protected by `adminGuard` and `requireCsrf`.
  - Server-side validation rejects negative advance (`INVALID_ADVANCE_AMOUNT`), payment when requested advance is ₹0 (`ADVANCE_NOT_REQUESTED`), overpayment (`PAYMENT_EXCEEDS_REQUESTED`), lowering requested advance below received (`ADVANCE_BELOW_RECEIVED`), invalid payment methods, and duplicate `idempotencyKey` (`DUPLICATE_PAYMENT`).
  - Appends `ADVANCE_REQUEST_UPDATED` and `ADVANCE_PAYMENT_RECORDED` entries to `application_history`.

---

## 6. Files Modified / Added

- `worker/drizzle/hostel/migrations/0010_admission_advance_payments.sql` (new)
- `worker/src/database/hostel/schema.ts`
- `worker/src/database/hostel/migrations.ts`
- `worker/src/modules/databases/health.service.ts`
- `worker/src/modules/admissions/admissions.repository.ts`
- `worker/src/modules/admissions/admissions.service.ts`
- `worker/src/modules/routes/tenant-admissions.ts`
- `src/lib/admissions-api.ts`
- `src/features/hostel-admin/admissions-qr-panel.tsx`
- `worker/tests/applications-queue-17e.test.ts`
- `worker/tests/migration-health-07.test.ts`
- `docs/STAGE_17E_6_ROOM_SELECTION_ADVANCE_PAYMENT_MANAGEMENT_REPORT.md` (new)

---

## 7. Verification Results

Executed after the final edit:
- `npm run typecheck`: **Passed** (`tsc -b --pretty false`)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit --pretty false && tsc -p tsconfig.tooling.json --noEmit --pretty false`)
- `npm run build`: **Passed** (`1709 modules transformed`)
- `npm run worker:test`: **Passed** (`47 passed (47)` test files, `174 passed (174)` tests)

---

## 8. Localhost Testing Instructions & Known Limitations

- **Note on Live Database:** Migration `0010_admission_advance_payments` has been created and registered in code, and verified by unit/health tests, but has **not** been executed against live Hostel-A Neon. Until `0010` is applied to Hostel-A (after taking a Neon snapshot), live advance-payment DB queries against Hostel-A would require the new column/table.
- **Localhost URL:** `http://localhost:5173/hostel/sohail-student-residency/admin/admissions`
