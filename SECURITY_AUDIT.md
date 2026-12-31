# VyapaarFlow — Security Audit Report (Phase 1)

**Audit Date:** 2026-12-31  
**Findings Summary:** 2 Critical, 2 High, 3 Medium, 1 Low

---

### SEC-01 — Complete Absence of Authentication, Authorization & Multi-Tenant Isolation
- **Severity:** Critical
- **Affected Files:** `backend/src/middleware/storeContext.ts`, `backend/src/app.ts`, all `backend/src/routes/*.ts`, `frontend/src/App.tsx`, `frontend/src/lib/api.ts`
- **Issue Description:** Every API endpoint (`/api/store`, `/api/sales`, `/api/products`, `/api/udhaar/*`, `/api/suppliers/*`, `/api/galla/*`, `/api/subscriptions/activate`, `/api/analytics/*`) is publicly callable without authentication. Any network client can read financial data, issue refunds, delete products/expenses, or activate paid SaaS plans for free.
- **Root Cause:** Authentication was intentionally bypassed during frontend-first development via `attachStoreContext`, which binds every request to the first `Store` in MongoDB.
- **Recommended Solution:**
  - Implement production authentication (`User` model with `bcryptjs` cost 12 or `argon2`, email uniqueness, account lockout/rate limiting).
  - Issue short-lived JWT access tokens + rotating refresh tokens stored in **`HttpOnly`, `Secure` (in prod), `SameSite=Lax`** cookies (never storing sensitive tokens in `localStorage` vulnerable to XSS).
  - Enforce `requireAuth` and `requireStoreAccess` on every protected route so `req.storeId` is derived strictly from the authenticated user's verified store membership (preventing IDOR across tenants).
  - Enforce Role-Based Access Control (`OWNER`, `MANAGER`, `CASHIER`) on sensitive actions (bill returns, product deletion, settings, subscriptions, Galla closing).
  - Add multi-account integration tests proving Tenant A cannot read/mutate Tenant B's records (`403`/`404`).

### SEC-02 — Hardcoded Database Password & JWT Secret in `docker-compose.yml` and Git History
- **Severity:** Critical
- **Affected Files:** `docker-compose.yml` (lines 10, 31, 32), `.env.example`, Git commit history (`e5fef48` and earlier `backend/src/config/constants.ts`)
- **Issue Description:**
  - `docker-compose.yml` embeds plaintext credentials directly: `MONGO_INITDB_ROOT_PASSWORD: vyapaar_secure_password_2026` and `JWT_SECRET: vyapaarflow_production_jwt_secret_key_2026`.
  - Earlier commits in Git history contained fallback secrets in `backend/src/config/constants.ts`.
- **Root Cause:** Hardcoded development/demo values were placed directly into Docker Compose instead of referencing environment variables.
- **Recommended Solution:**
  - Replace hardcoded values in `docker-compose.yml` with `${MONGO_ROOT_PASSWORD:?required}`, `${MONGODB_URI:?required}`, `${JWT_SECRET:?required}`, and `${REFRESH_TOKEN_SECRET:?required}` loaded from an untracked `.env` file.
  - Fail fast at server startup in `NODE_ENV=production` if `JWT_SECRET` or `MONGODB_URI` is missing or weak (`< 32` chars).
  - Clean `.env.example` to contain placeholder tokens only (`CHANGE_ME_...`).
  - Rotate any credentials previously used anywhere outside local testing before deploying.

### SEC-03 — No Rate Limiting on Any API Endpoint
- **Severity:** High
- **Affected Files:** `backend/src/app.ts`, `backend/src/routes/productRoutes.ts`
- **Issue Description:** Although `express-rate-limit` is installed in `backend/package.json`, no rate limiter is applied in `app.ts`. Attackers can flood expensive endpoints (`/api/analytics/overview`, `/api/analytics/export-csv`, `/api/products/lookup-external/:code`) or brute-force future auth routes.
- **Root Cause:** Rate limiter middleware was omitted during the rebuild.
- **Recommended Solution:** Mount tiered `express-rate-limit` policies:
  - Auth endpoints (`/api/auth/login`, `/register`, `/forgot-password`): strict (e.g., 10–15 req / 15 min per IP).
  - External lookup (`/api/products/lookup-external/*`) & CSV export: moderate (e.g., 30 req / min).
  - General `/api`: 300 req / min with clear JSON `429` error messages and `Retry-After` headers.

