# Stage 17E.13 — Student Photograph Upload Quality & Resolution Improvement Report

**Project:** Hostel Management SaaS (Project A: `/Users/sohal/Downloads/testing-project/hostel-management`)  
**Date:** 2026-12-13  
**Status:** Completed and Verified

---

## 1. Root Cause Analysis

Inspection of the complete upload, storage, and display pipeline (`public-register-page.tsx` → `tenant-admissions.ts` → `admissions.service.ts` → `storage.service.ts` → `admissions-qr-panel.tsx` & `student-portal-page.tsx`) confirmed:

1. **No client-side or server-side canvas/JPEG compression existed in code:** `public-register-page.tsx` already sent the raw `File` via `multipart/form-data`, and `admissions.service.ts` stored the exact `Uint8Array` bytes in Cloudflare R2 (`putObject`) or `TENANT_DB_PRIVATE`.
2. **Actual causes of perceived quality loss & UX issues:**
   - **Admin Preview Modal CSS Upscaling (`admissions-qr-panel.tsx:4202`):** The preview `<img>` used `max-h-[65vh] w-full rounded-lg object-contain`, forcing small/portrait student photos (e.g., 300×400px) to stretch across the full modal width (`max-w-3xl` ≈ 768px), causing browser upscaling blur.
   - **Tight 2 MB File-Size Limit (`MAX_ADMISSION_DOC_BYTES = 2 * 1024 * 1024`):** Unedited smartphone camera photos routinely exceed 2 MB (typically 2.5–4.5 MB), forcing applicants to pre-compress or screenshot photos via messaging apps before uploading.
   - **Missing Step 4 Preview, MIME Validation & Progress Feedback (`public-register-page.tsx`):** Applicants had no visual preview, no pixel-dimension readout, no client-side MIME check before advancing, and no upload status indicator during submission.
   - **Missing Inline Photo Preview on Student Profile (`student-portal-page.tsx`):** **My Documents** only rendered text and an `Open / Preview` link without an inline photograph thumbnail.

---

## 2. Files Inspected & Modified

### Files Inspected
- `src/features/public-admission/public-register-page.tsx`
- `src/features/hostel-admin/admissions-qr-panel.tsx`
- `src/features/student/student-portal-page.tsx`
- `src/lib/admissions-api.ts`
- `worker/src/modules/admissions/security.ts`
- `worker/src/modules/admissions/admissions.service.ts`
- `worker/src/modules/admissions/admissions.repository.ts`
- `worker/src/modules/routes/tenant-admissions.ts`
- `worker/src/modules/storage/storage.service.ts`

### Files Modified
- `worker/src/modules/admissions/security.ts`
- `worker/src/modules/admissions/admissions.service.ts`
- `src/features/public-admission/public-register-page.tsx`
- `src/features/hostel-admin/admissions-qr-panel.tsx`
- `src/features/student/student-portal-page.tsx`
- `worker/tests/student-photo-upload-17e13.test.ts` (new regression test suite)

---

## 3. Exact Changes

1. **5 MB Original-Quality Limit (`worker/src/modules/admissions/security.ts`, `admissions.service.ts`):**
   - Updated `MAX_ADMISSION_DOC_BYTES` from `2 * 1024 * 1024` (2 MB) to `5 * 1024 * 1024` (5 MB) so unedited smartphone JPEG/PNG/WebP photographs can be uploaded directly without external compression, while remaining well within Cloudflare Workers and R2 single-PUT limits.
   - Reused `MAX_ADMISSION_DOC_BYTES` in `getPublicRegistrationMeta` (`admissions.service.ts:444`).

2. **Public Registration Step 4 & 5 Enhancements (`src/features/public-admission/public-register-page.tsx`):**
   - Added `ALLOWED_PHOTO_MIMES` (`image/jpeg`, `image/png`, `image/webp`) and non-empty file validation in `validateFile` with immediate `onChange` feedback.
   - Added `URL.createObjectURL(photoFile)` preview (with `URL.revokeObjectURL` cleanup), natural pixel dimension readout (`width × height px`), formatted file size (`KB`/`MB`), **Remove** button, Step 5 review thumbnail, and `Uploading original photograph & submitting application...` status message.
   - Zero canvas resizing or re-encoding; original `File` bytes are uploaded verbatim.

3. **Admin Preview Modal Fix (`src/features/hostel-admin/admissions-qr-panel.tsx`):**
   - Updated preview `<img>` class from `max-h-[65vh] w-full rounded-lg object-contain` to `max-h-[65vh] max-w-full w-auto h-auto rounded-lg object-contain` so portraits display at their crisp natural resolution without forced horizontal stretching.

4. **Student Profile Photograph Thumbnail (`src/features/student/student-portal-page.tsx`):**
   - Added an inline crisp thumbnail (`h-14 w-14 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain`) using `studentApi.getDocumentUrl(doc.id)` in **Profile → My Documents**.

---

## 4. Before-and-After & R2 Storage Behaviour

- **Before:** Raw `File` bytes were stored in R2 (up to 2 MB), but Admin Preview stretched small portraits (`w-full`), Student Profile lacked an inline image preview, Step 4 lacked preview/MIME checks/dimensions, and > 2 MB smartphone photos were rejected.
- **After:** Original JPEG, PNG, and WebP bytes (up to 5 MB) are validated by both MIME type and binary magic-byte header signature, stored verbatim in private Cloudflare R2 (`hostels/<tenantId>/admissions/<applicationId>/<docId>-<safeFileName>`) with exact `Content-Type`, and served via authenticated routes with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store` without CSS upscaling blur.

---

## 5. Verification Results

- `npm run typecheck`: **Passed** (`tsc -b --pretty false`, exit code 0)
- `npm run worker:typecheck`: **Passed** (`tsc --noEmit` + `tsconfig.tooling.json`, exit code 0)
- `npm run build`: **Passed** (`vite build`, 1709 modules transformed, exit code 0)
- `npm run worker:test`: **Passed** — **48 test files passed (48), 184 tests passed (184)**
  - `worker/tests/student-photo-upload-17e13.test.ts` (3 tests):
    1. Byte-for-byte preservation of JPEG, PNG (including `1200×1600` IHDR dimensions), and WebP in mock R2 `putObject`/`getObject` and `downloadAuthorizedDocument` with exact MIME types.
    2. Rejection of invalid MIME types (`application/pdf`), spoofed signatures (`INVALID_FILE_SIGNATURE`), empty files (`INVALID_INPUT`), and oversized files `> 5 MB` (`FILE_TOO_LARGE`, 413).
    3. Verification that `public-register-page.tsx` uses no `toDataURL`/`toBlob`, `admissions-qr-panel.tsx` uses `max-w-full w-auto h-auto object-contain`, and `student-portal-page.tsx` renders `studentApi.getDocumentUrl(doc.id)`.

---

## 6. Remaining Limitations & Local Verification Instructions

- R2 storage tests ran against an in-memory `putObject`/`getObject` mock in Vitest; live Cloudflare R2 upload/retrieval requires running `npm run dev:all` with valid R2 bindings.
- **Local verification:**
  1. Run `npm run dev:all` in `/Users/sohal/Downloads/testing-project/hostel-management`.
  2. Open the Permanent Hostel Registration QR link, upload a high-resolution JPEG, PNG, or WebP photograph (up to 5 MB) in Step 4 of 5, and confirm the preview, dimensions, and size appear clearly.
  3. Submit the application and inspect the photograph in **Hostel Admin → Admissions & QR → Applications Queue → Uploaded Documents → View** and in **Student Portal → Profile → My Documents**.
