# Tenant Isolation & Custom Domain Resolution

**Document Status:** Stage 02B Foundation  
**Implementation:**  
- [worker/src/modules/domains/normalizer.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/modules/domains/normalizer.ts)  
- [worker/src/services/tenant-resolution.service.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/services/tenant-resolution.service.ts)  
- [worker/src/middleware/domain-resolver.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/middleware/domain-resolver.ts)  
- [worker/src/middleware/tenant-context.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/middleware/tenant-context.ts)  

---

## 1. Custom Domain Resolution Pipeline

Every hostel uses an independent custom domain (e.g., `www.hostela.com`, `www.hostelb.in`, `www.hostelc.com`; no hostel subdomains).

1. **Canonical Host Extraction:** Middleware reads **only** the HTTP `Host` header provided by Cloudflare edge termination. Headers like `X-Forwarded-Host`, `X-Tenant-Id`, or query/body `tenantId` parameters are ignored.
2. **Strict Normalization & Spoofing Checks (`normalizeHostname`):**
   - Rejects missing/empty values, whitespace, `@` userinfo, slashes, query/fragment characters, comma-smuggled multi-host headers, consecutive dots (`..`), IPv4/IPv6 literals, and invalid ports.
   - Strips optional `:port` and single trailing FQDN dot, lowercases ASCII, and enforces RFC label length rules (`<= 63` per label, `<= 253` total).
3. **Control Plane vs. Tenant Plane Split:**
   - Verified `PLATFORM_CONTROL_HOSTS` resolve to `CONTROL_PLANE` (`platformContext`) and never receive a `tenantContext`.
   - All other hostnames are looked up in the trusted `DomainRegistryRepository` (Platform Control Database).
4. **Activation & Verification Gates (`TenantResolutionService`):**
   - Missing domain -> `404 UNKNOWN_DOMAIN`
   - `domainStatus !== 'ACTIVE'` or `verificationStatus !== 'VERIFIED'` -> `403 UNVERIFIED_DOMAIN`
   - `hostelStatus !== 'ACTIVE'` (`SUSPENDED`, `PENDING`, `ARCHIVED`) -> `403 TENANT_SUSPENDED`
   - Missing or inactive `database_configurations` -> `503 DATABASE_CONFIGURATION_ERROR`

---

## 2. Immutable `TenantContext`

Upon successful resolution, the middleware attaches a deeply frozen (`Object.freeze`) `TenantContext`:
- `tenantId`
- `tenantSlug`
- `displayName`
- `canonicalDomain`
- `tenantStatus`
- `r2StoragePrefix`
- `databaseConfigurationReference` (metadata + opaque `secretReference`, never a connection URL)
- `resolvedAt`

**Guarantees:**
- Server-resolved only; unwritable by client input or downstream handlers.
- `/api/tenant/*` routes require `requireTenantContext` (`TENANT_PLANE` + `ACTIVE` status).
- `/api/platform/*` routes require `requireControlPlane` (`CONTROL_PLANE` + `tenantContext === undefined`), blocking tenant domains from reaching Super Master routes.
- API responses (e.g., `/api/tenant/context`) strip internal secret references before serialization.

---

## 3. Future Cloudflare for SaaS & Custom Domain SSL Requirements

Before onboarding live customer custom domains in production (`OPEN_DECISIONS.md` #4):
1. **Cloudflare for SaaS (Custom Hostnames):** Configure a fallback origin on the platform Cloudflare zone; hostel operators point a `CNAME` to the fallback origin.
2. **Automated Domain Control Validation (DCV) & TLS:** Cloudflare issues and renews edge SSL certificates per custom hostname via HTTP/TXT DCV.
3. **Registry Synchronization:** `hostel_domains.verification_status` and `ssl_status` will be updated via Cloudflare custom hostname status webhooks/polling before `TenantResolutionService` allows live traffic.
4. **Super Master Origin Protection:** Protect `PLATFORM_CONTROL_HOSTS` with Cloudflare Zero Trust / Access and strict MFA in addition to Stage 03 Super Master authentication.
