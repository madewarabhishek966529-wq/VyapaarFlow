# VyapaarFlow — Security Audit Report (Final Post-Hardening)

**Audit Date:** 2026-12-31  
**Findings Summary:** 2 Critical, 2 High, 3 Medium, 1 Low — **All 8 Mitigated & Verified**

---

## Security Hardening Matrix

| ID | Severity | Vulnerability | Status | Implementation & Verification |
|---|---|---|---|---|
| **SEC-01** | Critical | Missing authentication, RBAC & multi-tenant isolation | **RESOLVED** | `User` model (`bcryptjs`), `HttpOnly` + `SameSite=Lax` + `Secure` (prod) `vf_access` (15m) & `vf_refresh` (7d, SHA-256 hashed in DB, scoped to `Path=/api/auth`) cookies; `requireAuth` derives `req.storeId` strictly from DB `User.storeId`; `requireRoles(['OWNER','MANAGER','CASHIER'])`; `AuthPage.tsx` + Staff tab. Verified in `auth_security.test.ts` (unauthenticated -> `401`, cross-tenant IDOR -> `404`, Cashier/Manager RBAC -> `403`). |
| **SEC-02** | Critical | Hardcoded DB password & JWT secret in `docker-compose.yml` & old Git history | **MITIGATED** | Replaced all hardcoded credentials in `docker-compose.yml` with required env vars (`${VAR:?required}`); cleaned `.env.example` to placeholders; `backend/src/config/env.ts` fails fast in `NODE_ENV=production` if `JWT_SECRET`/`REFRESH_TOKEN_SECRET` are missing or `< 32` chars. **Action for operator:** rotate any previously used credentials before deploying. |
| **SEC-03** | High | No rate limiting on API endpoints | **RESOLVED** | Added `backend/src/middleware/rateLimit.ts`: `authRateLimiter` (15 req / 15 min on login/register/refresh/reset), `expensiveRateLimiter` (30 req / min on barcode external lookup & CSV export), `apiRateLimiter` (300 req / min on `/api`). Returns clear `429` JSON message. Verified in `auth_security.test.ts`. |
| **SEC-04** | High | Internal error leakage & missing redacted structured logs | **RESOLVED** | Added `backend/src/services/logger.ts` (JSON structured logs, recursive `[REDACTED]` filtering for `password`/`secret`/`token`/`cookie`/`authorization`/`key`, `X-Request-Id` header, optional non-blocking `SENTRY_DSN` forwarding). `app.ts` masks `500` details in production with a reference ID. Verified in `auth_security.test.ts`. |
| **SEC-05** | Medium | Missing Nginx security headers, Helmet CSP & root container user | **RESOLVED** | `frontend/nginx.conf` adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (`camera=(self), microphone=(self)`). `backend/Dockerfile` runs as `USER node`. `app.ts` enables explicit Helmet CSP (`defaultSrc: ["'none'"]`, `frameAncestors: ["'none'"]`). |
| **SEC-06** | Medium | No bot protection on public signup / reset forms | **RESOLVED** | Added `backend/src/services/turnstile.ts` verifying Cloudflare Turnstile tokens server-side on `POST /api/auth/register` and `POST /api/auth/forgot-password` when `TURNSTILE_SECRET_KEY` is configured, paired with conditional widget rendering in `AuthPage.tsx` (`VITE_TURNSTILE_SITE_KEY`). Zero friction for authenticated users. |
| **SEC-07** | Medium | No database backup / restore automation | **RESOLVED** | Added `scripts/backup-mongo.ps1` (`mongodump --archive --gzip` + retention pruning) and `scripts/restore-mongo.ps1` (with `--drop` guard preventing accidental production overwrite without `-ConfirmOverwrite`), plus MongoDB Atlas snapshot & safe restore-drill steps in `DEPLOYMENT_GUIDE.md`. |
| **SEC-08** | Low | Generous `5mb` JSON limit & unbounded barcode param | **RESOLVED** | Reduced `express.json` limit to `512kb` in `backend/src/app.ts`; capped `lookup-external/:code` payload length at `512` chars (`400` on oversize, verified in `auth_security.test.ts`). |

---

## Retained & Verified Defense-in-Depth Controls
- **NoSQL Injection Prevention:** `stripMongoOperators` recursively strips keys starting with `$` or containing `.` from `req.body`, `req.query`, and `req.params` (verified in `auth_security.test.ts` with `{ email: { $gt: "" } }` -> `400`).
- **Input & Boundary Validation:** Zod schemas from `@vyapaarflow/shared` validate every request payload; `isValidObjectId` guards all `:id` parameters (`400` on malformed IDs); strict ISO date validation on analytics.
- **CSV Formula Injection Protection:** Leading `=`, `+`, `-`, `@`, `\t`, `\r` characters are prefixed with `'` before CSV quoting (verified in `core.test.ts` with `=CMD()` -> `"'=CMD()"`).
- **CORS & Cookies:** Explicit origin allowlist (`FRONTEND_URL`) with `credentials: true`; never stores JWTs in `localStorage`.
- **Account Enumeration Protection:** `POST /api/auth/forgot-password` returns an identical generic `200` message regardless of whether an email exists; `devResetToken` is strictly omitted when `NODE_ENV=production`.
