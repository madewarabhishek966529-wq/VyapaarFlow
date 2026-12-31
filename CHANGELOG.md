# Changelog

All notable hardening, security, performance, UX, and testing changes to **VyapaarFlow** are documented here.

## [2.1.0] — 2026-12-31 (Production Hardening Release)

### Security
- Restored full multi-tenant authentication (`User` model, `bcryptjs` hashing, `POST /api/auth/register`, `/login`, `/refresh`, `/logout`, `GET /api/auth/me`, `/forgot-password`, `/reset-password`, and Owner-only `/staff` management).
- Switched session transport to `HttpOnly`, `SameSite=Lax`, `Secure` (production) JWT access (`15m`) + SHA-256 hashed rotating refresh (`7d`, `Path=/api/auth`) cookies; zero tokens stored in `localStorage`.
- Removed open `storeContext.ts`; `requireAuth` now binds `req.storeId` strictly from the verified database user record to eliminate cross-tenant IDOR.
- Enforced Role-Based Access Control (`OWNER`, `MANAGER`, `CASHIER`) on both backend routes and frontend controls.
- Added tiered `express-rate-limit` middleware (`authRateLimiter`, `expensiveRateLimiter`, `apiRateLimiter`) with clear JSON `429` messages.
- Added optional server-side Cloudflare Turnstile verification (`TURNSTILE_SECRET_KEY` / `VITE_TURNSTILE_SITE_KEY`) on public registration and password-reset endpoints.
- Removed hardcoded MongoDB password and JWT secret from `docker-compose.yml`; added fail-fast production env validation (`backend/src/config/env.ts`) and clean placeholder `.env.example`.
- Hardened `frontend/nginx.conf` security headers, enabled explicit Helmet CSP in `backend/src/app.ts`, lowered JSON body limit to `512kb`, capped external barcode lookup param length to `512` chars, and switched `backend/Dockerfile` to non-root `USER node` + `HEALTHCHECK`.

### Reliability & Error Monitoring
- Added structured JSON logger (`backend/src/services/logger.ts`) with recursive sensitive-key redaction (`[REDACTED]`), `X-Request-Id` tracing, production `500` error masking, and optional non-blocking Sentry forwarding (`SENTRY_DSN` / `VITE_SENTRY_DSN`).
- Added React top-level `ErrorBoundary` (`frontend/src/components/ErrorBoundary.tsx`) and `ErrorBanner` retry controls across data screens.
- Added checkout idempotency (`Sale.idempotencyKey` with MongoDB `partialFilterExpression` unique index) preventing duplicate bills on double-click or retries.
- Made bill returns, Udhaar payments, and Supplier payments atomic via conditional `findOneAndUpdate` to prevent double-restoration and payment overdraft races.
- Added bounded 500-entry TTL cache, controlled exponential-backoff retries, and a 3-failure / 60s circuit breaker around Open Food Facts lookups (`backend/src/services/barcodeLookup.ts`).
- Enhanced `/api/health` to report live MongoDB readiness (`200` / `503`) and added graceful `SIGTERM`/`SIGINT` shutdown in `backend/src/server.ts` and synchronous Windows process tree cleanup in `start.js`.
- Added MongoDB backup and restore PowerShell scripts (`scripts/backup-mongo.ps1`, `scripts/restore-mongo.ps1`).

### Performance
- Converted `html2canvas`, `jspdf`, and `@zxing/browser` to on-demand dynamic `import()` and lazy-loaded `VoiceBillModal` — reducing initial boot JS by ~72% (down to **289.1 KB raw / 88.45 KB gzipped**; >1.18 MB deferred on-demand).
- Eliminated N+1 DB loops on supplier purchases and sale returns via `$in`, `Product.bulkWrite`, and `StockMovement.insertMany`; collapsed double `Product.find` scan into a single `$facet` aggregation; added 14 compound MongoDB indexes and lean `.select()` projections.
- Added server-side pagination (`page`, `limit`, `pagination`) across Products, Sales, Customers, Suppliers, and Expenses with `PaginationBar.tsx`.
- Added 300 ms search debouncing (`useDebouncedValue`) and `AbortSignal` request cancellation across all search screens.
- Enabled Express native gzip compression (>1 KB responses) and Nginx gzip + 1-year `immutable` caching for hashed `/assets/`.

### UI/UX & Bug Fixes
- Created Warm Khata `AuthPage.tsx` (Sign in, Create shop, Forgot/Reset password, quick-fill local demo buttons) and Owner-only **Staff & Roles** tab in `PlansSettingsPage.tsx`.
- Fixed `768px` tablet header/sidebar overflow by collapsing the sidebar into a slide-over drawer below `1024px` (`lg`).
- Fixed `360px` mobile overflows on `GallaPage.tsx`, `UdhaarPage.tsx`, `ReceiptModal.tsx`, `AnalyticsPage.tsx`, and `PlansSettingsPage.tsx`.
- Added `splitPaidMethod` (`CASH` | `UPI` | `CARD`) to split bills so UPI split payments no longer inflate expected physical cash in Nightly Galla.
- Added custom `From` / `To` date-range pickers on `AnalyticsPage.tsx` with strict backend date validation.
- Added layout-matched Skeleton Loaders (`DashboardSkeleton`, `TableSkeleton`, `CardListSkeleton`), `EmptyState` CTAs, `ConfirmModal` (replacing `window.confirm`), and optimistic shelf stock-count steppers with rollback.
- Fixed `F4` hotkey listener re-binding and input-focus collision in `BillingPage.tsx`.

### Testing & Repo Hygiene
- Expanded Jest integration & security test suite from `9` to `23` tests across 3 suites (`core.test.ts`, `auth_security.test.ts`, `concurrency_edge.test.ts`), increasing backend statement coverage from `66.36%` to `82.74%` and function coverage from `72.09%` to `92.48%`.
- Standardized monorepo scripts on `pnpm`, added `backend/src/scripts/seedCli.ts`, removed stale `package-lock.json`, `frontend/public/sw.js`, and 11 unused dependencies.
