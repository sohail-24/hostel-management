# Technical Decisions Register

This document records **confirmed architectural decisions** established for Stage 01 and explicitly distinguishes them from **open technical decisions** that require stakeholder/mentor approval before Stage 02+ implementation.

---

## 1. Confirmed Architectural Decisions

### TD-001: Database-per-Tenant via Independent Neon Projects (Option B)
- **Decision:** Every hostel receives its own completely isolated Neon PostgreSQL project with an independent connection URL. A separate Neon project acts as the **Platform Control Database** for the Super Master.
- **Rationale:** Maximizes data isolation, simplifies compliance/offboarding (a tenant's data can be backed up, migrated, or decommissioned independently), and eliminates cross-tenant data leakage risk in SQL queries.
- **Constraints:** Never consolidate multiple hostels into a shared operational database. Operational student data must never be written to the Platform Control Database.

### TD-002: Modular Monolith on Cloudflare Workers (TypeScript)
- **Decision:** Build the backend as a **modular monolith** running on a single centralized **Cloudflare Workers** application written in TypeScript.
- **Rationale:** Minimizes distributed systems overhead, operational complexity, latency, and deployment surface while enforcing strict internal module boundaries (`control-plane`, `tenant-routing`, `auth`, `hostel-ops`, `storage`, `integrations`).
- **Constraints:** Do not split into microservices unless explicitly approved in a future architectural revision.

### TD-003: Drizzle ORM for PostgreSQL Data Access
- **Decision:** Use **Drizzle ORM** across both the Platform Control Database and Individual Hostel Databases.
- **Rationale:** Lightweight, TypeScript-first, edge/serverless-compatible (works cleanly in Cloudflare Workers with Neon serverless/HTTP/WebSocket drivers), and supports strict compile-time schema separation between Control DB schemas and Tenant DB schemas.

### TD-004: Independent Custom Domains Only (No Subdomains)
- **Decision:** Every hostel is accessed via its own independent custom domain (e.g., `www.hostela.com`, `www.hostelb.in`, `www.hostelc.com`). No tenant subdomains will be provisioned.
- **Rationale:** Provides full white-label branding for each hostel and avoids coupling tenant identity to a shared wildcard platform domain.
- **Constraints:** A single centralized Cloudflare Workers application resolves the incoming `Host` header against the Platform Control Database.

### TD-005: Centralized Cloudflare R2 Storage with Tenant Key Prefixes
- **Decision:** Use one centralized Cloudflare R2 bucket (10 GB initial planned capacity) shared across all hostels, segmented by tenant-specific prefixes (e.g., `hostel-a/students/`, `hostel-a/documents/`).
- **Rationale:** Simplifies storage management and cost control during initial SaaS scaling while keeping object organization clean.
- **Constraints:** Key prefixes do not constitute security. All object access must pass through backend authentication, RBAC, and tenant-prefix validation.

### TD-006: Frontend Stack Standardization
- **Decision:** Build the frontend with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **React Router**, **Shadcn UI** patterns, and **Lucide React Icons**.
- **Rationale:** High developer velocity, accessible component primitives, consistent theming capabilities (needed for per-hostel branding), and strong TypeScript alignment with the backend.

### TD-010: Single Responsive Web Application with Mobile-First Strategy
- **Decision:** Deliver all three role experiences (**Student Portal**, **Hostel Admin**, **Super Master**) within **one unified responsive web application** using a **mobile-first** design strategy.
- **Priority Hierarchy:**
  1. **Student Portal:** Phone-first (primary users are hostel students on smartphones).
  2. **Hostel Admin:** Mobile-first, progressively enhanced for tablets and desktops.
  3. **Super Master:** Desktop-optimized, fully responsive across tablets and phones.
- **Rationale:** Avoids maintaining three separate frontend apps, guarantees consistent branding and shared UI primitives, and prioritizes real-world smartphone ergonomics rather than shrinking desktop layouts.

### TD-007: Super Master Exclusive Control of Tenant Provisioning & Integrations
- **Decision:** Only the **Super Master** configures hostel-specific resources (Neon URL, Razorpay credentials, Resend config, custom domain, hostel name/branding, initial Hostel Admin account) and global integrations (Google OAuth, WhatsApp Business API, Cloudflare R2).
- **Rationale:** Centralizes security-sensitive credential onboarding and prevents tenants from misconfiguring shared infrastructure or spoofing domains/senders.

### TD-008: Logical Separation of Platform Billing vs. Student Fee Payments
- **Decision:** Platform subscription payments (B2B: Hostel → SaaS Platform) and student fee payments (B2C: Student → Hostel) are strictly separated in configuration, credentials, webhooks, and data storage.
- **Rationale:** Prevents financial commingling, supports per-hostel Razorpay accounts, and ensures regulatory/accounting clarity.

### TD-009: Future Gemini Integration via Google AI Studio
- **Decision:** Reserve integration hooks/architecture for future AI capabilities powered by Gemini (via Google AI Studio), without implementing them in Stage 01.
- **Rationale:** Aligns with development tooling while ensuring core multi-tenant security and isolation foundations are completed first.

---

## 2. Decisions Explicitly Left Open (Deferred to Approval)

The following technical choices are **NOT** finalized in Stage 01 and must not be assumed during implementation without explicit sign-off (see [OPEN_DECISIONS.md](./OPEN_DECISIONS.md) for full details and options):

1. **Neon Project Provisioning Strategy:** Manual creation by Super Master vs. automated provisioning via Neon Management API.
2. **Database Connection Pooling & Driver Mode:** Neon HTTP fetch driver vs. WebSocket Pool vs. Cloudflare Hyperdrive inside Workers, plus per-request client caching/eviction strategy.
3. **Authentication & Session Architecture:** Unified vs. role-scoped auth flows, JWT vs. opaque session tokens (KV/DB-backed), Google OAuth callback domain handling across custom domains, and password hashing algorithm compatible with Cloudflare Workers CPU limits.
4. **Custom Domain Routing & SSL Provisioning:** Cloudflare for SaaS (Custom Hostnames) vs. Cloudflare Zone-level DNS routing and automated certificate lifecycle.
5. **WhatsApp Business API Multi-Tenant Strategy:** Single platform WABA sender vs. per-hostel sender/phone number mapping under global credentials.
6. **Razorpay Payment & Webhook Architecture:** Standard API credentials per hostel vs. Razorpay Route/Partner model, and custom-domain vs. central platform webhook URL design.
7. **Central Secret Management:** Cloudflare Workers Secrets vs. encrypted columns in Platform Control DB (envelope encryption with KMS/master secret) vs. Cloudflare Secrets Store.
8. **Database Backup, Recovery & Retention Policy:** Neon branching/PITR tiers, automated backup schedules, and tenant offboarding export/deletion procedures.
9. **Platform Subscription Model & Enforcement:** Billing cadence, grace periods, read-only vs. hard-lock suspension behavior, and payment gateway choice for SaaS subscriptions.
10. **Super Master Portal Domain & Frontend Deployment Topology:** Hosting the frontend on Cloudflare Pages/Workers Assets vs. separate origin, and isolating the Super Master admin domain from tenant custom domains.
