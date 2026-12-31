# VyapaarFlow — Complete Project Audit (Phase 1)

**Audit Date:** 2026-12-31  
**Workspace:** `c:\Users\madew\Desktop\Production Project\VyapaarFlow`  
**Git Branch / HEAD:** `main` (`4db5b7b`)  
**Scope:** Read-only full-stack inspection of `shared/`, `backend/`, `frontend/`, Docker, Nginx, Git history, dependencies, and test coverage. No application code modified in Phase 1.

---

## 1. Architecture & Component Inventory

| Layer | Technology | Entry / Key Files | Status |
|---|---|---|---|
| **Monorepo** | pnpm workspaces (`shared`, `backend`, `frontend`) | `package.json`, `pnpm-workspace.yaml`, `start.js` | Operational (`node start.js`) |
| **Shared** | TypeScript + Zod (`@vyapaarflow/shared`) | `shared/src/{constants,types,schemas,voiceParser,index}.ts` | Clean build; shared GST math & multilingual voice parser |
| **Backend** | Node.js, Express 4, Mongoose 8, TypeScript | `backend/src/{server,app}.ts`, `config/db.ts`, `models/index.ts`, `routes/*.ts`, `services/*.ts` | Operational; 9 Mongoose models, 31 REST endpoints; **auth intentionally disabled** |
| **Database** | MongoDB (auto-fallback to `mongodb-memory-server`) | `backend/src/config/db.ts`, `backend/src/services/seed.ts` | Works zero-config in dev; no backup/migration automation |
| **Frontend** | React 18, Vite 5, Tailwind CSS 3, TanStack Query 5, Recharts, ZXing, jsPDF | `frontend/src/App.tsx`, `Layout.tsx`, 8 pages, 4 modals, 3 contexts, EN/HI/MR i18n | Operational; Warm Indian Khata design + PC/Phone dual shell |
| **Deployment** | Multi-stage Dockerfiles + Nginx + Docker Compose | `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf` | Needs security, compression, caching, and non-root hardening |

### Backend API Surface (31 Endpoints)
- **Health:** `GET /api/health`
- **Store & SaaS Subscriptions (`storeRoutes.ts`):** `GET/PUT /api/store`, `GET /api/subscriptions`, `POST /api/subscriptions/activate`
- **Inventory & Barcode/QR (`productRoutes.ts`):** `GET/POST /api/products`, `GET /api/products/barcode/:code`, `GET /api/products/lookup-external/:code`, `PUT/DELETE /api/products/:id`, `POST /api/products/:id/adjust`, `GET /api/products/:id/movements`
- **Billing & Sales (`salesRoutes.ts`):** `GET/POST /api/sales`, `GET /api/sales/customer/:customerId/last`, `GET /api/sales/:id/receipt`, `POST /api/sales/:id/return`
- **Customers & Udhaar (`udhaarRoutes.ts`):** `GET/POST /api/customers`, `PUT /api/customers/:id`, `GET /api/customers/:id/ledger`, `GET /api/udhaar/summary`, `GET /api/udhaar/queue`, `POST /api/udhaar/credit`, `POST /api/udhaar/payment`, `GET /api/udhaar/reminder/:customerId`
- **Suppliers (`supplierRoutes.ts`):** `GET/POST /api/suppliers`, `PUT /api/suppliers/:id`, `GET /api/suppliers/:id/transactions`, `POST /api/suppliers/:id/purchase`, `POST /api/suppliers/:id/payment`
- **Analytics, Reorder, Expenses & Galla (`analyticsRoutes.ts`):** `GET /api/analytics/overview`, `GET /api/analytics/export-csv`, `GET /api/analytics/reorder`, `GET/POST /api/expenses`, `DELETE /api/expenses/:id`, `GET /api/galla/today`, `POST /api/galla/close`

