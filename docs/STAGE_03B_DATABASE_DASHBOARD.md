# Super Master Combined Database Dashboard

**Document Status:** Stage 03B Implemented & Verified  
**Frontend Entry:** [combined-database-dashboard.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/combined-database-dashboard.tsx)  
**Backend Routes:** [databases.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/databases.ts)  

---

## 1. Dashboard Architecture

The Super Master portal provides a single unified infrastructure dashboard inside [super-master-portal-page.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/super-master-portal-page.tsx) structured into four progressive sections:

1. **Infrastructure Overview Metrics:** Displays real counts from the Platform Control Database (`totalRegisteredHostels`, `connectedDatabases`, `disconnectedDatabases`, `unconfiguredOrDisabledDatabases`, and `averageResponseMs`—rendered as `—` when zero hostel latency checks exist).
2. **`PLATFORM DATABASE` (`hostel-platform-control`):** Displays real-time PostgreSQL health, version, database identity, endpoint host, region (when reliably present), latency, schema compatibility, and actions (`Test Connection`, `Refresh Health`, `View Connection History`).
3. **`INDIVIDUAL HOSTEL DATABASES`:** Searchable, status-filterable registry displaying an honest empty state when zero hostels exist, desktop table + mobile/tablet stacked cards, `Add Hostel Database`, and per-hostel actions (`Test`, `Details & History`, `Edit Configuration`, `Disable Database`, `Enable Database`).
4. **`RECENT CONNECTION ACTIVITY`:** Chronological audit trail from `platform_audit_logs` showing sanitized infrastructure events.

---

## 2. API Endpoints (`/api/platform/databases/*`)

All endpoints require:
- Verified Control Plane `Host` (`requireControlPlane`)
- Active `SUPER_MASTER` HTTP-only session (`requirePlatformSession`)
- `Origin`/`Referer` + `X-CSRF-Token` validation on mutations (`requirePlatformCsrf`)

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/platform/databases/overview` | Live Control DB health check + overview metrics + filtered hostel list + recent activity |
| `POST /api/platform/databases/platform/test` | Executes live read-only check on `CONTROL_DATABASE_URL`, records `database_health_checks` & audit |
| `GET /api/platform/databases/platform/history` | Returns recent Platform Control DB checks & audit logs |
| `POST /api/platform/databases/hostels` | Validates, encrypts, registers, and probes a new independent hostel Neon project |
| `GET /api/platform/databases/hostels/:hostelId` | Returns sanitized metadata, health check history, and audit events for one hostel |
| `POST /api/platform/databases/hostels/:hostelId/test` | Decrypts hostel envelope server-side and runs a safe read-only Neon check |
| `PATCH /api/platform/databases/hostels/:hostelId` | Updates metadata and optionally rotates/re-encrypts + re-tests the Neon connection URL |
| `POST /api/platform/databases/hostels/:hostelId/disable` | Requires `{ confirm: true }`; disables database access and suspends hostel without deleting data |
| `POST /api/platform/databases/hostels/:hostelId/enable` | Re-tests live connectivity & schema compatibility before re-activating |
