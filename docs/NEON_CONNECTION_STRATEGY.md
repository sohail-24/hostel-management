# Neon Connection Strategy for Cloudflare Workers

**Document Status:** Stage 02B Architecture & Adapter Design  
**Implementation:** [worker/src/database/connection-manager.ts](file:///Users/sohal/Downloads/testing-project/hostel-management/worker/src/database/connection-manager.ts)  

---

## 1. Why Traditional Node.js `pg.Pool` Is Unsuitable

1. **V8 Isolate Lifecycle:** Cloudflare Workers run inside short-lived, stateless V8 isolates rather than persistent Node.js processes. Long-lived TCP connection pools cannot safely persist across isolate evictions and risk socket exhaustion across concurrent requests.
2. **Multi-Tenant Fan-Out (Option B):** With each hostel owning an independent Neon PostgreSQL project and connection URL, caching pools across tenants inside global Worker memory increases socket consumption and introduces cross-tenant connection-confusion risk.
3. **Cloudflare Workers Runtime Compatibility:** Workers natively support `fetch()` and WebSockets, whereas raw `net.Socket` TCP pooling requires Node compatibility shims and still faces isolate lifecycle boundaries.

---

## 2. Neon Serverless Driver Options Evaluated

| Strategy | Mechanism | Strengths in Workers | Limitations |
| :--- | :--- | :--- | :--- |
| **`@neondatabase/serverless` HTTP (`neon()` + `drizzle-orm/neon-http`)** | Stateless HTTPS fetch per query | Zero TCP handshake overhead, no socket leaks, fast cold starts, ideal for multi-tenant fan-out | Interactive multi-statement transactions (`BEGIN ... COMMIT` with application logic between statements) are not supported over single-shot HTTP |
| **`@neondatabase/serverless` WebSocket (`Pool` + `drizzle-orm/neon-serverless`)** | Ephemeral WebSocket-tunneled PostgreSQL wire session | Supports full interactive ACID transactions (`db.transaction(...)`) needed for bed allocation & payment capture | Slightly higher per-request handshake latency; pool **must** be request-scoped and closed (`await pool.end()`) before Worker response finishes |
| **Cloudflare Hyperdrive** | Edge connection pooler/cacher | Lowers PostgreSQL handshake latency for static DB targets | Hyperdrive bindings map to statically configured origin connection strings in `wrangler.toml`, making dynamic N-tenant runtime URL resolution impractical without per-hostel bindings |

---

## 3. Stage 02B Design & Clean Adapter Interface

Because the final production driver/pooling decision (`OPEN_DECISIONS.md` #2) awaits review, Stage 02B implements a **pluggable `NeonConnectionAdapter`** inside `DatabaseConnectionManager`:

- **Default Mode (`NEON_HTTP`):** Uses stateless `neon()` + `drizzle-orm/neon-http` via `createControlDatabaseClient` and `createHostelHttpClient`.
- **Transactional Mode (`NEON_WEBSOCKET`):** Supported via `createHostelWebSocketClient` using a **strictly request-scoped** `Pool`, automatically closed in `withHostelDatabase`'s `finally` block.
- **Security Guarantees Enforced by `DatabaseConnectionManager`:**
  1. Connection URLs are resolved solely via `SecretProvider` from trusted `database_configurations.secret_reference` pointers.
  2. Arbitrary URLs from incoming requests are never accepted.
  3. Tenant handles are never cached or shared across tenants (`tenantId` isolation).
  4. Non-`ACTIVE` tenants or `database_configurations` fail closed before any secret lookup or connection creation.
  5. Any downstream error message is scrubbed via `sanitizeSensitiveText` to strip `postgres://` / `postgresql://` credentials.

---

## 4. Open Decision Retained for Mentor Approval

- Confirm whether interactive transactions (admissions bed assignment, fee payment + receipt recording) should route exclusively through request-scoped `NEON_WEBSOCKET` (`Pool`) while read/simple endpoints use `NEON_HTTP`, or standardize on one driver mode per operation class.
