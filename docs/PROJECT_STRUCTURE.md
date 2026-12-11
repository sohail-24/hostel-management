# Proposed Project Structure (Modular Monolith)

**Document Status:** Stage 01 Proposal (No source code created yet)  
**Architecture Style:** Modular Monolith (Single Repository)  

---

## 1. Design Principles

1. **Clear Separation of Concerns:** Frontend, Cloudflare Workers Backend, Control DB schemas, and Tenant DB schemas live in cleanly bounded directories.
2. **Compile-Time Guardrails Against Data Mixing:** Separate Drizzle schema trees (`db/control/` vs. `db/hostel/`) prevent accidental joins or queries across the Platform Control Database and Individual Hostel Databases.
3. **Modular Monolith Boundaries:** Backend business logic is organized into cohesive domain modules inside one deployable Cloudflare Workers service, avoiding premature microservice complexity.
4. **Future-Ready Without Premature Code:** Structure anticipates Stage 02+ modules (auth, tenant resolution, storage, integrations, tests) without implementing application code in Stage 01.

---

## 2. Proposed Repository Layout (Stage 02A Frontend + Planned Backend)

In Stage 02A, the unified responsive React frontend is initialized at the repository root (`src/`, `public/`, `index.html`, `vite.config.ts`) so Vite tooling, Tailwind CSS, and TypeScript remain standard and lightweight, while reserving `worker/` (or `api/`) for the Cloudflare Workers modular monolith in subsequent backend stages.

