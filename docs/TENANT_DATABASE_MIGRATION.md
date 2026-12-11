# Independent Hostel Tenant Database Verification & Migration Workflow

**Stage:** 03C.2 — Independent Hostel Database, Admin Bootstrap & Integration Configuration  
**Backend Implementation:** [migrations.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/hostel/migrations.ts), [database.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/database.service.ts)  
**Drizzle Migrations Directory:** [worker/drizzle/hostel/migrations/](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/hostel/migrations)

---

## 1. Option B Multi-Database Isolation

Every hostel uses an independent Neon PostgreSQL project registered manually by the Super Master. To enforce strict physical isolation between the Control Plane and tenant data planes:

- `assertHostelNotControlDatabase` rejects any hostel registration or migration URL sharing the same Neon endpoint, project ID, or database name as `CONTROL_DATABASE_URL` (`400 CONTROL_DB_REUSE_FORBIDDEN`).
- Encrypted Neon connection strings are decrypted exclusively server-side via `EnvelopeSecretProvider` (`HOSTEL` scope + AAD binding) and never serialized back to browsers or logs.

---

## 2. Database Status Model (UI & Backend)

Hostel database status distinguishes connectivity from schema initialization and compatibility:

| Status | Meaning |
| :--- | :--- |
| `NOT_CONFIGURED` | No Neon PostgreSQL connection URL has been registered for the hostel. |
| `DATABASE_DISCONNECTED` | Connection probe failed or configuration is `DISABLED` (includes sanitized `errorCategory`). |
| `NOT_INITIALIZED` | Neon PostgreSQL connected, but `0` tables exist in the `public` schema. |
| `MIGRATING` | Schema initialization / pending Drizzle migrations are actively running. |
| `CONNECTED` | Live PostgreSQL connectivity succeeded. |
| `SCHEMA_MISMATCH` | Partial `public` tables exist without all **14** required `EXPECTED_HOSTEL_TABLES`. |
| `SCHEMA_COMPATIBLE` | Live connectivity succeeded, read/write TEMP-table transaction probe verified, and all **14** required tables exist cleanly. |

---

## 3. Drizzle Schema Migrations in Cloudflare Workers

1. `HOSTEL_MIGRATIONS` in [migrations.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/hostel/migrations.ts) bundles the exact Drizzle SQL migrations (`0000_pink_storm`, `0001_clear_texas_twister`) without requiring Node filesystem access at runtime.
2. **Migration Bug Identified & Fixed:** Live PostgreSQL 18.7 verification uncovered an ordering bug in Drizzle-generated `0000_pink_storm.sql` where composite foreign key `student_profiles_user_student_fk` referenced `hostel_users(id, role)` before `CREATE UNIQUE INDEX "hostel_users_id_role_uq"` ran (`ERROR 42830`). Moving `hostel_users_id_role_uq` immediately before the composite foreign key resolved this cleanly while keeping `drizzle-kit check` passing.
3. **Transactional Execution:** `POST /api/platform/hostels/:hostelId/database/migrate` creates `"drizzle"."__drizzle_migrations"` if absent, runs pending migrations inside explicit `BEGIN ... COMMIT` WebSocket `Pool` transactions (`ROLLBACK` on error), and immediately executes `verifyHostelDatabase` to validate read/write capability, table completeness, and initial admin presence.

---

## 4. Live Pilot Verification (`sohail-student-residency`)

Verified against the pilot hostel's provisioned Neon PostgreSQL 18.7 database (`ep-dawn-feather-bis3lv85-pooler.c-5.ap-southeast-1.aws.neon.tech` / `neondb`):
- Applied `0000_pink_storm` and `0001_clear_texas_twister` cleanly (`14/14` tenant tables created).
- Read/write transaction probe verified (`readWriteVerified: true`, `latencyMs: 374`).
- Updated Control DB state for `sohail-student-residency` to `DATABASE_CONNECTED` / `SCHEMA_COMPATIBLE` (`database_configurations.status = 'ACTIVE'`, `schema_version = '0001_clear_texas_twister'`).
