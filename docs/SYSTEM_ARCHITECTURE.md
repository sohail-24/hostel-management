# System Architecture — Multi-Tenant Hostel Management SaaS

**Document Status:** Stage 01 Architecture Design  
**Architectural Pattern:** Edge-Hosted Modular Monolith with Isolated Per-Tenant Databases  

---

## 1. High-Level System Architecture

The system operates as a two-plane architecture served by a centralized **Cloudflare Workers** application:

1. **Control Plane (Super Master):** Manages platform governance, tenant registry, custom domain mappings, database secret references, integration configuration references, subscriptions, activation states, and platform audit logs via the **Platform Control Database**.
2. **Tenant Plane (Individual Hostels):** Serves Hostel Admins and Hostel Students on each hostel's independent custom domain, routing operations exclusively to that hostel's dedicated **Neon PostgreSQL project** and tenant-prefixed paths in the centralized **Cloudflare R2** bucket.

```mermaid
flowchart TB
    subgraph Clients["Client Layer (React + Vite + Tailwind + Shadcn)"]
        SMClient["Super Master Portal (Platform Control Origin)"]
        HAClient["Hostel Admin UI (Custom Domains)"]
        HSClient["Hostel Student Portal (Custom Domains)"]
    end

    subgraph Edge["Centralized Edge Application (Cloudflare Workers - Modular Monolith)"]
        Router["Hostname & Tenant Resolver"]
        AuthBoundary["Auth & RBAC Boundary"]
        ControlMod["Control Plane Module"]
        TenantMod["Hostel Operations Module"]
        StorageMod["R2 Storage Gateway"]
        IntegMod["Integration Adapter Layer"]
    end

    subgraph DataPlane["Isolated PostgreSQL Layer (Neon)"]
        ControlDB[("Platform Control DB (Neon Project 0)")]
        HostelADB[("Hostel A DB (Neon Project A)")]
        HostelBDB[("Hostel B DB (Neon Project B)")]
        HostelCDB[("Hostel C DB (Neon Project C)")]
    end

    subgraph SharedInfra["Centralized Storage & External Services"]
        R2[("Cloudflare R2 Bucket (10 GB Shared, Prefixed)")]
        GlobalExt["Global Integrations (Google OAuth, WhatsApp Business API)"]
        TenantExt["Hostel-Scoped Integrations (Razorpay, Resend)"]
        PlatformPay["Platform Subscription Billing (Razorpay Platform Account)"]
    end

    SMClient --> Router
    HAClient --> Router
    HSClient --> Router

    Router --> AuthBoundary
    AuthBoundary --> ControlMod
    AuthBoundary --> TenantMod

    ControlMod --> ControlDB
    ControlMod --> PlatformPay
    TenantMod --> HostelADB
    TenantMod --> HostelBDB
    TenantMod --> HostelCDB

    TenantMod --> StorageMod
    ControlMod --> StorageMod
    StorageMod --> R2

    TenantMod --> IntegMod
    IntegMod --> GlobalExt
    IntegMod --> TenantExt
```

---

## 2. Super Master Architecture (Control Plane)

The **Super Master** is the exclusive platform owner and the only role permitted to interact with the Control Plane.

### Core Capabilities
- **Hostel Onboarding & Registry:** Creates hostel entries, assigns canonical `hostel_id` and storage prefix slug, and manages activation lifecycle (`pending`, `active`, `suspended`, `archived`).
- **Database Credential Registration:** Registers and updates secret references for each hostel's independent Neon PostgreSQL connection URL.
- **Custom Domain Management:** Maps verified custom hostnames (e.g., `www.hostela.com`, `www.hostelb.in`) to a single `hostel_id`.
- **Integration Provisioning:**
  - *Per-Hostel:* Configures Razorpay credentials, Resend sender/API config, hostel name/branding, and provisions initial Hostel Admin accounts.
  - *Global:* Configures and governs Google OAuth, WhatsApp Business API, and Cloudflare R2 access.
