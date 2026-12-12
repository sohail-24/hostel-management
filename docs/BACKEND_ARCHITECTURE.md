# Backend Architecture — Cloudflare Workers Modular Monolith (Stage 02B)

**Document Status:** Stage 02B Foundation (Pre-Auth, Pre-Live-Provisioning)  
**Runtime:** Cloudflare Workers + TypeScript + Hono + Drizzle ORM  

---
##Date:12-12-2026
## 1. Architectural Overview

The backend is implemented inside `worker/` as a **single modular monolith** running on **Cloudflare Workers** using **Hono** and **TypeScript**, cleanly separated from the React frontend (`src/`).

No microservices are introduced. Isolation between the **Control Plane** (Super Master) and **Tenant Plane** (Individual Hostels) is enforced through:
1. Separated Drizzle schemas and connection factories (`worker/src/database/control/` vs. `worker/src/database/hostel/`).
2. Hostname-based plane and tenant resolution middleware (`worker/src/middleware/domain-resolver.ts`).
3. Immutable server-side `TenantContext` and strict plane guards (`worker/src/middleware/tenant-context.ts`, `worker/src/security/plane-guard.ts`).
4. Fail-closed `SecretProvider` abstraction (`worker/src/modules/secrets/`).

---

## 2. Backend Module Layout

```text
worker/
├── src/
│   ├── index.ts                          # Worker entrypoint
│   ├── app.ts                            # Hono app assembly, dependency injection, error boundary
│   ├── config/
│   │   ├── env.ts                        # Non-secret environment binding parser
│   │   └── platform.ts                   # Control-plane host matching & route prefix constants
│   ├── middleware/
│   │   ├── request-id.ts                 # Correlation ID assignment (`x-request-id`)
│   │   ├── domain-resolver.ts            # Host header normalization & trusted registry resolution
│   │   └── tenant-context.ts             # `requireTenantContext` and `requireControlPlane` guards
│   ├── modules/
│   │   ├── domains/
│   │   │   ├── normalizer.ts             # RFC-aware hostname canonicalization & spoof checks
│   │   │   └── repository.ts             # Control DB domain lookup interface & Drizzle repo
│   │   ├── tenants/
│   │   │   └── repository.ts             # Control DB hostel registry lookup
│   │   ├── databases/
│   │   │   └── repository.ts             # Control DB database-configuration metadata lookup
│   │   ├── secrets/
│   │   │   ├── provider.ts               # SecretProvider contract & scope assertions
│   │   │   ├── unconfigured-provider.ts  # Fail-closed unconfigured production adapter
│   │   │   └── index.ts
│   │   └── routes/
│   │       ├── health.ts                 # `/health` non-sensitive readiness probe
│   │       ├── platform.ts               # `/api/platform/*` (Control Plane only)
│   │       └── tenant.ts                 # `/api/tenant/*` (Tenant Plane only)
│   ├── database/
│   │   ├── control/                      # Platform Control DB schema, relations, client
│   │   ├── hostel/                       # Reusable Hostel DB schema, relations, client
│   │   └── connection-manager.ts         # Secure Neon connection manager
│   ├── security/
│   │   ├── error-sanitizer.ts            # Redacts Postgres URLs, Bearer tokens, Razorpay/Resend keys
│   │   └── plane-guard.ts                # Plane & TenantContext assertion helpers
│   ├── services/
│   │   └── tenant-resolution.service.ts  # Domain -> verified active TenantContext builder
│   └── types/
│       ├── context.ts                    # TenantContext, PlatformContext, WorkerEnv, AppEnv
│       ├── errors.ts                     # Typed domain/security AppError hierarchy
│       └── secrets.ts                    # Global & hostel-scoped secret reference types
├── drizzle/
│   ├── control/drizzle.config.ts
│   └── hostel/drizzle.config.ts
├── tests/                                # Offline unit & isolation test suites (Vitest)
├── wrangler.toml
├── tsconfig.json
└── package.json
```

---

## 3. Request Lifecycle & Plane Routing

1. **Correlation ID (`requestIdMiddleware`):** Every request receives a UUID `requestId` and `x-request-id` response header.
2. **Health Endpoint (`/health`):** Returns safe runtime metadata (environment, driver mode, whether secret provider is configured) without resolving a tenant domain or exposing credentials.
3. **Domain & Plane Resolution (`createDomainResolverMiddleware`):**
   - Reads **only** the canonical `Host` header.
   - Normalizes and validates syntax via `normalizeHostname`.
   - Matches against `PLATFORM_CONTROL_HOSTS` -> assigns `CONTROL_PLANE` (`platformContext`) with zero `tenantContext`.
   - Otherwise resolves through `TenantResolutionService` against `DomainRegistryRepository` -> assigns `TENANT_PLANE` with a frozen `TenantContext`.
4. **Route Group Enforcement:**
   - `/api/platform/*` requires `requireControlPlane` (rejects any custom-domain request with `403 PLANE_ISOLATION_VIOLATION`).
   - `/api/tenant/*` requires `requireTenantContext` (rejects Control Plane hosts or missing/suspended tenants with `403`).
5. **Centralized Error Boundary:** All `AppError` instances serialize safe error codes/messages passed through `toSafeErrorMessage`; unexpected internal errors return generic `500 INTERNAL_ERROR` payloads without leaking connection URLs or stack traces.

---

## 4. Deferred Capabilities (Out of Scope for Stage 02B)

- Super Master, Hostel Admin, and Student authentication (deferred to Stage 03 after Stage 02B review).
- Live Neon project connections, migrations execution, and Cloudflare Worker deployment.
- Production secret backend wiring (`UnconfiguredSecretProvider` remains fail-closed until `OPEN_DECISIONS.md` #7 is approved).
- R2, Razorpay, Resend, Google OAuth, and WhatsApp Business API integrations.