### SEC-04 — Unsanitized Internal Error Leakage & Missing Structured Redacted Logging
- **Severity:** High
- **Affected Files:** `backend/src/app.ts` (lines 89–109)
- **Issue Description:** The global error handler sends `err?.message` directly in `500` responses (risking leaking Mongoose/MongoDB internals in production) and has no structured logger, request ID, or sensitive-field redaction.
- **Root Cause:** Minimal catch-all error handler without `NODE_ENV === 'production'` masking or structured logging.
- **Recommended Solution:** Mask `500` error messages in production (`"Something went wrong. Reference ID: <reqId>"`), introduce a lightweight structured JSON logger with redaction for `password`, `token`, `authorization`, `cookie`, and wire an optional Sentry DSN hook for backend & frontend error reporting.

### SEC-05 — Missing Nginx Security Headers, CSP & Non-Root Container Hardening
- **Severity:** Medium
- **Affected Files:** `frontend/nginx.conf`, `backend/Dockerfile`, `backend/src/app.ts`
- **Issue Description:** `frontend/nginx.conf` sets zero security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`). `backend/Dockerfile` runs the Node runtime as `root`. `helmet` in `app.ts` disables CSP completely (`contentSecurityPolicy: false`).
- **Root Cause:** Minimal scaffolded Nginx/Docker configs.
- **Recommended Solution:** Add hardened security headers in `nginx.conf` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` allowing camera/mic on self only), run backend container as `USER node`, and enable an explicit Helmet CSP policy for API responses.

### SEC-06 — No Bot Protection for Public Registration / Contact Endpoints
- **Severity:** Medium
- **Affected Files:** Future `backend/src/routes/authRoutes.ts` & frontend register screen
- **Issue Description:** When authentication/registration is enabled in Phase 2, public signup forms will be exposed to automated account-creation bots.
- **Root Cause:** Auth/registration is currently disabled.
- **Recommended Solution:** Integrate optional **Cloudflare Turnstile** verification (`TURNSTILE_SECRET_KEY` / `VITE_TURNSTILE_SITE_KEY`): verify token server-side on `POST /api/auth/register` and password-reset requests when configured (gracefully bypassed in local dev/test when unset; zero friction for authenticated users).

### SEC-07 — No Automated Database Backup or Tested Restore Procedure
- **Severity:** Medium
- **Affected Files:** `docker-compose.yml`, `backend/src/config/db.ts`
- **Issue Description:** Financial ledgers (Udhaar, Sales, Galla, Supplier Payables) have no backup script, retention policy, or documented restoration procedure. Local dev defaults to ephemeral in-memory MongoDB.
- **Root Cause:** Backup automation has not been configured yet.
- **Recommended Solution:** Add safe `mongodump` / `mongorestore` scripts (or MongoDB Atlas automated snapshot guidance) and verify a restore drill against an isolated test database in `DEPLOYMENT_GUIDE.md`.

### SEC-08 — Overly Generous Request Body Limit & Unbounded External Barcode Param Length
- **Severity:** Low
- **Affected Files:** `backend/src/app.ts` (line 28), `backend/src/routes/productRoutes.ts` (line 75)
- **Issue Description:** `express.json({ limit: '5mb' })` allows unnecessarily large JSON payloads on text-only APIs; `lookup-external/:code` does not cap decoded string length before JSON parsing/external fetch.
- **Root Cause:** Default limit copied without endpoint sizing.
- **Recommended Solution:** Lower `express.json` limit to `512kb` and cap `lookup-external/:code` input length to `512` characters.

### Positive Security Controls Already Present
- Zod boundary validation on every `POST`/`PUT` route via `@vyapaarflow/shared`.
- MongoDB operator key stripping (`$` and `.`) in `app.ts` + regex special character escaping before `$regex` queries.
- CSV formula injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) in `analyticsRoutes.ts`.
- Strict CORS origin allowlist (no wildcard `*` with credentials).
- Parameterized Mongoose queries and `isValidObjectId` checks on `:id` params.
