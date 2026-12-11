# Primary Architecture — Multi-Tenant Hostel Management SaaS

**Document Status:** Approved Baseline (Stage 01)  
**Architectural Style:** Modular Monolith (Multi-Tenant SaaS)  
**Target Environment:** Cloudflare Workers + Neon PostgreSQL + Cloudflare R2  

---

## 1. Platform Overview

This platform is a production-oriented, multi-tenant **Hostel Management SaaS** engineered for strict tenant data isolation, centralized platform governance, and custom-domain white-labeling per hostel.

Rather than mixing tenant records inside a shared operational database or exposing tenant subdomains, the platform enforces:
1. **Physical database isolation** per hostel using independent Neon PostgreSQL projects (**Option B**).
2. **A single centralized Cloudflare Workers application** serving as both the API/SSR/routing backend and custom-domain resolver.
3. **A single centralized Cloudflare R2 bucket** using tenant-scoped key prefixes guarded by backend authorization.
4. **Exclusive platform governance** by the **Super Master** role over onboarding, database references, custom domains, and integration credentials.

---

## 2. User Roles & Tenancy Boundaries

The platform defines **three strictly separated user roles**:

| Role | Scope | Primary Responsibilities |
| :--- | :--- | :--- |
| **Super Master** | Platform-wide (Control Plane) | Exclusive platform owner. Provisions and activates hostels, registers custom domains, stores/manages database secret references and integration credentials, creates initial Hostel Admin accounts, manages platform subscriptions, and audits platform-level events. |
| **Hostel Admin** | Single Hostel (Tenant Plane) | Manages operations within their assigned hostel only: hostel settings/profile (within permitted bounds), rooms, beds, student onboarding/admissions, attendance, fee structures, student fee payments, complaints, and notices. |
| **Hostel Student** | Single Hostel, Self-Scoped (Tenant Plane) | Accesses individual student services within their assigned hostel: personal profile, room/bed allocation details, attendance records, fee invoices and payment receipts, complaints submission/tracking, and hostel notices. |

> [!IMPORTANT]
> **Role Isolation Rule:** A Hostel Admin or Hostel Student exists strictly inside a single hostel's operational database and session boundary. Neither role may ever access the Platform Control Database or another hostel's database.

---

## 3. Database Architecture (Option B — Strict Physical Isolation)

### 3.1 Critical Database Decision
The platform mandates **Option B (Project-per-Tenant Isolation)**:
- **Hostel A** receives its own completely separate **Neon PostgreSQL project** and independent connection URL.
- **Hostel B** receives its own completely separate **Neon PostgreSQL project** and independent connection URL.
- **Hostel C** receives its own completely separate **Neon PostgreSQL project** and independent connection URL.
- **Every additional hostel** receives its own dedicated Neon project and independent connection URL.
- **Super Master** operates against a separate dedicated Neon project: the **Platform Control Database**.

> [!CAUTION]
> **Hard Prohibition:** Never implement a single shared operational database (even with `tenant_id` row-level filtering or shared schema partitioning) for storing operational data across multiple hostels.

### 3.2 Platform Control Database (Super Master Neon Project)
The Platform Control Database serves exclusively as the **control plane registry**.

**Permitted Data:**
- Hostel registry and unique Hostel IDs
- Custom domain mappings (hostname → Hostel ID)
- Database secret references (references/pointers to tenant Neon connection URLs, not plaintext operational dumps)
- Integration configuration references (per-hostel and global configuration metadata/references)
- Platform subscription information (plans, billing status, subscription payments)
- Hostel activation status (active, suspended, onboarding, etc.)
- Platform-level audit logs

**Explicitly Prohibited Data:**
- Individual student records
- Admissions, attendance, rooms, beds, student fee records, complaints, notices, or any hostel operational records

### 3.3 Individual Hostel Databases (Per-Tenant Neon Projects)
Each hostel's independent Neon PostgreSQL project stores **only that hostel's operational data**:
- Hostel information (local operational profile/metadata)
- Hostel administrators
- Students
- Rooms and beds
- Admissions
- Attendance
- Fees and student fee payments
- Complaints
- Notices
- Other hostel operational records

---

## 4. Centralized Storage Architecture (Cloudflare R2)

