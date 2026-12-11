# Per-Hostel Integrations & Secret Encryption Security

**Stage:** 03C.2  
**Backend Implementation:** [integrations.repository.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/integrations.repository.ts), [integrations.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/integrations.service.ts)  
**Routes:** [hostels.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/hostels.ts)

---

## 1. Encryption & Secret Redaction Architecture

- All hostel integration secrets use the `integration_configurations` table (`scope = 'HOSTEL'`) with AES-256-GCM envelope encryption bound to Additional Authenticated Data `HOSTEL:<hostelId>:<provider>:<keyVersion>`.
- **Fail-Closed KEK:** Missing or invalid `SECRET_MASTER_KEK_B64` rejects secret writes with `503 SECRET_UNAVAILABLE`.
- **Zero Plaintext Leakage:** Plaintext API keys, Razorpay Key Secrets, Webhook Secrets, WhatsApp access tokens, and encrypted envelope ciphertexts are **never** returned in API responses, stored in `public_metadata`, logged to console, or recorded in `platform_audit_logs`.
- API responses expose only non-secret configuration flags and masked identifiers (e.g., `re_••••9876`, `rzp_test_••••1234`).

---

## 2. Supported Per-Hostel Integrations

| Provider | Stored Encrypted Payload | Security Controls |
| :--- | :--- | :--- |
| **Resend (`RESEND`)** | `{ apiKey }` | Validates sender email/name; explicit `POST .../resend/test` decrypts server-side and tests against `https://api.resend.com/emails` (never fabricates test results); supports update & remove. |
| **Razorpay (`RAZORPAY_STUDENT_FEES`)** | `{ test?: { keyId, keySecret, webhookSecret }, live?: { keyId, keySecret, webhookSecret } }` | Strictly separates **Test Mode** (`rzp_test_*`) and **Live Mode** (`rzp_live_*`) keys; saving Live credentials keeps `liveEnabled = false` and `activeMode = 'TEST'` (never auto-activates live payments); supports mode-specific verification & removal. |
| **WhatsApp Business (`WHATSAPP_BUSINESS`)** | `{ accessToken }` (when supplied) | Future-ready configuration only; saved permanently as `status = 'PENDING'` with `operational: false` and `futureModule: true`. |
| **Cloudflare R2 (`CLOUDFLARE_R2`)** | None (`public_metadata` + `hostels.r2_quota_bytes`) | Uses the shared centralized R2 bucket architecture with immutable per-hostel object prefix (`<slug>/`) and configurable storage quota policy (100 MB – 100 GB). |

---

## 3. RBAC & CSRF Enforcement

Every `/api/platform/hostels/:hostelId/integrations/*` route inherits:
- `requireControlPlane` (blocks tenant custom domains with `403 PLANE_ISOLATION_VIOLATION`),
- `createRequirePlatformSession` (requires active `SUPER_MASTER` session cookie),
- `createRequirePlatformCsrf` (enforces `Origin`/`Referer` + `X-CSRF-Token` on `PUT`, `POST`, `DELETE`).
