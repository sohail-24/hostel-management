# Stage 03A.2 Security Hardening Report

**Date:** 2026-11-30  
**Scope:** Authentication Security Hardening (Phase 1 ONLY — Stopped before Stage 03B per checkpoint gate)

---

## 1. Stage 03A.1 Audit Findings

Reviewing Stage 03A.1 identified four areas requiring hardening before Super Master database management (Stage 03B):
1. **Password Hash Version & Strength:** Stage 03A.1 used unversioned `pbkdf2_sha256$100000$...` without an automated upgrade path or dummy-hash timing equalization when accounts did not exist.
2. **Brute-Force Protection:** Login endpoints had no persistent rate limiting or temporary progressive cooldowns.
3. **Session Idle Timeout & Cache Headers:** Sessions enforced a 12-hour absolute TTL (`expiresAt`), but lacked an idle inactivity timeout (`lastSeenAt`), `Referer` fallback origin checks, and explicit `Cache-Control: no-store, private` headers.
4. **Dynamic Per-Hostel Secret Architecture:** `UnconfiguredSecretProvider` and `LocalEnvSecretProvider` did not yet provide a real Web Crypto `AES-256-GCM` envelope encryption/decryption implementation ready for Stage 03B.

---

## 2. Security Controls Implemented

### A. Versioned Password Hashing & Transparent Upgrade ([password.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/password.ts))
- **OWASP vs. Cloudflare Workers Constraint:** Cloudflare Workers Web Crypto caps PBKDF2 at `100,000` iterations (`NotSupportedError` above `100,000`), and JS/WASM Argon2id exceeds Workers isolate CPU limits.
- **Hardened `v2` Format:** `v2$pbkdf2_sha512$100000$<16-byte-salt>$<256-bit-hash>` using **PBKDF2-HMAC-SHA512** (stronger per-iteration resistance than SHA-256), 16-byte CSPRNG salt, constant-time byte comparison, and `1024`-character max password guard.
- **Transparent On-Login Upgrade:** Legacy `v1` (`pbkdf2_sha256$...`) hashes verify cleanly and automatically upgrade to `v2` in Neon on successful login, emitting a `PASSWORD_HASH_UPGRADED` audit record.
- **Timing Equalization:** Missing/inactive account attempts execute PBKDF2 against `TIMING_EQUALIZATION_DUMMY_HASH` to eliminate email-enumeration timing side channels.

### B. DB-Backed Rate Limiting & Progressive Cooldown ([rate-limiter.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/rate-limiter.ts))
- Added `auth_rate_limits` (`0002_rainy_quicksilver.sql` applied to `hostel-platform-control`) and `hostel_auth_rate_limits` (`0001_clear_texas_twister.sql` in reusable Hostel schema).
- Uses SHA-256 hashed `bucket_key` identifiers (zero PII/emails stored in rate-limit rows).
- **Anti-DoS Protection:** Tracks `(ip)` and `(account + ip)` separately; never sets `status = 'SUSPENDED'` on unauthenticated failures.
- **Progressive Temporary Cooldowns:** `5–7` failures → `30s`; `8–11` → `2m`; `12+` → `15m` max cap. Auto-recovers when `locked_until` expires and resets immediately on successful login. Returns `429 TOO_MANY_REQUESTS` with `Retry-After` header and logs `SUPER_MASTER_LOGIN_RATE_LIMITED`.

### C. Session & Transport Hardening ([session.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/session.ts))
- **Idle Timeout:** Added `SESSION_IDLE_TIMEOUT_SECONDS` (2 hours) checked against `last_seen_at`, revoking idle sessions automatically.
- **Cache Control:** Applied `Cache-Control: no-store, private` and `Pragma: no-cache` on all `/api/platform/*` and `/api/tenant/*` routes.
- **CSRF & Origin Checks:** Validates `Origin` (or `Referer` fallback) against canonical `Host` on state-changing requests plus constant-time `X-CSRF-Token` verification.
- **Role Separation:** Added role-restricted routes `/api/tenant/admin/session` (`HOSTEL_ADMIN`) and `/api/tenant/student/session` (`STUDENT`).

### D. Secret Management & AES-256-GCM Envelope Encryption ([envelope-crypto.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/secrets/envelope-crypto.ts), [envelope-provider.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/secrets/envelope-provider.ts))
- Implemented real Web Crypto `AES-256-GCM` envelope encryption (`v1.aes256gcm.<keyVersion>.<iv>.<ciphertext>`) with unique 96-bit random IVs and strict tenant/kind/version AAD binding (`buildEnvelopeAad`).
- Fails closed (`SecretUnavailableError`) whenever `SECRET_MASTER_KEK_B64` is missing or not 256 bits—never invents or hardcodes encryption keys.

---

## 3. Verification Results

- `npm run typecheck`: **Passed**
- `npm run build`: **Passed**
- `npm run worker:typecheck`: **Passed**
- `npm run worker:test`: **Passed** — **12 test files, 42 tests passed** (including [auth-hardening.test.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/auth-hardening.test.ts))
- **Live Neon `hostel-platform-control`:** Applied `0002_rainy_quicksilver.sql` (`auth_rate_limits`), confirmed all **10** Control DB tables via `db:verify:control`, and verified live Super Master login against `wrangler dev` transparently upgraded the stored hash from `pbkdf2_sha256` (`v1`) to `v2` (`v2$pbkdf2_sha512$100000$...`) with `PASSWORD_HASH_UPGRADED` audit log recorded.
