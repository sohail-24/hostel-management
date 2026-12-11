# Stage 03C.3 Report — Local Subdomain Testing & Tenant Authentication Preparation

**Date:** 2026-11-30  
**Scope:** Local subdomain testing readiness (`hostel.sohaildevops.site`), Hostel Admin and Student tenant authentication verification, cryptographic DNS TXT verification, Cloudflare Tunnel configuration, and automated subdomain isolation testing.  
**Status:** Implementation, documentation, and all automated checks complete (`16 test files, 56 tests passed`); awaiting user approval and manual Cloudflare (`cloudflared` + DNS) actions before live tunnel testing.

---

## 1. Architecture Findings

### Local Multi-Process Flow (`npm run dev:all`)
- [`scripts/dev-all.mjs`](file:///Users/sohal/Downloads/testing-project/hostel-management/scripts/dev-all.mjs) spawns two processes in parallel:
  1. **Vite Frontend Dev Server** (`npm run dev`) on port `5173`.
  2. **Cloudflare Workers / Wrangler Dev Server** (`npm --prefix worker run dev`) on port `8787`.
- [`vite.config.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/vite.config.ts) proxies `/api` and `/health` requests from `:5173` to `http://127.0.0.1:8787` with `changeOrigin: false`. Preserving the original incoming `Host` header (`hostel.sohaildevops.site`) lets the Hono backend (`worker/src/app.ts`) resolve the exact tenant without rewriting the host to `127.0.0.1`.
- [`worker/wrangler.toml`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/wrangler.toml) sets `APP_ENV = "local"`, `PLATFORM_CONTROL_HOSTS = "localhost,control.hostelmanagement.local"`, `SECRET_PROVIDER_MODE = "envelope"`, and `NEON_DRIVER_MODE = "http"`. Any host outside `PLATFORM_CONTROL_HOSTS` (such as `hostel.sohaildevops.site`) is classified into the Tenant Plane (`DomainRegistryRepository` + `TenantResolutionService`), never the Super Master Control Plane.

### Key Architectural Fixes Applied
1. **Vite Host Header Allowance (`403 Blocked request` fix):** Vite 6 rejects non-localhost `Host` headers by default. [`vite.config.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/vite.config.ts) now reads `VITE_ALLOWED_HOSTS` via `loadEnv` into `server.allowedHosts: ['localhost', '127.0.0.1', ...extraAllowedHosts]`, keeping the server locked down by default while supporting `hostel.sohaildevops.site` via untracked `.env.local`.
2. **Proxy / Tunnel HTTPS `Secure` Cookie Detection:** `shouldUseSecureCookie` in [`worker/src/security/session.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/session.ts) now checks `cf-visitor` (`"https"`) and `x-forwarded-proto` (`https`) in addition to `APP_ENV === 'production'` and `url.protocol === 'https:'`. Because Cloudflare Tunnel terminates TLS at Cloudflare Edge and forwards local HTTP to `:5173` -> `:8787`, session cookies on `https://hostel.sohaildevops.site` correctly receive `; Secure` while plain HTTP localhost keeps working cleanly.
3. **DNS TXT Domain Ownership Proof:** Added [`DomainVerificationService`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/verification.service.ts), control schema column `hostel_domains.verification_token` ([`0006_fat_cardiac.sql`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0006_fat_cardiac.sql)), Control Plane API routes, and Super Master UI controls.

---

## 2. Files Changed in Stage 03C.3

| Category | File Path | Summary of Change |
|---|---|---|
| **Git & Tunnel Config** | [`.gitignore`](file:///Users/sohal/Downloads/testing-project/hostel-management/.gitignore) | Excluded `.cloudflared/config.yml`, `.cloudflared/*.json`, and `*.pem` (alongside `.env*` and `.dev.vars`) |
| **Tunnel Template** | [`.cloudflared/config.example.yml`](file:///Users/sohal/Downloads/testing-project/hostel-management/.cloudflared/config.example.yml) | Secret-free ingress template routing `hostel.sohaildevops.site` -> `http://127.0.0.1:5173` with `httpHostHeader` preservation |
| **Frontend Dev Proxy** | [`vite.config.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/vite.config.ts) | Switched to `defineConfig(({ mode }) => ...)` loading `VITE_ALLOWED_HOSTS` while preserving `changeOrigin: false` |
| **Worker Security** | [`worker/src/security/session.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/security/session.ts) | Updated `shouldUseSecureCookie` to honor `CF-Visitor` and `X-Forwarded-Proto` HTTPS headers |
| **Control Schema & Migration** | [`worker/src/database/control/schema.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/control/schema.ts) | Added `verificationToken` column on `hostel_domains` |
| **Control Migration SQL** | [`worker/drizzle/control/migrations/0006_fat_cardiac.sql`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/drizzle/control/migrations/0006_fat_cardiac.sql) (+ meta snapshot/journal) | Generated & applied `ALTER TABLE "hostel_domains" ADD COLUMN "verification_token" varchar(128);` |
| **Registry Repository** | [`worker/src/modules/hostels/registry.repository.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/hostels/registry.repository.ts) | Generated/persisted `verificationToken` and supported `domainVerificationPatch` updates |
| **Domain Verification Service** | [`worker/src/modules/domains/verification.service.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/verification.service.ts) | Added `DomainVerificationService` + Cloudflare DoH TXT adapter querying `_hm-verify.<hostname>` |
| **Control Plane Routes & App** | [`worker/src/modules/routes/hostels.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/hostels.ts), [`worker/src/modules/routes/platform.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/routes/platform.ts), [`worker/src/app.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/app.ts) | Exposed `GET /api/platform/hostels/:hostelId/domain/verification` and `POST /api/platform/hostels/:hostelId/domain/verify` |
| **Super Master UI** | [`src/lib/hostel-api.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/lib/hostel-api.ts), [`src/features/super-master/components/hostel-edit-modal.tsx`](file:///Users/sohal/Downloads/testing-project/hostel-management/src/features/super-master/components/hostel-edit-modal.tsx) | Displayed TXT record challenge and added **Verify Domain Ownership (TXT)** action in Hostel Edit Modal (Tab C: Domain) |
| **Automated Tests** | [`worker/tests/tenant-subdomain-auth.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/tenant-subdomain-auth.test.ts), [`worker/tests/hostel-registry.test.ts`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/tests/hostel-onboarding-03c2.test.ts) | Added full Stage 03C.3 subdomain verification, tunnel cookie, `HOSTEL_ADMIN`, `STUDENT`, and cross-tenant isolation tests; updated in-memory domain mocks |
| **Documentation** | [`docs/STAGE_03C_3_REPORT.md`](file:///Users/sohal/Downloads/testing-project/hostel-management/docs/STAGE_03C_3_REPORT.md) | This Stage 03C.3 engineering & verification report |

---

## 3. Domain Verification Implementation

- **Hostname Normalization & Fail-Closed Resolution:**
  - [`normalizeHostname`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/normalizer.ts) strips optional ports and trailing FQDN dot, lowercases ASCII, and rejects IPv4/IPv6 literals, whitespace, credentials (`@`), path characters, and single-label custom domains.
  - [`DrizzleDomainRegistryRepository`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/repository.ts) joins `hostel_domains` -> `hostels` -> `database_configurations` by canonical hostname.
  - [`TenantResolutionService`](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/services/tenant-resolution.service.ts) strictly rejects:
    - Unknown hostnames -> `404 UNKNOWN_DOMAIN`
    - `domainStatus !== 'ACTIVE'` or `verificationStatus !== 'VERIFIED'` -> `403 UNVERIFIED_DOMAIN`
    - `hostelStatus !== 'ACTIVE'` -> `403 TENANT_SUSPENDED`
    - Missing/inactive DB configuration -> `503 DATABASE_CONFIG_UNAVAILABLE`
- **DNS TXT Verification Proof (`DomainVerificationService`):**
  - Generates an opaque token persisted in `hostel_domains.verification_token`.
  - Challenge format: `TXT` record at `_hm-verify.<hostname>` with exact value `hm-domain-verify=<token>`.
  - `defaultCloudflareDohTxtAdapter` queries `https://cloudflare-dns.com/dns-query?name=<fqdn>&type=TXT` (`Accept: application/dns-json`), parses quoted TXT segments, and marks `verificationStatus = 'VERIFIED'` only when an exact token match is returned.
  - Resolving an `A` or `CNAME` record alone never marks a domain `VERIFIED`, and failed checks log `HOSTEL_DOMAIN_VERIFICATION_FAILED` audit events while leaving login blocked.

---

## 4. Tenant Authentication Findings

### Verified Database Isolation & Pilot Account State (Read-Only Verified)
- **Control Plane (`hostel-platform-control`):**
  - Hostel record: `id = b7719c4e-6c9d-43ce-bbb8-d63c1149912e`, `slug = sohail-student-residency`, `display_name = Sohail Student Residency`, `status = PENDING`, `onboarding_status = DOMAIN_PENDING`, `initial_admin_created = true`.
  - Domain record: `id = 7693d8f7-66ed-4abd-b5c4-2ac44be3a623`, `hostname = hostel.sohaildevops.site`, `is_primary = true`, `status = ACTIVE`, `verification_status = PENDING`, `ssl_status = PENDING`, `verified_at = null`.
  - Database config: `id = 9db0ace2-9c55-4f80-9689-22d34b8ee83e`, `status = ACTIVE`, `health_status = CONNECTED`, `schema_compatibility = COMPATIBLE`, `schema_version = 0001_clear_texas_twister`, `has_encrypted_envelope = true`.
  - `platform_users`: 1 `SUPER_MASTER` user (`ACTIVE`); **0 `HOSTEL_ADMIN` accounts in Control DB**.
- **Pilot Hostel Independent DB (`sohail-student-residency`):**
  - `hostel_users`: 1 `HOSTEL_ADMIN` account (`id = 861e9e44-8cf0-491e-8d1c-eb8455392c21`, `email = sohailkhan88008@gmail.com`, `full_name = Sohail`, `status = ACTIVE`, `password_algo = v2_pbkdf2_sha512`, `must_reset_password = true`, `last_login_at = null`).
  - `student_profiles` / `STUDENT` users: Student onboarding UI/APIs belong to the subsequent Hostel Admin feature stage, so no live `STUDENT` user exists yet in Hostel A. Backend route `POST /api/tenant/auth/student/login` and `TenantAuthService.loginStudent` are fully implemented and verified against mocked/in-memory tenant DBs in tests.

### Exact Login URLs & Tenant Endpoints
- **Hostel Admin Browser Login URL:** `https://hostel.sohaildevops.site/admin/login` (redirects cleanly to `/admin` after login; calls `POST /api/tenant/auth/admin/login`)
- **Student Browser Login URL:** `https://hostel.sohaildevops.site/student/login` (redirects cleanly to `/student` after login; calls `POST /api/tenant/auth/student/login` accepting email or student code as `identifier`)
- **Super Master Control Plane URL:** `http://localhost:5173/super-master/login` (isolated on `PLATFORM_CONTROL_HOSTS`, calls `POST /api/platform/auth/login`)
- **Session Separation:**
  - Control Plane cookie: `hm_platform_session` (`Path=/api/platform`, `HttpOnly`, `SameSite=Lax`)
  - Tenant Plane cookie: `hm_tenant_session` (`Path=/api/tenant`, `HttpOnly`, `SameSite=Lax`, `Secure` via HTTPS / Cloudflare Tunnel headers, bound to `canonicalDomain`)

---

## 5. Cloudflare Tunnel Configuration

Template committed at [`.cloudflared/config.example.yml`](file:///Users/sohal/Downloads/testing-project/hostel-management/.cloudflared/config.example.yml):

```yaml
tunnel: <REPLACE_WITH_LOCAL_TUNNEL_UUID>
credentials-file: /Users/<YOUR_USER>/.cloudflared/<REPLACE_WITH_LOCAL_TUNNEL_UUID>.json

ingress:
  - hostname: hostel.sohaildevops.site
    service: http://127.0.0.1:5173
    originRequest:
      httpHostHeader: hostel.sohaildevops.site
  - service: http_status:404
```

- All credentials (`~/.cloudflared/<UUID>.json`, `.cloudflared/config.yml`, `*.pem`, `.dev.vars`, `.env.local`) stay strictly outside Git.
- Traffic flow: Browser (`https://hostel.sohaildevops.site`) -> Cloudflare Edge -> `cloudflared` local daemon -> Vite (`127.0.0.1:5173`, allowed via `VITE_ALLOWED_HOSTS=hostel.sohaildevops.site`) -> `/api/*` & `/health` proxied to Wrangler (`127.0.0.1:8787`) with `changeOrigin: false`.

---

## 6. Exact Local Testing Commands

1. **Create untracked `.env.local` in workspace root** (`/Users/sohal/Downloads/testing-project/hostel-management/.env.local`):
   ```sh
   VITE_ALLOWED_HOSTS=hostel.sohaildevops.site
   ```
2. **Start both frontend (Vite `:5173`) and backend (Wrangler `:8787`):**
   ```sh
   npm run dev:all
   ```
3. **Run Cloudflare Tunnel locally (after installing `cloudflared`, authenticating, and creating the tunnel + DNS records):**
   ```sh
   cloudflared tunnel --config ~/.cloudflared/config.yml run
   ```
4. **Verify verification commands locally:**
   ```sh
   npm run typecheck && npm run build && npm run worker:typecheck && npm run worker:test
   ```

---

## 7. Automated Test Results

Executed `npm run typecheck && npm run build && npm run worker:typecheck && npm run worker:test` after the final Stage 03C.3 edits:

| Command | Result | Details |
|---|---|---|
| `npm run typecheck` | **Passed** | `tsc -b --pretty false` — zero errors |
| `npm run build` | **Passed** | `tsc -b && vite build` — 1,631 modules transformed, built in 997ms |
| `npm run worker:typecheck` | **Passed** | `tsc --noEmit` + `tsc -p tsconfig.tooling.json --noEmit` — zero errors |
| `npm run worker:test` | **Passed** | **16 test files, 56 tests passed (0 failed, 0 skipped)** in 1.16s |

`worker/tests/tenant-subdomain-auth.test.ts` (2 comprehensive end-to-end integration tests) verifies:
- Rejecting tenant requests while domain `verificationStatus` is `PENDING` (`403 UNVERIFIED_DOMAIN`)
- Rejecting TXT verification when missing or incorrect (`verified: false`, never authenticating via CNAME alone)
- Passing TXT verification via `_hm-verify.<hostname>` -> allowing activation -> allowing `POST /api/tenant/auth/admin/login` and `POST /api/tenant/auth/student/login` on the verified subdomain
- Emitting `; Secure; HttpOnly; SameSite=Lax; Path=/api/tenant` on `hm_tenant_session` when Cloudflare Tunnel headers (`CF-Visitor: {"scheme":"https"}` / `X-Forwarded-Proto: https`) are present, while omitting `; Secure` over plain HTTP
- Rejecting invalid passwords (`401`), unknown hostnames (`404`), cross-hostel session replay (`401`), student access to admin route (`403`), and Control Plane <-> Tenant Plane session crossing (`401` / `403`).

Source check confirmation: `grep -rnE "Sohail Student Residency|sohail-student-residency" src/ worker/src/` returned zero matches.

---

## 8. Remaining Manual Configuration (Requires User Action / Approval)

No DNS records or production deployments were performed automatically. Before live subdomain login testing:
1. **Install `cloudflared` CLI:** Checked via `which cloudflared` -> currently `cloudflared not found`. Run `brew install cloudflared`.
2. **Authenticate & create a local tunnel:**
   - `cloudflared tunnel login`
   - `cloudflared tunnel create hostel-local-dev` (creates `~/.cloudflared/<TUNNEL_UUID>.json`)
   - Copy `.cloudflared/config.example.yml` to `~/.cloudflared/config.yml` and fill in `<TUNNEL_UUID>` and your username.
3. **Create manual Cloudflare DNS records:**
   - **CNAME Record:** `hostel` (`hostel.sohaildevops.site`) -> `<TUNNEL_UUID>.cfargotunnel.com` (Proxied / Orange cloud)
   - **TXT Verification Record:** Open `http://localhost:5173/super-master/login` -> **Hostel Registry** -> edit **Sohail Student Residency** -> **Domain** tab -> copy `_hm-verify.hostel.sohaildevops.site` and `hm-domain-verify=<token>` -> add TXT record in Cloudflare DNS (DNS only).
4. **Verify & Activate Hostel A:** Click **Verify Domain Ownership (TXT)** in the Domain tab, then click **Activate** for `Sohail Student Residency`.

---

## 9. Known Limitations

1. **`cloudflared` Not Installed Locally:** Live edge-to-localhost HTTPS tunneling could not be executed in this environment (`cloudflared not found`), so live DNS propagation and edge TLS delivery remain unverified until you run the manual steps above.
2. **Live Hostel A Currently Unverified & Inactive (`PENDING` / `DOMAIN_PENDING`):** `hostel.sohaildevops.site` intentionally fails closed with `403 UNVERIFIED_DOMAIN` until DNS TXT verification succeeds and Super Master activates Hostel A.
3. **No Live Student Account Provisioned Yet in Hostel A:** Student admission / creation APIs and UI belong to an upcoming Hostel Admin stage, so Student authentication (`POST /api/tenant/auth/student/login` at `/student/login`) is verified in automated tests (`worker/tests/tenant-subdomain-auth.test.ts` and `worker/tests/tenant-auth.test.ts`) rather than against a live student user row in `sohail-student-residency`.
4. **SSL Status Field (`hostel_domains.ssl_status`):** Remains `PENDING` until Cloudflare Edge certificate verification / production integration updates it cleanly in a future stage.
5. **Initial Admin Password Reset Flag:** The bootstrapped `HOSTEL_ADMIN` (`sohailkhan88008@gmail.com`) currently has `must_reset_password = true`; the `/api/tenant/auth/change-password` endpoint handles password updates once authenticated.