```text
hostel-management/
├── docs/                                   # Stage 01+ architecture, decisions, security & runbooks
│   ├── PRIMARY_ARCHITECTURE.md
│   ├── TECHNICAL_DECISIONS.md
│   ├── SYSTEM_ARCHITECTURE.md
│   ├── PROJECT_STRUCTURE.md
│   ├── SECURITY_REQUIREMENTS.md
│   └── OPEN_DECISIONS.md
│
├── src/                                    # Unified Mobile-First Frontend (React + TypeScript + Vite + Tailwind)
│   ├── app/                                # Router, global providers, app-level composition
│   │   ├── router.tsx
│   │   └── providers.tsx
│   ├── components/
│   │   ├── ui/                             # Reusable UI primitives (buttons, inputs, badges, sheets)
│   │   ├── layout/                         # Responsive shell, header, mobile nav, portal layouts
│   │   └── shared/                         # Brand mark, role portal indicators, reusable patterns
│   ├── features/
│   │   ├── entry/                          # Landing / portal entry experience ("HOSTEL MANAGEMENT")
│   │   ├── super-master/                   # Super Master portal entry & placeholder workspace
│   │   ├── hostel-admin/                   # Hostel Admin portal entry & placeholder workspace
│   │   └── student/                        # Student Portal entry & placeholder workspace
│   ├── hooks/                              # Custom responsive & UI hooks
│   ├── lib/                                # Pure utilities (cn class helper, portal metadata)
│   ├── styles/                             # Global CSS, Tailwind v4/v3 theme tokens, typography
│   ├── types/                              # Frontend role & navigation types
│   ├── App.tsx
│   └── main.tsx
│
├── public/                                 # Static assets & favicon
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
├── vite.config.ts
│
├── worker/                                 # Planned Backend Modular Monolith (Cloudflare Workers - Future Stage)
│   ├── src/
│       │   ├── index.ts                    # Worker entrypoint & top-level request pipeline
│       │   ├── config/                     # Typed environment bindings (R2, Control DB, Secrets, KV if used)
│       │   ├── middleware/
│       │   │   ├── domain-resolver.ts      # Hostname normalization & Platform Control DB tenant lookup
│       │   │   ├── auth-guard.ts           # Session validation & tenant-to-session binding checks
│       │   │   ├── rbac.ts                 # Role checks (Super Master vs. Hostel Admin vs. Hostel Student)
│       │   │   ├── rate-limit.ts           # Edge rate-limiting guards
│       │   │   └── audit-context.ts        # Request correlation IDs, IP/UA extraction
│       │   │
│       │   ├── modules/
│       │   │   ├── auth/                   # Password hashing, session issuance/revocation, Google OAuth flow
│       │   │   ├── tenant-management/      # Super Master hostel onboarding, domain mapping, status, admin bootstrap
│       │   │   ├── subscriptions/          # Platform subscription plans, billing state, platform Razorpay webhooks
│       │   │   ├── hostel-ops/             # Tenant-scoped operational domains:
│       │   │   │   ├── profile/            # Hostel info & branding consumption
│       │   │   │   ├── rooms-beds/         # Room & bed inventory and allocation
│       │   │   │   ├── students/           # Student profiles & directory
│       │   │   │   ├── admissions/         # Admission workflow & document metadata
│       │   │   │   ├── attendance/         # Attendance tracking & reporting
│       │   │   │   ├── fees-payments/      # Student fee schedules, invoices, hostel Razorpay webhooks, receipts
│       │   │   │   ├── complaints/         # Student complaints & resolution workflow
│       │   │   │   └── notices/            # Hostel announcements & notices
│       │   │   ├── storage/                # R2 Storage Gateway (prefix enforcement, MIME/size checks, signed access)
│       │   │   ├── integrations/           # External provider adapters:
│       │   │   │   ├── razorpay/           # Credential-scoped Razorpay client & webhook signature verifier
│       │   │   │   ├── resend/             # Hostel-scoped Resend email sender
│       │   │   │   ├── whatsapp/           # Global WhatsApp Business API adapter
│       │   │   │   ├── google-oauth/       # Global Google OAuth client
│       │   │   │   └── gemini/             # Future Google AI Studio / Gemini adapter (reserved)
│       │   │   └── audit/                  # Control-plane and tenant-plane audit log writers
│       │   │
│       │   └── db/                         # Database connection managers & Drizzle clients
│       │       ├── control/
│       │       │   ├── schema/             # Drizzle schema ONLY for Platform Control Database
│       │       │   ├── migrations/         # Control DB migrations
│       │       │   └── client.ts           # Control DB connection factory
│       │       └── hostel/
│       │           ├── schema/             # Drizzle schema ONLY for Individual Hostel Databases
│       │           ├── migrations/         # Tenant DB migrations (applied across all hostel Neon projects)
│       │           └── client.ts           # Per-request Tenant DB connection factory using resolved secret
│       │
│       ├── tests/                          # Unit, integration & security boundary tests (Workers runtime)
│       ├── wrangler.toml                   # Cloudflare Workers configuration (no secrets committed)
│       └── tsconfig.json
│
├── packages/
│   └── shared/                             # Shared TypeScript contracts, Zod schemas, role enums, error codes
│       ├── src/
│       │   ├── constants/                  # Roles, statuses, storage prefix builders, error codes
│       │   ├── schemas/                    # Shared request/response validation schemas
│       │   └── utils/                      # Pure helpers (hostname normalization, currency/date formatting)
│       └── package.json
│
├── tests/                                  # Cross-app / end-to-end & multi-tenant isolation test suites
│   ├── e2e/                                # Custom domain routing & role workflows
│   └── security/                           # Cross-tenant isolation, RBAC, R2 prefix escape & webhook tests
│
├── scripts/                                # Operational tooling (e.g., multi-tenant Drizzle migration runner)
├── package.json                            # Workspace root configuration (e.g., pnpm/npm workspaces)
├── tsconfig.base.json                      # Shared TypeScript compiler settings
└── .gitignore
```

---

## 3. Module Ownership & Dependency Rules

To preserve clean boundaries inside the modular monolith:

1. **`db/control` vs. `db/hostel` Isolation:**
   - `modules/tenant-management` and `modules/subscriptions` import `db/control` only.
   - `modules/hostel-ops/*` imports `db/hostel` only and receives a `TenantDb` handle from the request context—never a raw connection string or `ControlDb` handle (except read-only resolved tenant configuration metadata).
2. **`modules/storage` as the Sole R2 Gatekeeper:**
   - No feature module may access the Cloudflare R2 binding directly. All object puts/gets/deletes must go through `modules/storage`, which enforces `hostel_id` prefixing and authorization checks.
3. **`modules/integrations` Credential Scoping:**
   - `razorpay` and `resend` adapters accept explicit per-request credentials resolved for either the active hostel (student payments/emails) or the platform (subscription payments), preventing accidental fallback to another tenant's keys.
4. **Shared Package Purity:**
   - `packages/shared` contains only pure TypeScript types, validation schemas, and deterministic helpers—zero database drivers, secrets, or Cloudflare/browser-specific globals.
