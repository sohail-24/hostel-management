# Database Secret Security & Cloudflare Management Strategy

**Document Status:** Stage 03A.2 Security Architecture (Foundation Ready for Stage 03B)  

---

## 1. Secret Classification & Storage Topology

| Secret Class | Examples | Recommended Storage Mechanism |
| :--- | :--- | :--- |
| **Global Platform Secrets** | `CONTROL_DATABASE_URL`, `SECRET_MASTER_KEK_B64`, `GOOGLE_OAUTH`, `WHATSAPP_BUSINESS`, `CLOUDFLARE_R2`, `RAZORPAY_PLATFORM_BILLING`, `GEMINI_AI` | **Cloudflare Workers Secrets** (`wrangler secret put`) or **Cloudflare Secrets Store** (write-only account-level bindings) |
| **Per-Hostel Dynamic Secrets** | Hostel Neon PostgreSQL `connectionUrl`, Hostel `RAZORPAY_STUDENT_FEES`, Hostel `RESEND` | **AES-256-GCM Envelope Encryption** stored in `database_configurations.encrypted_envelope` / `integration_configurations.encrypted_envelope` using a protected 256-bit Master KEK (`SECRET_MASTER_KEK_B64`) |

---

## 2. Envelope Encryption Specification (`v1.aes256gcm`)

- **Implementation:** [envelope-crypto.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/secrets/envelope-crypto.ts) and [envelope-provider.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/secrets/envelope-provider.ts)
- **Cipher:** `AES-256-GCM` via native Cloudflare Workers Web Crypto (`crypto.subtle`)
- **IV:** Unique 96-bit (`12`-byte) CSPRNG IV generated per encryption
- **Authenticated AAD Binding:** `${scope}:${hostelId ?? 'global'}:${kind}:${keyVersion}` — prevents an encrypted blob from one hostel being moved or replayed under another hostel's `hostel_id`
- **Fail-Closed Rule:** If `SECRET_MASTER_KEK_B64` is missing, invalid base64, or not exactly 32 bytes (256 bits), `resolveSecretProvider()` and `EnvelopeSecretProvider` fail closed (`503 SECRET_PROVIDER_UNCONFIGURED`), keeping hostel database registration unavailable until properly configured.

---

## 3. Key Rotation Strategy

1. Provision `SECRET_MASTER_KEK_B64` for `key_version = "v2"` alongside decrypt support for `"v1"` during transition.
2. Re-encrypt existing `encrypted_envelope` rows with `v2` and update `key_version = "v2"` + log `SECRET_KEY_ROTATED` in `platform_audit_logs`.
3. Retire `v1` Master KEK once zero `v1` rows remain.
