# Cloudflare Workers Setup & Dual-Server Local Development

**Document Status:** Stage 02C Local Dev Verified (Production Deployment Disabled)  
**Configuration:** [worker/wrangler.toml](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/wrangler.toml)  

---

## 1. Environment Separation

- **Default / Local Development (`[vars]`):**
  - `APP_ENV = "local"`
  - `PLATFORM_CONTROL_HOSTS = "localhost,control.hostelmanagement.local"`
  - `SECRET_PROVIDER_MODE = "local-dev"`
  - `NEON_DRIVER_MODE = "http"`
  - Local Miniflare-backed R2 binding: `HOSTEL_STORAGE` (`bucket_name = "hostel-management-storage"`).
- **Production (`[env.production.vars]`):**
  - `APP_ENV = "production"`
  - `SECRET_PROVIDER_MODE = "unconfigured"` (fail-closed until production secret backend is approved)
  - No production R2 or secret bindings enabled yet, and no deployment performed.

---

## 2. Running Frontend (Vite) and Backend (Wrangler) Together

The React frontend and Cloudflare Worker backend run as two independent local dev processes:

1. **Frontend (Vite):**
   ```bash
   npm run dev
   ```
   Serves the unified React + Tailwind mobile-first UI (default `http://localhost:5173`).

2. **Backend (Cloudflare Workers via Wrangler):**
   ```bash
   npm --prefix worker run dev
   ```
   Starts Wrangler locally on `http://localhost:8787`, loading local secrets from `worker/.dev.vars` (gitignored) and simulating the `HOSTEL_STORAGE` R2 binding locally.

3. **Verified Local Endpoints (`Stage 02C`):**
   - `GET http://localhost:8787/health` -> `200 OK` (reports `r2BindingConfigured: true`, `secretProviderMode: "local-dev"`, never exposes secrets)
   - `GET http://localhost:8787/api/platform/status` -> `200 OK` when `Host` matches `PLATFORM_CONTROL_HOSTS`
   - `GET http://localhost:8787/api/tenant/context` -> fails closed (`503 SECRET_PROVIDER_UNCONFIGURED` while `CONTROL_DATABASE_URL` is unset, or `404`/`403` once connected for unknown/suspended domains)