- **Platform Subscription Management:** Tracks SaaS plans, renewals, and platform subscription payments (strictly separated from student fee payments).
- **Platform Audit Logging:** Records security-sensitive and administrative Control Plane actions.

---

## 3. Individual Hostel Architecture (Tenant Plane)

Each hostel operates as a logically and physically isolated operational unit behind its custom domain:

- **Hostel Admin:** Manages room inventory, bed allocations, student admissions, daily/periodic attendance, fee structures, student fee payments, complaint resolution, and hostel notices.
- **Hostel Student:** Views personal profile, room/bed assignment, attendance history, fee dues/receipts, submits and tracks complaints, and reads notices.
- **Branding & Configuration:** Dynamically themed in the frontend using the hostel name, logo, and branding configuration resolved for the active custom domain.
- **Zero Cross-Tenant Awareness:** Neither Hostel Admins nor Hostel Students have visibility into other hostels or the Platform Control Database.

---

## 4. Platform Control Database vs. Independent Neon Projects

### 4.1 Platform Control Database
A dedicated Neon PostgreSQL project accessed **only** by the Control Plane and the Tenant Resolution layer:
- **Contains:** Hostel registry, Hostel IDs, custom domain mappings, database secret references, integration configuration references, platform subscription records, activation status, and platform audit logs.
- **Excludes:** All student PII, admissions, rooms, beds, attendance, student fee ledgers, complaints, and notices.

### 4.2 Independent Hostel Neon Projects (Option B)
Each hostel gets its own Neon PostgreSQL project:
- **Contains:** Hostel operational metadata, hostel administrators, students, rooms, beds, admissions, attendance, fees, student payments, complaints, and notices.
- **Drizzle Schema Separation:** The codebase maintains two distinct Drizzle schema packages/namespaces (`control-db` and `hostel-db`) so Control Plane queries can never reference operational tables and Tenant queries can never target the Control Database.

---

## 5. Custom Domain Resolution Flow

All tenant traffic terminates at the single centralized Cloudflare Workers application. No tenant subdomains are used.

```mermaid
sequenceDiagram
    autonumber
    actor User as Hostel Admin / Student
    participant Edge as Cloudflare Workers Router
    participant Control as Platform Control DB (Neon)
    participant Secrets as Secret Resolver
    participant TenantDB as Hostel Neon Project
    participant App as Hostel Operations Module

    User->>Edge: HTTPS Request (Host: www.hostela.com)
    Edge->>Edge: Normalize & validate Host header
    Edge->>Control: Lookup domain mapping ("www.hostela.com")
    alt Domain unknown or Hostel suspended
        Control-->>Edge: Not Found / Inactive status
        Edge-->>User: 404 Unknown Domain or 403 Suspended
    else Hostel active
        Control-->>Edge: hostel_id, branding, db_secret_ref, integration_refs
        Edge->>Secrets: Resolve Neon connection URL for db_secret_ref
        Secrets-->>Edge: Decrypted Tenant Connection URL
        Edge->>App: Bind TenantContext (hostel_id, role, branding, TenantDB)
        App->>TenantDB: Execute Drizzle query for Hostel A only
        TenantDB-->>App: Hostel A operational data
        App-->>User: Scoped HTTP / JSON / UI Response
    end
```

### Domain Routing Safeguards
- Host headers are normalized (lowercased, port stripped, validated against strict hostname rules).
- Unknown or unverified hostnames are rejected immediately before any tenant logic runs.
- Tenant context is immutable for the duration of the request and never accepted from client-supplied headers, query parameters, or request bodies (e.g., an incoming `hostel_id` payload is ignored or rejected if mismatched).

---

## 6. Centralized Cloudflare R2 Storage Architecture

All uploaded files across all hostels reside in **one centralized 10 GB (initial) R2 bucket**, organized strictly by tenant key prefix:

```text
<central-r2-bucket>/
├── hostel-a/
│   ├── branding/          # Hostel logo & brand assets
│   ├── students/          # Student profile photos
│   ├── admissions/        # Admission ID proofs & forms
│   ├── receipts/          # Generated/uploaded payment receipts
│   └── documents/         # Other hostel documents
└── hostel-b/
    ├── branding/
    ├── students/
    ├── admissions/
    ├── receipts/
    └── documents/
```

