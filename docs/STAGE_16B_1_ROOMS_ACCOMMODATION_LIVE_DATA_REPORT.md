# Stage 16B.1 — Rooms & Accommodation Simplification + Live Database Statistics Report

**Project:** Hostel Management SaaS (Project A — `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Branch:** `main`  
**Scope:** Hostel Admin Portal → Rooms & Accommodation  

---

## 1. Root Cause of Incorrect Room & Bed Counts

Live read-only inspection of Hostel-A (`sohail-student-residency`) `neondb` proved the exact cause of the `Rooms: 6` / `Beds: 11` mismatch:

1. **Unassigned Legacy Rooms & Beds Included in Frontend Counts:**  
   Hostel-A's `rooms` table contains **4** active rooms inside `KTK-building` (`101`, `102`, `201`, `202`, with **9** beds) plus **2** legacy `Main Block` rooms (`101` and `201` with `building_id IS NULL`, containing **2** beds `B1` and `B2`).
2. **Naive Frontend Summation:**  
   Previously, `src/features/hostel-admin/accommodations-pricing-panel.tsx` calculated `metrics` directly from `rooms.length` (6) and `beds.length` (11), without excluding `building_id IS NULL` unassigned legacy rooms, `INACTIVE` rooms, or rooms belonging to inactive buildings (`is_active = false`).
3. **Missing Backend Summary & `reservedRooms` Count:**  
   `GET /admin/accommodations` previously returned only `{ buildings, rooms, beds }` without an authoritative `summary` object, and `reservedRooms` was not computed anywhere.

---

## 2. Files Modified / Added

1. [`worker/src/modules/billing/billing.repository.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.repository.ts)
   - Added `listActiveBedReservations(now?: Date)` on `HostelBillingStore` and `DrizzleHostelBillingRepository` (queries `bed_reservations` where `status = 'ACTIVE'` and `expires_at > now`).
2. [`worker/src/modules/billing/billing.service.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/billing/billing.service.ts)
   - Added `HostelBillingService.getAccommodationsOverview()`, returning `{ buildings, rooms, beds, summary }`.
3. [`worker/src/modules/routes/tenant-billing.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/tenant-billing.ts)
   - Updated `GET /admin/accommodations` to call `billing.getAccommodationsOverview()`.
4. [`src/lib/hostel-billing-api.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/hostel-billing-api.ts)
   - Added `AccommodationSummaryDto` and updated `getAccommodations()` response type to include `summary?: AccommodationSummaryDto`.
5. [`src/features/hostel-admin/admin-portal-page.tsx`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/admin-portal-page.tsx)
   - Stored `accommodationSummary` from `api.getAccommodations()` and passed it to `AccommodationsPricingPanel`.
6. [`src/features/hostel-admin/accommodations-pricing-panel.tsx`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/hostel-admin/accommodations-pricing-panel.tsx)
   - Removed the separate `Fee Plans & Pricing Rules` tab, keeping only `Buildings, Rooms & Beds`.
   - Added a collapsible **Fee Plans & Pricing** section inside the main page containing all existing Fee Plan, Effective-Dated Pricing Rule, and Bulk Pricing forms/tables.
   - Wired the 6 statistics cards to use the authoritative backend `accommodationSummary` (including `reservedRooms`, `availableRooms`, `vacantBeds`, `reservedBeds`, `occupiedBeds`, and `occupancyPct`).
7. [`worker/tests/accommodations-stats-16b1.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/accommodations-stats-16b1.test.ts)
   - Added integration and SSR UI tests covering live stats accuracy, deletion refresh, reservation rules, tenant isolation, and single-tab + collapsible pricing UI.

---

## 3. Pricing Tab Removal & Consolidation Details

- Removed the top-level `Fee Plans & Pricing Rules` tab button from the page header; only the single primary `Buildings, Rooms & Beds` tab remains visible.
- Added a collapsible **Fee Plans & Pricing** section (`aria-expanded`) below the building/floor/room/bed hierarchy on the main page, displaying live counts (`X fee plans · Y pricing rules`) and toggling the full existing Fee Plans, Effective-Dated Pricing Rules, and Bulk Pricing UI without duplicating any forms or business logic.

