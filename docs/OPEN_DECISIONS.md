# Open Technical Decisions (Requiring Approval Before Stage 02+)

**Document Status:** Stage 01 — Pending Mentor / Stakeholder Review  
**Rule:** Do not implement workarounds or silently commit to any option below without explicit architectural approval.

---

## 1. Neon Project Provisioning Strategy
- **Question:** How will a new Neon PostgreSQL project be created and initialized when the Super Master onboards a new hostel?
- **Options to Evaluate:**
  - *Option A (Manual + Registration):* Super Master creates the Neon project in Neon Console and pastes the connection URL into the Super Master portal, which runs Drizzle schema migrations.
  - *Option B (Automated via Neon Management API):* Super Master portal calls the Neon API using a platform Neon API key to automatically provision the project, branch, database, and run initial migrations.
- **Impacts:** Onboarding speed, secret exposure surface, error handling/rollback during provisioning, and Neon organization/billing plan limits.

---

## 2. Database Connection Pooling & Driver Strategy (Cloudflare Workers)
- **Question:** Which Neon driver and connection pooling mechanism should the Cloudflare Workers modular monolith use across many independent Neon projects?
- **Options to Evaluate:**
  - `@neondatabase/serverless` HTTP fetch mode (`neon()`) for stateless single-query performance vs. WebSocket `Pool` for interactive transactions.
  - Whether Cloudflare Hyperdrive can/should be used, noting Hyperdrive configs are typically bound per static database target rather than dynamically resolved N-tenant URLs at runtime.
  - Per-isolate client caching limits and idle cleanup when a single Worker serves hundreds of independent Neon projects.
- **Impacts:** Transaction support (critical for fee payments and room/bed allocation), cold-start latency, and Worker memory/socket limits.

---

## 3. Authentication & Session Architecture
- **Question:** How should authentication, password hashing, and federated login operate cleanly across N independent custom domains?
- **Sub-decisions Required:**
  1. **Session Token Mechanism:** Short-lived signed JWTs vs. opaque session IDs stored in the respective DB (or Cloudflare KV) with instant revocation support.
  2. **Password Hashing in Workers:** PBKDF2 (via Web Crypto API, native and fast in Workers) vs. Argon2id/scrypt (CPU-time constraints on Cloudflare Workers free/standard plans).
  3. **Google OAuth on Custom Domains:** Google OAuth requires pre-registered redirect URIs. With independent custom domains (`www.hostela.com`, `www.hostelb.in`, etc.), should we use a **central platform OAuth callback broker** (e.g., `auth.platform.com/callback` validating state + signed handoff to the tenant domain) or register each custom domain manually in Google Cloud Console?
  4. **Same Email Across Multiple Hostels:** Since each hostel has an independent database, clarify how identity/UX behaves if the same person is a student or admin in two different hostels.

---

## 4. Custom Domain Routing & SSL Provisioning
- **Question:** How will custom domains be onboarded at the Cloudflare DNS/TLS layer?
- **Options to Evaluate:**
  - *Cloudflare for SaaS (Custom Hostnames):* Hostels point a `CNAME` to a platform fallback origin; Cloudflare automatically provisions and renews SSL certificates for each custom domain.
  - *Individual Cloudflare Zones:* Each domain is added to Cloudflare directly under the platform's account or tenant's account.
- **Sub-decisions Required:**
  - Apex domain (`hostela.com`) vs. `www` (`www.hostela.com`) canonicalization and redirects.
  - Dedicated domain/hostname for the **Super Master Portal** and how it is protected (e.g., Cloudflare Access / Zero Trust + MFA).

---

## 5. WhatsApp Business API Multi-Tenant Strategy
- **Question:** WhatsApp Business API is a global integration controlled by Super Master. How will messaging identity work across multiple hostels?
- **Options to Evaluate:**
  - *Shared Platform Sender:* One verified platform WhatsApp Business number sends templated messages prefixed with the hostel's name.
  - *Per-Hostel Phone Numbers under One WABA / Meta Tech Provider:* Each hostel gets its own sender number managed centrally.
- **Impacts:** Message template approvals, opt-in/compliance tracking, per-hostel usage metering, and reply routing.

---

## 6. Razorpay Payment & Webhook Architecture
- **Question:** How should per-hostel student fee payments and platform subscription payments be structured in Razorpay?
- **Sub-decisions Required:**
  1. **Per-Hostel Credentials Model:** Does the Super Master enter independent Razorpay Key ID / Key Secret / Webhook Secret per hostel, or use **Razorpay Route / Partner API** linked accounts?
  2. **Webhook URL Routing:** Will each hostel's Razorpay dashboard point to `https://<custom-domain>/api/webhooks/razorpay` (resolved via hostname) or a centralized URL like `https://api.platform.com/webhooks/razorpay/<hostel-id>`?
  3. **Platform Subscriptions:** Will Super Master collect SaaS subscriptions via Razorpay Subscriptions API, manual invoicing initially, or another gateway?

---

## 7. Central Secret Management
- **Question:** Where and how should per-hostel Neon PostgreSQL URLs, Razorpay secrets, and Resend API keys be stored and decrypted at runtime?
- **Options to Evaluate:**
  - *Envelope Encryption in Platform Control DB:* Encrypted columns using AES-GCM with a master KEK stored in Cloudflare Workers Secrets (supports dynamic onboarding of unlimited hostels without redeploying the Worker).
  - *Cloudflare Secrets Store / External KMS:* Fetching tenant secrets from a dedicated secrets manager API.
- **Impacts:** Secret rotation, Worker cold-start latency, and blast radius if the Control DB is ever compromised.

---

## 8. Database Backup, Recovery & Tenant Offboarding
- **Question:** What are the RPO/RTO targets, backup policies, and offboarding procedures across N Neon projects?
- **Sub-decisions Required:**
  - Neon plan tier requirements for Point-in-Time Recovery (PITR) window length.
  - Whether scheduled logical exports (`pg_dump` to cold storage) are required in addition to Neon snapshots.
  - Data export format and retention/grace period before deleting a cancelled hostel's Neon project and R2 prefix objects.

---

## 9. Platform Subscription Model & Enforcement
- **Question:** How do subscription plans and enforcement affect hostel operations?
- **Sub-decisions Required:**
  - Billing plans (flat monthly, per-bed/per-student tier, storage quota add-ons beyond shared 10 GB R2).
  - Grace period behavior upon missed payment: read-only mode (students can view receipts, admins cannot mutate) vs. full suspension lock.

---

## 10. Frontend Deployment & Multi-Domain Branding Delivery
- **Question:** How should the React + Vite frontend be hosted and receive per-domain branding?
- **Options to Evaluate:**
  - *Cloudflare Workers Assets (Static Assets + API in one Worker):* Simplifies same-origin API calls and cookie handling on every custom domain, and allows injecting minimal public branding/SEO `<title>` metadata if needed.
  - *Cloudflare Pages + Worker API Proxy:* Separate static deployment routed via Worker/routes.
- **Impacts:** Same-origin cookie behavior, initial page-load branding flash prevention, and CI/CD pipeline simplicity.
