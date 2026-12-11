# Secret Configuration & Production Strategy

**Document Status:** Stage 02C Local Secret Config Implemented; Production Strategy Pending Approval  

---

## 1. Local Development Secret Workflow (`worker/.dev.vars`)

- Template committed safely: [worker/.dev.vars.example](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/.dev.vars.example) (contains empty variable names only).
- Actual local secret file `worker/.dev.vars` is gitignored in [.gitignore](file:///Users/sohal/Downloads/testing-project/hostel-management/.gitignore).
- `LocalEnvSecretProvider` ([local-env-provider.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/secrets/local-env-provider.ts)):
  - Active **only** when `APP_ENV` is `local` or `development` AND `SECRET_PROVIDER_MODE` is `local-dev`.
  - Reads `CONTROL_DATABASE_URL` exclusively inside Worker `c.env`.
  - Never touches `VITE_*` variables, never exposes secrets to frontend responses, and redacts URLs via `sanitizeSensitiveText`.
  - Leaves `SUPER_MASTER_EMAIL` and `SUPER_MASTER_PASSWORD` unused until Stage 03A.

---

## 2. Production Secret Management Options (Decision Required)

| Secret Category | Recommended Cloudflare Mechanism | Rationale |
| :--- | :--- | :--- |
| **Global Platform Secrets** (`CONTROL_DATABASE_URL`, Master KEK, `GOOGLE_OAUTH`, `WHATSAPP_BUSINESS`, `RAZORPAY_PLATFORM_BILLING`, `GEMINI_AI`) | **Cloudflare Secrets Store** (or Worker Secrets via `wrangler secret put`) | Account-level encrypted, write-only storage with RBAC & audit logging; ideal for fixed set of global platform credentials |
| **Per-Hostel Dynamic Secrets** (`NEON_DATABASE_URL`, `RAZORPAY_STUDENT_FEES`, `RESEND` per hostel) | **Envelope Encryption (`AES-256-GCM`) in Platform Control DB** (`encrypted_envelope` + `key_version`) wrapped by a Master KEK in Cloudflare Secrets Store / Worker Secrets | Supports dynamic onboarding of N independent hostels by Super Master without redeploying Workers or hitting per-account secret limits |

### Key Rotation Design
- Store `key_version` on every `database_configurations` and `integration_configurations` row.
- Bind AAD (`hostel_id:kind:key_version`) during AES-256-GCM encryption so ciphertexts cannot be swapped across tenants.
- Rotate Master KEK by adding version `N+1`, re-encrypting envelopes in background, then retiring version `N`.

*Note: No fake encryption or dummy keys are implemented in Stage 02C. Production defaults to fail-closed `UnconfiguredSecretProvider` until approved.*
