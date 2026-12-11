# Neon Platform Control Database Setup (`hostel-platform-control`)

**Target Project Name:** `hostel-platform-control`  
**Scope:** Super Master Platform Control Database ONLY (Option B — never store operational student data here; do not create Hostel A/B/C projects in Stage 02C).

---

## 1. Pre-Provisioning Schema & Migration Review

- **Schema:** [worker/src/database/control/schema.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts) (8 tables: `platform_users`, `hostels`, `hostel_domains`, `database_configurations`, `integration_configurations`, `subscription_plans`, `hostel_subscriptions`, `platform_audit_logs`).
- **Generated Migration:** [worker/drizzle/control/migrations/0000_wet_echo.sql](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0000_wet_echo.sql), validated via `npm --prefix worker run drizzle:check:control`.
- **Schema Adjustments Applied Before Provisioning:**
  - Added `r2_used_bytes` + non-negative and `<= r2_quota_bytes` check constraints on `hostels` for application-level 10 GB R2 budget tracking.
  - Added partial unique index `hostel_domains_primary_uq` ensuring at most one primary domain per hostel.
  - Added partial unique index `hostel_subscriptions_active_uq` preventing conflicting active subscriptions per hostel.

---

## 2. Recommended Neon Project Configuration

| Setting | Recommended Value | Rationale |
| :--- | :--- | :--- |
| **Project Name** | `hostel-platform-control` | Matches approved Control Plane naming |
| **Cloud Provider & Region** | **AWS — Asia Pacific (Singapore) (`aws-ap-southeast-1`)** | Neon does **not** currently offer an India/Mumbai (`ap-south-1`) region. Singapore (`aws-ap-southeast-1`) is the closest official Neon AWS region for users in India. Region cannot be changed after project creation. |
| **PostgreSQL Version** | **PostgreSQL 17** (or latest Neon stable default 16/17) | Matches standard Drizzle `pg-core` DDL (`gen_random_uuid()`, partial indexes, check constraints) |
| **Compute Sizing** | **0.25–1 vCPU autoscaling** (Scale-to-zero enabled for dev; disable scale-to-zero or keep minimum 0.25 CU in production if cold-start latency matters) | Control DB handles lightweight registry/domain lookups and audit writes; low baseline CPU keeps costs minimal |
| **Storage** | Default Neon serverless storage (control-plane metadata only) | Stores no student files or hostel operational tables |

---

## 3. Guided Setup Steps (User Action Required)

1. Open the **Neon Console** and click **New Project**.
2. Set:
   - **Project name:** `hostel-platform-control`
   - **Region:** `AWS — Asia Pacific (Singapore) (ap-southeast-1)`
   - **Postgres version:** `17` (or `16`)
   - **Database name:** `neondb` (or `hostel_platform_control`)
3. After creation, open **Connection Details** in Neon and copy the **Pooled** or **Direct** `postgresql://...` connection string (ensure `?sslmode=require` is preserved).
4. **Do NOT paste the connection URL into chat.** On your local machine:
   - Copy `worker/.dev.vars.example` to `worker/.dev.vars`.
   - Set `CONTROL_DATABASE_URL="<your-neon-connection-url>"`.
   - Leave `SUPER_MASTER_EMAIL=` and `SUPER_MASTER_PASSWORD=` blank for now (reserved for Stage 03A).
5. Confirm here once `worker/.dev.vars` is configured so we can run:
   - `npm --prefix worker run drizzle:migrate:control`
   - `npm --prefix worker run db:verify:control`

---

## 4. Neon Connection Strategy Summary (Workers)

- **Control Plane Reads & Audit Writes:** `@neondatabase/serverless` HTTP mode (`neon()` + `drizzle-orm/neon-http`) for zero TCP handshake overhead and clean V8 isolate compatibility.
- **Transactional Operations (Future Tenant/Control Workflows):** `@neondatabase/serverless` WebSocket `Pool` (`drizzle-orm/neon-serverless`) strictly scoped to a single request and closed in `finally`.
- **Why Not Cloudflare Hyperdrive Yet:** Hyperdrive binds to static `wrangler.toml` connection strings, making it unsuitable for dynamic N-tenant Option B database routing; it may be re-evaluated specifically for the single `hostel-platform-control` database later if needed.