### Access & Authorization Flow
1. **No Public Bucket Listing / Guessable Direct Paths:** Raw bucket URLs must not be exposed as unauthenticated public directories.
2. **Backend-Mediated Access:** Clients upload and retrieve files through authenticated Worker endpoints (or short-lived backend-authorized signed URLs / Worker-proxied streams).
3. **Mandatory Prefix Enforcement:** The Storage Gateway derives the allowed prefix strictly from the authenticated user's verified `hostel_id` / tenant slug and checks object ownership in the Hostel DB (e.g., a Hostel Student may only read their own photo, admission documents, and receipts, not another student's).

---

## 7. Integration Architecture

| Integration | Scope | Controlled By | Purpose |
| :--- | :--- | :--- | :--- |
| **Neon PostgreSQL** | Per-Hostel + Control DB | Super Master | Isolated relational persistence via Drizzle ORM |
| **Razorpay (Student Fees)** | Per-Hostel | Super Master (configured per hostel) | Collecting student hostel fees directly for each hostel |
| **Razorpay / Billing (Platform)** | Platform-wide | Super Master | Collecting SaaS platform subscription fees from hostels |
| **Resend** | Per-Hostel | Super Master (configured per hostel) | Transactional emails (admissions, receipts, notices, auth) |
| **Google OAuth** | Global | Super Master | Optional/federated sign-in (callback routing strategy pending Open Decisions) |
| **WhatsApp Business API** | Global | Super Master | Platform-managed notifications/alerts to admins/students |
| **Cloudflare R2** | Global | Super Master | Centralized tenant-prefixed file storage |
| **Gemini (Google AI Studio)** | Future Stage | Super Master | Planned AI assistance features respecting tenant boundaries |

### Payment Separation Boundary
```mermaid
flowchart LR
    subgraph PlatformBilling["Platform Subscription Flow (B2B)"]
        Owner["Hostel Operator"] --> PlatformPayAPI["Control Plane Billing API"]
        PlatformPayAPI --> PlatformRZP["Platform Razorpay Account"]
        PlatformRZP -->|Webhook| PlatformWH["Control Plane Webhook Handler"]
        PlatformWH --> ControlDB[("Platform Control DB")]
    end

    subgraph StudentFees["Student Fee Flow (B2C)"]
        Student["Hostel Student"] --> TenantPayAPI["Tenant Fee Payment API"]
        TenantPayAPI --> HostelRZP["Hostel-Specific Razorpay Account"]
        HostelRZP -->|Webhook| TenantWH["Tenant Webhook Handler"]
        TenantWH --> HostelDB[("Individual Hostel Neon DB")]
    end
```

---

## 8. Authentication and Authorization Boundaries

1. **Plane Separation:**
   - **Control Plane Sessions (Super Master):** Validated exclusively against the Platform Control Database and Super Master origin. Never valid on tenant custom domains.
   - **Tenant Plane Sessions (Hostel Admin / Hostel Student):** Validated against the resolved hostel's Neon database and **strictly bound to the `hostel_id` and custom domain** on which the session was issued.
2. **Defense Against Cross-Tenant Token Replay:**
   - Every tenant session/token embeds `hostel_id`, `user_id`, and `role`.
   - Middleware asserts `session.hostel_id === resolvedTenant.hostel_id` on every request; mismatch results in immediate `401 Unauthorized` / `403 Forbidden` and security audit logging.
3. **Role-Based Access Control (RBAC):**
   - **Super Master:** Control Plane routes only; cannot impersonate students silently without explicit audited mechanisms (if ever introduced).
   - **Hostel Admin:** All operational endpoints for their own `hostel_id` only; zero access to Control Plane mutations.
   - **Hostel Student:** Read/self-service endpoints scoped strictly by `student_id === session.user_id` within `resolvedTenant.hostel_id`.
