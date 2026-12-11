# Security Requirements & Baseline Controls

**Document Status:** Stage 01 Security Foundation  
**Scope:** Platform Control Plane, Individual Hostel Tenants, Cloudflare Workers Edge, Neon PostgreSQL, Cloudflare R2, and External Integrations  

---

## 1. Tenant Isolation

1. **Physical Database Isolation (Option B):** Every hostel's operational data resides in a separate Neon PostgreSQL project. Cross-tenant SQL queries are architecturally impossible.
2. **Control Plane vs. Tenant Plane Separation:** The Platform Control Database never stores student operational records. Tenant modules never receive write access to the Platform Control Database.
3. **Authoritative Server-Side Context:** Tenant identity (`hostel_id`) is derived exclusively from the verified request `Host` header resolved against the Platform Control Database. Client-supplied `hostel_id` fields in query strings, headers, or JSON bodies must never override resolved tenant context.
4. **Activation Enforcement:** Suspended, pending, or deactivated hostels must be blocked at the edge middleware layer prior to any operational database query or storage access.

---

## 2. Database Credential Protection

1. **No Plaintext Secrets in Code or Logs:** Neon connection URLs, API keys, and integration credentials must never be committed to version control, embedded in client bundles, or logged in error traces.
2. **Secret Reference Architecture:** The Platform Control Database stores database secret references (and/or envelope-encrypted secrets—final mechanism tracked in `OPEN_DECISIONS.md`).
3. **Least-Privilege Database Roles:** Operational queries should connect using roles restricted to the target database schema without Neon project-management privileges.
4. **Error Sanitization:** Database connection errors or query failures must return generic error responses to clients; connection strings, hostnames, and SQL statements must be stripped from client-facing responses.
5. **Credential Rotation Support:** Super Master workflows must support rotating a hostel's Neon connection URL or integration credentials without downtime or rebuilding the Worker.

---

## 3. Password Hashing

1. **No Plaintext or Weak Hashes:** Passwords must never be stored in plaintext or hashed with legacy algorithms (`MD5`, `SHA-1`, unsalted `SHA-256`).
2. **Strong Adaptive Hashing:** Passwords must use a modern memory-hard or high-work-factor KDF (e.g., Argon2id, scrypt, or PBKDF2-SHA256/SHA512 with high iteration count compatible with Cloudflare Workers CPU execution budgets—exact algorithm selection is tracked in `OPEN_DECISIONS.md`).
3. **Per-User Cryptographic Salt:** Every password hash must use a unique cryptographically random salt (at least 16 bytes).
4. **Constant-Time Verification:** Hash comparisons must use constant-time equality checks to prevent timing side-channel attacks.
5. **Credential Policy:** Enforce minimum password complexity/length rules and prevent reuse of compromised/default bootstrap passwords (initial Hostel Admin accounts created by Super Master must require password change on first login).

---

## 4. Session Management

1. **Domain- & Tenant-Bound Sessions:** Every tenant session must bind `user_id`, `role`, `hostel_id`, and `domain`. A session issued on `www.hostela.com` must be rejected on `www.hostelb.in`.
2. **Control Plane Isolation:** Super Master sessions must be issued and validated solely on the Super Master origin against the Platform Control Database and must never be accepted on hostel custom domains.
3. **Transport & Cookie Security:** Browser session tokens stored in cookies must enforce `HttpOnly`, `Secure` (TLS-only), `SameSite=Lax` (or `Strict` where compatible with OAuth redirects), and exact host scoping (avoiding overly broad `Domain` attributes).
4. **Lifecycle & Revocation:**
   - Rotate session identifiers upon login, password reset, and privilege changes.
   - Enforce both idle timeout and absolute maximum session lifetime.
   - Support immediate server-side session revocation (on logout, password change, user deactivation, or hostel suspension).

---

## 5. Role-Based Access Control (RBAC)

1. **Deny-by-Default:** Every route (API and storage) must require explicit authentication and role authorization unless explicitly marked public (e.g., public hostel login metadata or signed webhook endpoints).
2. **Three Strict Roles:**
   - **Super Master:** Access restricted to Control Plane endpoints only.
   - **Hostel Admin:** Access restricted to operational endpoints within their own `hostel_id`.
   - **Hostel Student:** Access restricted to self-service endpoints within their own `hostel_id` where resource ownership matches `student_id === session.user_id`.
