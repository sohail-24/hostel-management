# Cloudflare R2 Storage Setup & Quota Architecture

**Document Status:** Stage 02C Service & Local Binding Implemented; Production Bucket Creation Awaiting Approval  
**Suggested Bucket Name:** `hostel-management-storage`  
**Service Implementation:** [worker/src/modules/storage/storage.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/storage/storage.service.ts)  

---

## 1. Bucket Configuration & Access Model (Pre-Creation Review)

| Property | Planned Configuration | Reason |
| :--- | :--- | :--- |
| **Bucket Name** | `hostel-management-storage` | Single centralized bucket shared across all hostels |
| **Location Hint** | **Asia-Pacific (`APAC`)** | Aligns storage proximity with India user base and Singapore Neon region |
| **Public Access (`r2.dev` / Custom Public Domain)** | **DISABLED (Private Bucket Only)** | Student photos, admission IDs, and payment receipts are private PII/financial records |
| **Worker Access Mechanism** | Cloudflare Workers **R2 Bucket Binding** (`env.HOSTEL_STORAGE`) | Workers authenticate internally via binding; zero R2 S3 access keys or secrets are ever sent to browsers |
| **Storage Class** | Standard | Frequent reads/writes for student photos, documents, and receipts |

---

## 2. Security & Tenant Isolation Model

- **Key Prefixing (`hostel-a/students/...`, `hostel-a/documents/...`):** Derived exclusively from the server-resolved `TenantContext.r2StoragePrefix`.
- **Prefixes Are Not Security:** Every upload, download, metadata read, and deletion passes through `HostelStorageService`:
  - Rejects traversal keys (`..`, `\`, leading `/`, null bytes).
  - Enforces `actor.tenantId === tenantContext.tenantId`.
  - Enforces RBAC: `STUDENT` users may only read/write/delete their own `students` and `admissions` objects (`customMetadata.ownerUserId === actor.userId`) and cannot upload `branding` or delete `receipts`/`documents`.
  - Enforces strict MIME allowlists (excluding `image/svg+xml` to prevent stored XSS), extension matching, and category size caps (2 MB images, 5 MB PDFs/documents).

---

## 3. Application-Level 10 GB Budget Enforcement

Cloudflare R2 does **not** automatically enforce a 10 GB hard cap on a bucket. To enforce the 10 GB shared budget (`10,737,418,240` bytes):
1. `hostels.r2_quota_bytes` and `hostels.r2_used_bytes` in the Platform Control Database track per-hostel storage usage with database `CHECK` constraints (`r2_used_bytes >= 0` and `r2_used_bytes <= r2_quota_bytes`).
2. `HostelStorageService` checks **both** the hostel's individual quota and the 10 GB platform-wide sum (`PLATFORM_SHARED_R2_BUDGET_BYTES`) before calling `R2Bucket.put()`.
3. Usage is incremented after upload (with object deletion rollback if quota accounting fails) and decremented after delete.

---

## 4. Production Bucket Creation Steps (Awaiting Approval)

Once approved:
1. In **Cloudflare Dashboard → R2 Object Storage → Create bucket**:
   - Name: `hostel-management-storage`
   - Location: `Asia-Pacific (APAC)`
   - Leave **Public Access** disabled.
2. Confirm bucket creation so we can bind it cleanly under `[env.production]` / staging environments in `wrangler.toml` when authorized.