---

## 4. Backend & Database Changes

- **No schema or migration changes** were needed (`rooms` and `beds` use physical deletion via `deleteRoomSafe` / `deleteBedSafe`, and `is_active` / `status = 'INACTIVE'` for deactivation).
- Added `HostelBillingService.getAccommodationsOverview()` and `DrizzleHostelBillingRepository.listActiveBedReservations()`, returned by `GET /admin/accommodations`.

---

## 5. How Active, Deleted, Reserved & Occupied Records Are Counted

Consistent with `HostelBillingService.getStudentManagementDashboard()`:

- **Active Buildings:** `buildings` with `isActive === true`.
- **Active Rooms:** `rooms` where `buildingId !== null`, `buildingId` belongs to an active building, and `status !== 'INACTIVE'`. Deleted rooms are permanently removed by `deleteRoomSafe()` and excluded immediately. Unassigned legacy rooms (`buildingId === null`) are excluded from active room totals and surfaced separately in `unassignedRoomsCount` / `Unassigned Rooms Detected`.
- **Active Beds:** `beds` whose `roomId` belongs to an active room (avoiding double-counting or orphaned/inactive room beds). Deleted beds are permanently removed by `deleteBedSafe()` and excluded immediately.
- **Reserved Beds:** Active beds where `status !== 'OCCUPIED' && status !== 'MAINTENANCE'` and (`status === 'RESERVED'` OR the bed has an `ACTIVE`, non-expired `bed_reservations` row).
- **Reserved Rooms:** Active rooms containing at least one reserved bed.
- **Occupied Beds:** Active beds with `status === 'OCCUPIED'`.
- **Vacant Beds:** Active beds with `status === 'VACANT'`, `assignedStudentId === null`, and no active reservation.
- **Occupancy %:** `totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0`.

---

## 6. Before-and-After Statistics (Live Hostel-A `neondb`)

| Metric | Before (16B) | After (16B.1) | Live DB Breakdown |
|---|---:|---:|---|
| Active Buildings | 1 | **1** | `KTK-building` (`is_active = true`) |
| Rooms | 6 | **4** | `101`, `102`, `201`, `202` (`4 available · 0 reserved`; 2 unassigned `Main Block` rooms tracked separately) |
| Beds | 11 | **9** | `4` occupied, `5` vacant, `0` reserved (`5 vacant · 0 reserved`) |
| Occupancy | 36% (`4 of 11`) | **44%** (`4 of 9`) | `Math.round(4 / 9 * 100) = 44%` |

---

## 7. Verification Results

Executed in `/Users/sohal/Downloads/testing-project/hostel-management`:

1. `npm run typecheck` — **PASSED** (exit code `0`)
2. `npm run worker:typecheck` — **PASSED** (exit code `0`)
3. `npm run build` — **PASSED** (`✓ built in 1.31s`)
4. `npm run worker:test` — **PASSED** (`39` test files passed, `152` tests passed)

---

## 8. Local Browser Verification Steps

1. Start local dev (`npm run dev:all`) and sign in to Hostel Admin (`http://localhost:5173/hostel/sohail-student-residency/admin`).
2. Open **Rooms & Accommodation** and verify:
   - Only one primary tab (**Buildings, Rooms & Beds**) is shown.
   - **Buildings** shows `1`, **Rooms** shows `4` (`4 available · 0 reserved`), **Beds** shows `9` (`5 vacant · 0 reserved`), and **Occupancy** shows `44%` (`4 of 9 occupied`).
   - Scroll down and expand **Fee Plans & Pricing** to verify fee plan and pricing rule creation/management work inline.
   - Click **Refresh** and test creating/deleting a test room or bed to confirm statistics update immediately.
   - Check mobile viewport (e.g. 375px width) to confirm 2-column KPI cards and no horizontal scrolling.

---

## 9. Remaining Issues

- None in code or tests. The 2 legacy `Main Block` unassigned rooms (`101` and `201`, `building_id IS NULL`) remain safely flagged in the `Unassigned Rooms Detected (2)` banner until the admin assigns or deletes them.
- Stopping here for Sohail's review before starting **Stage 16C**.