- **Bucket Topology:** One centralized Cloudflare R2 bucket shared across all hostels.
- **Initial Planned Capacity:** 10 GB shared.
- **Stored Asset Classes:**
  - Student photos
  - Hostel logos
  - Admission documents
  - Payment receipts
  - Other uploaded operational/administrative documents
- **Key Prefixing Strategy:** Every object is partitioned by a tenant-specific key prefix, for example:
  - `hostel-a/students/...`
  - `hostel-a/documents/...`
  - `hostel-b/students/...`
  - `hostel-b/documents/...`
- **Security Mandate:** Prefixing is an organizational namespace only—**never assume prefixes alone provide security**. All uploads, reads, downloads, and deletions must be mediated by authenticated, tenant-authorized backend endpoints (or short-lived backend-authorized signed URLs/worker streams) that bind the caller's verified tenant context to the target prefix.

---

## 5. Custom Domain & Routing Architecture

- **Custom Domains Only:** Every hostel operates on its own independent custom domain:
  - Example: `www.hostela.com`
  - Example: `www.hostelb.in`
  - Example: `www.hostelc.com`
- **No Hostel Subdomains:** Platform-owned tenant subdomains (e.g., `hostela.platform.com`) are not part of the approved architecture.
- **Centralized Edge Resolution:** One centralized **Cloudflare Workers** application receives incoming requests across all custom domains, inspects the request hostname, resolves the corresponding hostel record from the Platform Control plane, verifies activation status, and binds the request lifecycle to that hostel's configuration and Neon database connection.
- **Super Master Access:** The Super Master control panel operates on a dedicated platform domain/origin separate from tenant custom domains (exact Super Master domain configuration is tracked in `docs/OPEN_DECISIONS.md`).

---

## 6. Integrations & Financial Separation

### 6.1 Hostel-Specific Configurations (Controlled by Super Master)
Configured and governed per hostel by the Super Master:
- **Neon PostgreSQL connection URL** (isolated project reference)
- **Razorpay credentials** (for that hostel's student fee collection)
- **Resend configuration** (transactional email delivery/sender identity for that hostel)
- **Custom domain** mapping
- **Hostel name and branding**
- **Hostel Admin account creation**

### 6.2 Global Integrations (Controlled Exclusively by Super Master)
Managed centrally at the platform level:
- **Google OAuth**
- **WhatsApp Business API**
- **Cloudflare R2**

### 6.3 Logical Financial Separation
- **Platform Subscription Payments** (hostel owners/operators paying the SaaS platform) and **Individual Hostel Student Fee Payments** (students paying their respective hostel) **must remain logically separate**:
  - Distinct Razorpay credential contexts, webhook endpoints/routing, ledger records, and database storage boundaries (Platform Control Database vs. Individual Hostel Database).

---

## 7. Approved Technology Stack

| Layer | Approved Technology | Notes |
| :--- | :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, React Router, Shadcn UI, Lucide Icons | One unified, mobile-first responsive web application supporting Student, Hostel Admin, and Super Master portals. |
| **Backend** | Cloudflare Workers, TypeScript | Modular monolith architecture. No microservices without explicit architectural approval. |
| **Database & ORM** | Neon PostgreSQL, Drizzle ORM | Separate Neon project per hostel + Platform Control DB; Drizzle schemas separated cleanly by database type. |
| **Object Storage** | Cloudflare R2 | Centralized 10 GB initial bucket with tenant-prefixed keys and backend authorization. |
| **Development & AI** | Google Antigravity; Google AI Studio (for future Gemini integration) | AI features are planned for future stages and must respect tenant isolation boundaries. |

---

## 8. Confirmed UX & Responsive Design Strategy (Mobile-First)

The frontend is **one responsive web application**—never three separate codebases or apps—built with a **mobile-first design strategy** because hostel students primarily access the platform on smartphones.

| Portal / Role | Responsive Priority | Layout Strategy |
| :--- | :--- | :--- |
| **Student Portal** | **Phone-first** | Designed primarily for one-handed smartphone workflows (comfortable touch targets, bottom/thumb-friendly navigation, scannable layouts) and enhanced for larger screens. |
| **Hostel Admin** | **Mobile-first** | Built for smartphone triage and field management first, progressively enhanced into multi-column operational layouts on tablets and desktops. |
| **Super Master** | **Desktop-optimized, fully responsive** | Engineered for dense governance workflows on desktop viewports while remaining clean, overflow-free, and fully usable on tablets and phones. |