### Frontend Screens (8 Pages)
1. `DashboardPage.tsx` — PC wide ledger overview + Phone "Today's Galla" home
2. `BillingPage.tsx` — PC Counter POS + Phone Pocket POS (Voice Bill, Barcode/QR auto-fill, Hold/Park, Repeat Last Bill, Split Cash+Udhaar, Digital Receipt/A4 PDF/UPI QR, Bill History & Returns)
3. `InventoryPage.tsx` — Catalog + Low/Out filters + Smart Reorder Copilot (WhatsApp POs + Dead Stock) + Barcode/QR scan-to-add
4. `UdhaarPage.tsx` — Customer Khata + Morning Collection Queue + Overdue Risk Badges + EN/HI/MR WhatsApp reminders
5. `SuppliersPage.tsx` — Wholesaler directory, multi-item purchase stock-in, supplier payable settlement & ledger
6. `GallaPage.tsx` — Nightly cash drawer note counter & reconciliation register
7. `AnalyticsPage.tsx` — 7D/30D/90D P&L reconciliation, GST slab breakdown, Expense tracking, CSV export
8. `PlansSettingsPage.tsx` — SaaS Starter/Pro/Business tiers, product usage meter, shop profile & UPI config

---

## 2. Structural, Dependency & Build Issues

### ARCH-01 — Authentication & Multi-Tenant Isolation Currently Removed
- **Severity:** Critical
- **Affected Files:** `backend/src/middleware/storeContext.ts`, `backend/src/app.ts`, `frontend/src/App.tsx`, `frontend/src/context/StoreContext.tsx`
- **Root Cause:** Authentication was intentionally removed during frontend-first development; every request attaches the single default store with zero identity check.
- **Recommended Solution:** Reintroduce full authentication (bcrypt/Argon2 password hashing, HttpOnly/Secure/SameSite cookie sessions with access+refresh rotation, RBAC roles, password reset flow, and strict per-store `storeId` authorization checks on every endpoint).

### ARCH-02 — Dual Lockfiles (`package-lock.json` & `pnpm-lock.yaml`) and Mixed Package Manager Scripts
- **Severity:** Medium
- **Affected Files:** `package.json`, `package-lock.json`, `pnpm-lock.yaml`, `node_modules/.package-lock.json` (tracked in Git)
- **Root Cause:** Root `package.json` uses `npm run --workspace=...` scripts while workspace dependencies use pnpm's `workspace:*` protocol (which fails under `npm`). `node_modules/.package-lock.json` is also still tracked in Git.
- **Recommended Solution:** Standardize root scripts on `pnpm --filter ...`, remove stale `package-lock.json`, untrack `node_modules/.package-lock.json` via `git rm --cached`, and add `coverage/` to `.gitignore`.

### ARCH-03 — Unused Dead Dependencies Across All Workspaces
- **Severity:** Low
- **Affected Files:** `package.json` (`concurrently`), `backend/package.json` (`jspdf`, `qrcode`, `socket.io`), `frontend/package.json` (`canvas-confetti`, `@types/canvas-confetti`, `idb`, `react-hook-form`, `zustand`, `clsx`, `tailwind-merge`)
- **Root Cause:** Dependencies left over from the pre-redesign architecture remain installed, increasing supply-chain attack surface and install time. (Note: `bcryptjs`, `jsonwebtoken`, `express-rate-limit` in `backend/package.json` will be actively used in Phase 2 Security Hardening.)
- **Recommended Solution:** Remove unused packages after Phase 2 confirms which libraries are retained.

### ARCH-04 — Broken Backend `seed` Script Path
- **Severity:** Low
- **Affected Files:** `backend/package.json` (`"seed": "ts-node-dev src/scripts/seed.ts"`)
- **Root Cause:** Redesign moved seeding logic to `backend/src/services/seed.ts` without updating the npm script.
- **Recommended Solution:** Update script or provide a clean CLI runner invoking `seedFreshStore()` with safe non-destructive behavior.

