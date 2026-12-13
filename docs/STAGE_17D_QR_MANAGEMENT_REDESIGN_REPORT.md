# STAGE 17D — QR Management UI Redesign & Campaign Delete Functionality Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Status:** Implemented & Verified (awaiting manual localhost review)  
**Target Page:** `/hostel/:hostelSlug/admin/admissions` → `QR Management`

---

## 1. Summary of Changes

### Task 1 — Hide Admission Alerts in QR Management
- Updated `src/features/hostel-admin/admissions-qr-panel.tsx` so the `Unread Admission Alerts` banner renders only when `subTab === 'applications' && unreadAlerts.length > 0`.
- Admission alerts remain visible in `Applications Queue`, and no alert records are deleted or modified.

### Task 2 — Redesigned Permanent Hostel Registration QR
- Redesigned the `Hostel Registration QR` section in `src/features/hostel-admin/admissions-qr-panel.tsx` with:
  - Large, sharp `QrPreviewTile` (`size="lg"`) inside a rounded white frame.
  - Gradient icon container, `ACTIVE` / `PAUSED` status badge, and clear subtitle.
  - Pastel metric cards for **Submissions**, **Last Submission**, and **Prior Rotations**.
  - Registration URL panel with **Copy**, **Open Form**, and **Download PNG** actions.
  - **Pause / Resume** and **Rotate Permanent QR** actions (with confirmation prompt; strictly no Delete button on Permanent QR).

### Task 3 & Task 4 — Redesigned Campaign QR Directory, Rotate & Safe Delete
- **Backend (`worker/src/modules/admissions/` & `worker/src/modules/routes/tenant-admissions.ts`):**
  - Added `deleteQrTokenById?(id: string): Promise<boolean>` and `publicToken` / `tokenHash` patch support to `AdmissionsStore` and `DrizzleAdmissionsRepository` (`admissions.repository.ts`), scoped strictly to `tokenType = 'CAMPAIGN'`.
  - Added `HostelAdmissionsService.rotateCampaignQr(qrId, actorUserId)` and `HostelAdmissionsService.deleteCampaignQr(qrId, actorUserId)` in `admissions.service.ts`:
    - `rotateCampaignQr` replaces the campaign `publicToken` and `tokenHash` in place (immediately invalidating the old QR registration link while preserving submissions/metadata) and rejects `PERMANENT` or `REVOKED` tokens.
    - `deleteCampaignQr` permanently deletes `CAMPAIGN` rows from `admission_qr_tokens` and explicitly blocks `PERMANENT` QR deletion (`400 PERMANENT_QR_PROTECTED`).
    - Because `student_applications.qr_token_id` uses `ON DELETE SET NULL` and applications preserve `campaign_name_snapshot` and `source_type`, deleting a campaign preserves 100% of existing student applications, student profiles, bed allocations, documents, history, and financial records with zero database migrations.
  - Registered `POST /admin/qr/campaigns/:qrId/rotate` and `DELETE /admin/qr/campaigns/:qrId` in `worker/src/modules/routes/tenant-admissions.ts`.
- **Frontend API Client (`src/lib/admissions-api.ts`):**
  - Added `rotateCampaignQr(qrId)` and `deleteCampaignQr(qrId)` to `createHostelAdmissionsApi`.
- **Frontend UI (`src/features/hostel-admin/admissions-qr-panel.tsx`):**
  - Redesigned **Create Campaign QR** and **Campaign QR Directory** cards with QR previews, status badges, Submissions / Created / Expires cards, Registration URL box, and **Copy URL**, **Open Form**, and **Download PNG** actions.
  - Status-based management buttons:
    - `ACTIVE`: **Pause**, **Rotate**, **Delete**
    - `PAUSED`: **Resume**, **Rotate**, **Delete**
    - `REVOKED`: **Delete**
  - Added **Delete Campaign QR** confirmation dialog showing the campaign name and explaining that the registration link will stop working immediately while existing student applications, profiles, bed allocations, and financial records remain preserved.
  - Added **Rotate Campaign QR** confirmation dialog.

---

## 2. Verification Results

Executed after all edits:
```bash
npm run typecheck && npm run worker:typecheck && npm run build && npm run worker:test
```
- `npm run typecheck`: **Passed** (`tsc -b --pretty false`)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit --pretty false && tsc -p tsconfig.tooling.json --noEmit --pretty false`)
- `npm run build`: **Passed** (`1709 modules transformed`, Vite production bundle built cleanly)
- `npm run worker:test`: **Passed** (`46 passed (46)` test files, `167 passed (167)` tests), including new `worker/tests/qr-management-17d.test.ts` (3 tests covering campaign rotate, safe campaign delete, permanent QR protection, linked application preservation, invalidation of deleted/rotated public links, frontend API client, and UI rules).

---

## 3. Files Modified / Added

- `worker/src/modules/admissions/admissions.repository.ts`
- `worker/src/modules/admissions/admissions.service.ts`
- `worker/src/modules/routes/tenant-admissions.ts`
- `src/lib/admissions-api.ts`
- `src/features/hostel-admin/admissions-qr-panel.tsx`
- `worker/tests/qr-management-17d.test.ts`
- `docs/STAGE_17D_QR_MANAGEMENT_REDESIGN_REPORT.md`
