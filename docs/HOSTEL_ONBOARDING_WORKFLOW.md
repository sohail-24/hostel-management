# Hostel Onboarding Workflow

**Stage:** 03C.1 — Hostel Registry & Onboarding Foundation  
**State Machine Module:** [onboarding.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/onboarding.ts)  

---

## 1. Onboarding State Definitions

Every hostel's `onboardingStatus` is derived truthfully from persisted Control DB state—never from client-submitted status flags or fabricated connection checks:

| Onboarding State | Condition | Lifecycle Status |
| :--- | :--- | :--- |
| `DRAFT` | Hostel metadata saved without a Neon database configuration or custom domain. | `PENDING` |
| `DATABASE_PENDING` | Custom domain is saved without a database, or the registered Neon DB is `UNCONFIGURED`, `DISCONNECTED`, `SCHEMA_MISMATCH`, or `DISABLED`. | `PENDING` |
| `DATABASE_CONNECTED` | Neon DB URL is registered, live probe is `CONNECTED` or `DEGRADED`, schema compatibility is `COMPATIBLE`, and no primary custom domain is set yet. | `PENDING` |
| `DOMAIN_PENDING` | Neon DB is connected and schema-compatible (`readyForAdminBootstrap: true`), and a primary custom domain exists whose `verificationStatus !== 'VERIFIED'` or `status !== 'ACTIVE'`. | `PENDING` |
| `READY` | Both activation prerequisites pass: connected compatible Neon DB (`configStatus !== 'DISABLED'`) **and** active, `VERIFIED` primary custom domain. | `PENDING` |
| `ACTIVE` | Super Master explicitly activates a `READY` hostel after live DB re-probe succeeds. Tenant domain traffic is enabled. | `ACTIVE` |
| `SUSPENDED` | Super Master suspends/deactivates the hostel (`confirm: true`). Tenant access is blocked while preserving all DB and domain records. | `SUSPENDED` |

---

## 2. Step-by-Step Operator Workflow

1. **Create Hostel Record (`+ ADD NEW HOSTEL`):**
   - **Section A (Hostel Information):** Enter Official Hostel Name (e.g., manual registration of pilot hostel), Unique Hostel ID / Slug (auto-suggested from name, editable before creation, immutable afterward), optional description, contact email, contact phone, and address.
   - **Section B (Branding):** Set Primary Theme Color, Secondary Theme Color, and optional HTTPS Logo URL.
   - **Section C (Domain):** Optionally enter a Custom Domain. New or updated domains always start with `verificationStatus = PENDING`.
   - **Section D (Database):** Optionally paste an independent Neon PostgreSQL URL. Leaving this blank saves the hostel honestly as `DRAFT` or `DATABASE_PENDING`.
2. **Connect & Verify Neon Project:**
   - When the Neon URL is supplied (on create or `Edit`), the Worker validates SSRF/TLS rules, encrypts via AES-256-GCM, and runs a read-only SQL probe checking PostgreSQL version and the 14 required hostel tables (`EXPECTED_HOSTEL_TABLES`).
   - Once `CONNECTED` and `COMPATIBLE`, `readiness.readyForAdminBootstrap` flips to `true`, preparing the tenant for Stage 03C.2 initial admin creation.
3. **Domain Verification & Activation:**
   - Attempts to activate before both DB compatibility and domain `VERIFIED` status succeed are rejected by the backend (`409 ACTIVATION_PREREQUISITES_NOT_MET`) with explicit blockers.
   - Only once prerequisites are satisfied can `POST /api/platform/hostels/:hostelId/activate` transition the hostel to `ACTIVE`.
