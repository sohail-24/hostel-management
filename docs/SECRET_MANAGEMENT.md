# Secret Management Architecture & Requirements

**Document Status:** Stage 02B Foundation (Production Adapter Intentionally Unconfigured)  
**Implementation:** [worker/src/modules/secrets/](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/secrets/provider.ts)  

---

## 1. Security Rules Enforced Now

1. **Zero Plaintext Secrets in Database or Source:** `database_configurations` and `integration_configurations` store opaque `secret_reference` strings (and reserve `encrypted_envelope` + `key_version` columns), never plaintext Neon URLs, Razorpay secrets, or Resend keys.
2. **No Secret Leakage to Frontend or Logs:**
   - `TenantContext` exposes `secretReference` only internally inside `worker/`; route responses omit it.
   - `sanitizeSensitiveText` scrubs `postgres://`, `postgresql://`, `Bearer`, `rzp_live_`, `rzp_test_`, and `re_` values from error messages.
3. **Strict Global vs. Hostel Scope Separation:**
   - `GlobalSecretKind`: `PLATFORM_CONTROL_DB_URL`, `GOOGLE_OAUTH`, `WHATSAPP_BUSINESS`, `CLOUDFLARE_R2`, `RAZORPAY_PLATFORM_BILLING`, `GEMINI_AI`.
   - `HostelSecretKind`: `NEON_DATABASE_URL`, `RAZORPAY_STUDENT_FEES`, `RESEND`.
   - `assertValidSecretReference` enforces scope invariants and non-empty `hostelId` for hostel-scoped lookups.
4. **Fail-Closed Default (`UnconfiguredSecretProvider`):** Stage 02B does **not** implement fake encryption or hardcoded test keys. Attempting live secret resolution throws `503 SECRET_PROVIDER_UNCONFIGURED`.

---

## 2. Production Secret Storage Options (Unresolved — Pending Approval)

| Option | How It Works | Pros | Considerations |
| :--- | :--- | :--- | :--- |
| **Option 1: Envelope Encryption in Control DB** | Each hostel secret is encrypted with AES-256-GCM using a per-record DEK wrapped by a Master KEK stored in Cloudflare Workers Secrets (or KMS). Ciphertext sits in `encrypted_envelope` with `key_version`. | Scales to unlimited dynamically onboarded hostels without redeploying the Worker; fast Web Crypto decryption at edge | Requires strict KEK rotation tooling and backup of KEK |
| **Option 2: Cloudflare Secrets Store / External KMS** | `secret_reference` maps to a managed secret entry retrieved via binding or authenticated KMS API. | Centralized audit trail and hardware-backed KMS controls | Check per-account secret count quotas (scaling to hundreds/thousands of hostels) and runtime fetch latency |

---

## 3. Envelope Encryption & Key Rotation Requirements (Once Approved)

- **Algorithm:** Authenticated encryption (`AES-256-GCM`) with unique 96-bit random IV per encryption and Additional Authenticated Data (`AAD`) binding `hostel_id` + `provider`/`kind` + `key_version` so ciphertext cannot be transplanted across tenants or fields.
- **Key Versioning & Zero-Downtime Rotation:**
  - `key_version` tracks which Master KEK encrypted `encrypted_envelope`.
  - During rotation, new writes use `key_version = N+1`, reads support `N` and `N+1`, and a background re-encryption job migrates remaining `database_configurations` / `integration_configurations` rows before retiring `N`.
- **Auditability:** Every secret creation, rotation, or failed decryption event must emit an entry in `platform_audit_logs` (without recording secret values).
