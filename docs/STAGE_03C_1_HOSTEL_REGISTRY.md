# Stage 03C.1 — Super Master Hostel Registry Architecture

**Document Status:** Implemented & Verified  
**Frontend UI:** [hostel-registry-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/hostel-registry-dashboard.tsx), [hostel-registry-modals.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/components/hostel-registry-modals.tsx)  
**Backend Module:** [registry.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/registry.service.ts), [registry.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/registry.repository.ts), [onboarding.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/onboarding.ts)  
**Backend Routes:** [hostels.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/hostels.ts)  

---

## 1. Architectural Scope

Stage 03C.1 replaces the Super Master **Hostel Registry** sidebar module placeholder in [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx) with a full Hostel Registry & Onboarding management interface while preserving the Stage 03B **Control Plane** database dashboard ([combined-database-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/combined-database-dashboard.tsx)).

Key architectural invariants preserved:
- **Multi-Database Isolation (Option B):** Platform Control Database (`hostel-platform-control`) stores only hostel metadata, custom domain mappings, encrypted database references, and control-plane audit logs—never operational student or warden records.
- **Manual Neon Provisioning:** No automated Neon project creation is performed; Super Master registers manually created Neon PostgreSQL URLs.
- **Admin Bootstrap Boundary:** Initial Hostel Admin creation in each tenant's independent database is deferred to Stage 03C.2; readiness status (`readyForAdminBootstrap`) indicates when a hostel's Neon database is connected and schema-compatible.

---

## 2. Control Database Migration (`0004_flashy_power_pack.sql`)

Inspecting [schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts) revealed existing core tables (`hostels`, `hostel_domains`, `database_configurations`, `database_health_checks`, `platform_audit_logs`) could be reused cleanly with targeted additions in [0004_flashy_power_pack.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0004_flashy_power_pack.sql):

- Added `hostel_onboarding_status` enum: `DRAFT`, `DATABASE_PENDING`, `DATABASE_CONNECTED`, `DOMAIN_PENDING`, `READY`, `ACTIVE`, `SUSPENDED`.
- Added columns on `hostels`: `contact_email`, `contact_phone`, `address`, and `onboarding_status` (default `'DRAFT'`, indexed via `hostels_onboarding_status_idx`).
- Altered `hostels.neon_project_ref` to drop `NOT NULL` so incomplete onboarding drafts (`DRAFT` / `DATABASE_PENDING`) can be saved cleanly without fabricating database references.
- Extended `HostelBrandingMetadata` (`hostels.branding_config` JSONB) with `secondaryColor` and `logoUrl`.

---

## 3. Control Plane API Endpoints (`/api/platform/hostels/*`)

All routes require:
1. Verified Control Plane `Host` (`requireControlPlane` — rejects tenant custom domains with `403 PLANE_ISOLATION_VIOLATION`).
2. Authenticated `SUPER_MASTER` session cookie (`createRequirePlatformSession` — returns `401` if missing/expired/wrong plane).
3. `Origin`/`Referer` + double-submit `X-CSRF-Token` validation on mutations (`createRequirePlatformCsrf`).

| Method & Endpoint | Behavior |
| :--- | :--- |
| `GET /api/platform/hostels` | Returns summary metrics (`totalHostels`, `activeHostels`, `inactiveHostels`, `databaseConnectedCount`, `readyCount`) and filtered hostel list (`?search=&status=`). |
| `POST /api/platform/hostels` | Validates inputs, enforces unique `slug` (`409`) and optional unique `customDomain` (`409`), optionally SSRF-validates + AES-256-GCM encrypts + probes Neon URL, saves atomically via `controlDb.batch`, and logs `HOSTEL_CREATED`. |
| `GET /api/platform/hostels/:hostelId` | Validates UUID, returns sanitized hostel summary, `readiness` checklist, `healthHistory`, and `auditLogs` (never returns secrets/URLs). |
| `PATCH /api/platform/hostels/:hostelId` | Updates metadata, branding, custom domain (resets verification to `PENDING` if hostname changes; blocks changing/removing domain on `ACTIVE` hostels), and optionally rotates/adds encrypted Neon URL. |
| `POST /api/platform/hostels/:hostelId/activate` | Live-probes existing Neon database and enforces DB + verified custom domain rules before setting `status = 'ACTIVE'`; otherwise fails with `409 ACTIVATION_PREREQUISITES_NOT_MET`. |
| `POST /api/platform/hostels/:hostelId/deactivate` | Requires `{ confirm: true }`; sets `status = 'SUSPENDED'` and `onboarding_status = 'SUSPENDED'` while preserving all Neon and domain records. |

---

## 4. Security Boundaries

- **Credential Protection:** Supplied Neon URLs pass `validateNeonConnectionUrl` (SSRF protection, `*.neon.tech` allowlist, port `5432` or empty, mandatory `sslmode=require|verify-ca|verify-full`) and are encrypted server-side via `encryptSecretEnvelope` (AES-256-GCM with hostel-scoped AAD) before storage.
- **Fail-Closed Encryption:** Supplying a `connectionUrl` when `SECRET_MASTER_KEK_B64` is missing returns `503 SECRET_UNAVAILABLE`, whereas metadata/domain drafts without database credentials can still be saved safely.
- **Zero Secret Leakage:** Connection URLs, passwords, and `encryptedEnvelope` ciphertexts are never included in JSON responses, frontend state, error messages, or `platform_audit_logs`.
