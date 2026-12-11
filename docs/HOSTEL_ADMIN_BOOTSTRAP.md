# Initial Hostel Admin Bootstrap & Password Security

**Stage:** 03C.2  
**Backend Implementation:** [admin-bootstrap.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/admin-bootstrap.service.ts), [tenant-auth.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/auth/tenant-auth.service.ts)  
**Frontend UI:** Tab `E. Initial Admin` inside [hostel-edit-modal.tsx](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/components/hostel-edit-modal.tsx)

---

## 1. Strict Tenant Boundary Rules

- Initial `HOSTEL_ADMIN` accounts are created **exclusively** inside the target hostel's independent Neon PostgreSQL `hostel_users` table—never in `platform_users` inside the Super Master Control Database.
- Admin creation stays locked until the hostel's Neon database is verified `CONNECTED` and `SCHEMA_COMPATIBLE` (`409 TENANT_DATABASE_NOT_READY`).
- Bootstrapping sets `must_reset_password = true` and `status = 'ACTIVE'`, seeds a baseline `hostel_settings` row if empty, syncs the `hostels.initial_admin_created` onboarding flag, and **never** creates a login session cookie automatically.

---

## 2. Password Hashing, Uniqueness & Duplicate Prevention

- **Password Hashing:** Uses existing WebCrypto PBKDF2-HMAC-SHA512 (`v2$pbkdf2_sha512$100000$<salt>$<derived>`) via `hashPassword` in [password.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/password.ts). Plaintext passwords are never stored, returned, or logged in `platform_audit_logs`.
- **Single Initial Admin Guard:** Before inserting, `createInitialAdmin` checks `SELECT id FROM hostel_users WHERE role = 'HOSTEL_ADMIN' LIMIT 1`. Repeat bootstrap requests return `409 INITIAL_ADMIN_ALREADY_EXISTS`.
- **Tenant Email Uniqueness:** Checks existing emails inside that hostel's `hostel_users` (`409 DUPLICATE_TENANT_EMAIL`).
- **Tenant Authentication Fix Included:** Updated [repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/repository.ts) and [connection-manager.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/connection-manager.ts) so `DatabaseConnectionManager.openHostelDatabase` passes the encrypted database envelope to `EnvelopeSecretProvider` during tenant custom-domain logins.

---

## 3. Password Reset & Self-Service Change Workflows

1. **Super Master Reset (`POST /api/platform/hostels/:hostelId/admin/reset-password`):**
   - Validates matching temporary password pair (`>= 8` chars), updates `hostel_users.password_hash`, sets `must_reset_password = true`, revokes all active `hostel_sessions` for that admin, and logs `HOSTEL_ADMIN_PASSWORD_RESET`.
2. **Authenticated Tenant Change Password (`POST /api/tenant/auth/change-password`):**
   - Enforces active tenant session (`requireAnyTenantSession`) + CSRF (`requireCsrf`), verifies `currentPassword`, hashes `newPassword`, clears `must_reset_password`, revokes active sessions, and clears the session cookie for clean re-authentication.

---

## 4. Onboarding Activation Requirement

Per Part E, a hostel cannot transition to `READY` or `ACTIVE` until **all four** prerequisites are satisfied:
1. Database `CONNECTED` (or `DEGRADED`) and enabled.
2. Schema `COMPATIBLE` (all 14 tenant tables verified).
3. `initialAdminCreated === true` (`HOSTEL_ADMIN` created in tenant DB).
4. Primary custom domain `ACTIVE` and `VERIFIED`.
