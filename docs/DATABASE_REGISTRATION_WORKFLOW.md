# Database Registration & Validation Workflow (Manual Neon Provisioning)

**Document Status:** Stage 03B Implemented  
**Implementation:** [registry.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/databases/registry.service.ts), [neon-url-validator.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/neon-url-validator.ts), [health.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/databases/health.service.ts)

---

## 1. Manual Provisioning Principle

Super Master does **not** call the Neon Management API to create databases automatically. Each hostel Neon project is created manually by the platform owner and registered through the authenticated Super Master dashboard.

---

## 2. Ten-Step Secure Registration Pipeline

1. Super Master opens **Add Hostel Database** in `/super-master`.
2. Submits `hostelName`, unique `hostelSlug`, Neon PostgreSQL `connectionUrl`, optional `description`, and `activateIfCompatible`.
3. Browser submits directly to `POST /api/platform/databases/hostels` with `hm_platform_session` cookie and `X-CSRF-Token`.
4. Backend verifies `SUPER_MASTER` session, CSRF, input constraints, and `validateNeonConnectionUrl`:
   - `postgres://` or `postgresql://` only
   - Credentials and database name present
   - Rejects `localhost`, IPs, `.local`/`.internal`, non-`5432` ports, and non-`*.neon.tech` hosts (SSRF protection)
   - Enforces TLS (`sslmode=require|verify-ca|verify-full`)
5. Backend verifies `SECRET_MASTER_KEK_B64` is configured (fails closed `503` otherwise) and encrypts `{ connectionUrl }` with `AES-256-GCM` (`v1.aes256gcm`) bound via AAD `HOSTEL:<hostelId>:NEON_DATABASE_URL:<keyVersion>`.
6. Persists `hostels` + `database_configurations` storing `encrypted_envelope`, `key_version`, `secret_reference`, `endpoint_host`, and `region_label`—never plaintext URLs.
7. Executes a bounded (`8,000 ms`) read-only Neon check (`SELECT version(), current_database()` + `pg_tables`).
8. Checks schema compatibility against the 14 expected Hostel DB tables (`COMPATIBLE`, `NOT_INITIALIZED`, or `MISSING_TABLES` → `SCHEMA_MISMATCH`).
9. Persists the result in `database_health_checks` and `platform_audit_logs`, returning only sanitized metadata (never URLs or encrypted blobs).
10. Activates (`hostels.status = 'ACTIVE'`, `database_configurations.status = 'ACTIVE'`) **only** if connected and `schemaCompatibility === 'COMPATIBLE'`; otherwise leaves status as `PENDING` / `PROVISIONING`.