### ARCH-05 — Unregistered & Stale Service Worker
- **Severity:** Medium
- **Affected Files:** `frontend/public/sw.js`, `frontend/src/main.tsx`
- **Root Cause:** `sw.js` exists in `public/` with a cache-first strategy for `/index.html`, is never registered, and would serve stale app shells after deployments if registered as-is.
- **Recommended Solution:** Either replace with a network-first HTML / cache-first hashed-assets strategy and register cleanly, or remove dead `sw.js` if offline PWA is deferred.

### ARCH-06 — Non-Deterministic Docker Builds & Root Container User
- **Severity:** Medium
- **Affected Files:** `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`
- **Root Cause:** Dockerfiles do not copy `pnpm-lock.yaml` or pass `--frozen-lockfile`; `backend/Dockerfile` runs Node as `root` with no `HEALTHCHECK`.
- **Recommended Solution:** Copy `pnpm-lock.yaml`, install with `--frozen-lockfile`, switch runner stage to `USER node`, add Docker `HEALTHCHECK` against `/api/health`, and harden `nginx.conf` with gzip, asset caching, and security headers.

---

## 3. Recommended Phased Implementation Plan (Awaiting Approval)

Before writing code, create a Git checkpoint branch (`git checkout -b backup/pre-hardening`).

1. **Phase 2 — Security Hardening:**
   - Re-enable authentication (`User` model, `bcrypt` hashing, HttpOnly/Secure/SameSite JWT cookies, login/register/logout/refresh/password-reset + store onboarding) & strict multi-tenant `storeId` ownership checks across all routes.
   - Remove hardcoded credentials from `docker-compose.yml`, clean `.env.example`, add `express-rate-limit` (strict on auth & external barcode lookup, standard on API), optional Cloudflare Turnstile verification hook on public registration, structured redacted logging, and MongoDB backup/restore scripts.
2. **Phase 3 — Performance Optimization:**
   - Dynamic-import `html2canvas`/`jsPDF` (~695 KB) and `@zxing/browser` (~443 KB) on demand.
   - Add server-side pagination (`page`, `limit`, `total`) on products, sales, customers, suppliers, expenses.
   - Eliminate N+1 loops (`bulkWrite` / `insertMany`) and double `Product.find` scans; add MongoDB compound indexes & lean projections.
   - Add 300 ms search debounce + `AbortController` cancellation hook across all search screens.
   - Enable Express + Nginx gzip/Brotli compression and immutable static asset caching.
   - Add TTL cache + circuit breaker + exponential backoff around Open Food Facts external barcode lookups.
3. **Phase 4 & 8 — UX, Reliability & Responsive Polish:**
   - Fix `768px` tablet header/sidebar overflow, `360px` mobile Galla/Udhaar/Receipt overflows, and `F4` hotkey `useEffect` bug.
   - Add React `ErrorBoundary`, error retry banners, layout-matched Skeleton Loaders, optimistic stock-stepper updates (with rollback, never on financial transactions), useful empty states with CTAs, in-app confirmation modal (replacing `window.confirm`), and custom date-range picker on Analytics.
   - Add idempotency key on `POST /api/sales` and atomic `findOneAndUpdate` guards on bill returns, Udhaar payments, and Supplier payments.
4. **Phase 7, 9 & 10 — Comprehensive Testing, Validation & Docs:**
   - Expand backend Jest suite to >85% branch/line coverage (auth, multi-tenant IDOR, concurrency/idempotency, validation, expenses, supplier/customer CRUD, Starter 25-product limit, external lookup circuit breaker).
   - Add frontend component/unit tests (Vitest + Testing Library) and responsive Playwright E2E checks across `360px`, `390px`, `768px`, `1024px`, `1440px`.
   - Produce `CHANGELOG.md` and `DEPLOYMENT_GUIDE.md`, update all 5 audit reports with before/after metrics, and commit cleanly per phase.