3. **Object-Level Authorization (IDOR Prevention):** Every single-resource endpoint (`GET /students/:id`, `GET /receipts/:id`, `GET /complaints/:id`, etc.) must enforce ownership and role checks at the query layer, never relying solely on UI hiding or unvalidated UUIDs.

---

## 6. Secure File Access (Cloudflare R2)

1. **Prefixes Are Not Security:** Tenant key prefixes (`hostel-a/students/...`, `hostel-a/documents/...`) organize data only; they do not provide access control by themselves.
2. **Backend-Mediated Access:**
   - Disallow unauthenticated public bucket listing and avoid exposing predictable raw R2 URLs for sensitive documents (admission proofs, student photos, payment receipts).
   - Serve/authorize uploads and downloads via authenticated Worker endpoints (streaming from R2 or issuing tightly scoped, short-lived signed URLs after RBAC + ownership validation).
3. **Path Traversal & Key Normalization:**
   - Reject keys containing `..`, null bytes, backslashes, or leading slashes.
   - Construct object keys server-side using the verified `hostel_id` prefix and server-generated UUIDs—never trust client-supplied full object paths.
4. **Upload Validation & Quota Protection:**
   - Enforce strict allowlists for MIME types and magic-byte/content-type validation, plus maximum file-size limits per document category.
   - Track per-hostel storage usage against the shared 10 GB initial bucket capacity to prevent noisy-neighbor storage exhaustion.

---

## 7. Payment Webhook Verification

1. **Strict Separation of Webhook Flows:**
   - **Platform Subscription Webhooks** (SaaS billing) and **Hostel Student Fee Webhooks** (per-hostel Razorpay accounts) must have separate endpoints, secret lookups, and ledger handlers.
2. **Signature Verification:**
   - Verify every Razorpay webhook using HMAC-SHA256 computed over the **exact raw request body** and the corresponding webhook secret (Platform secret vs. resolved Hostel webhook secret).
   - Compare signatures using constant-time comparison; reject invalid or missing signatures with `401`/`400` and log the attempt.
3. **Replay & Idempotency Protection:**
   - Persist processed webhook event/payment IDs to guarantee idempotent processing and reject duplicate replays.
   - Cross-check order ID, payment amount, currency, and `hostel_id` metadata against the database record before marking any fee or subscription as paid.

---

## 8. Audit Logging

1. **Platform Audit Logs (Platform Control Database):**
   - Record all Super Master actions: hostel creation, activation/suspension, custom domain mapping changes, Neon credential updates, integration credential edits, subscription changes, and initial Hostel Admin creation.
   - Record security events: failed domain resolutions, cross-tenant session mismatches, webhook signature failures, and repeated auth failures.
2. **Hostel Operational Audit Logs (Individual Hostel Databases):**
   - Record critical tenant actions: Hostel Admin logins, student admissions/deletions, fee adjustments, manual payment confirmations, role/admin changes, and sensitive document access.
3. **Log Integrity & Privacy:**
   - Logs must be append-only (no update/delete APIs exposed).
   - Capture actor ID, actor role, timestamp (UTC), action, target resource ID, source IP, and correlation ID. Never log passwords, session tokens, or raw database/API secrets.

---

## 9. Domain Spoofing Protection

1. **Trusted Edge Host Resolution:** Rely exclusively on the canonical `Host` header provided by Cloudflare's edge TLS termination; ignore client-injected `X-Forwarded-Host`, `X-Original-Host`, or `Host` overrides from untrusted headers.
2. **Strict Registry Matching:** Only hostnames explicitly registered, verified, and marked active in the Platform Control Database may resolve to a hostel tenant. Reject unknown hosts immediately.
3. **TLS/HTTPS Only:** Redirect or reject plaintext HTTP; enforce HSTS and valid SSL certificates for every custom domain.
4. **Strict CORS Policy:** Never use `Access-Control-Allow-Origin: *` on authenticated routes. Dynamically allow only the exact verified custom domain origin (or Super Master origin for Control Plane routes) with `Vary: Origin`.

---

## 10. Rate Limiting

1. **Authentication Endpoints:** Apply strict per-IP and per-account/domain rate limits and progressive backoff on login, password reset, and OAuth callbacks to mitigate credential stuffing and brute-force attacks.
2. **API & Expensive Operations:** Enforce per-tenant and per-IP rate limits on file uploads (R2), email sending (Resend), WhatsApp notifications, and future AI (Gemini) endpoints to protect shared quotas and prevent abuse.
3. **Webhook Flood Protection:** Rate-limit malformed/unauthenticated webhook traffic while allowing legitimate Razorpay burst retries for verified signatures.
