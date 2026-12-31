# VyapaarFlow — Testing & QA Audit Report (Phase 1)

**Audit Date:** 2026-12-31  
**Executed Command:** `pnpm --filter @vyapaarflow/backend test -- --coverage`  
**Result:** **1 test suite passed, 9/9 tests passed** (11.67 s)

---

## 1. Actual Baseline Coverage (Measured via Jest)

| File | % Stmts | % Branch | % Funcs | % Lines | Critical Uncovered Paths |
|---|---:|---:|---:|---:|---|
| **All Backend Files** | **66.36%** | **43.92%** | **72.09%** | **66.98%** | — |
| `src/app.ts` | 76.78% | 36.66% | 60.00% | 75.00% | CORS rejection, NoSQL key stripping, error handler (Zod/11000/500) |
| `src/config/db.ts` | 75.00% | 42.85% | 100% | 75.00% | External URI branch |
| `src/middleware/storeContext.ts` | 83.33% | 100% | 100% | 83.33% | Error forwarding |
| `src/models/index.ts` | 97.22% | 100% | 50.00% | 97.22% | Default renewal date fn |
| `src/routes/analyticsRoutes.ts` | 83.71% | 58.58% | 82.92% | 85.43% | **All `/expenses` CRUD (`GET/POST/DELETE`)**, custom `from`/`to` dates |
| `src/routes/productRoutes.ts` | **40.87%** | **30.00%** | 53.84% | **40.45%** | **`PUT /:id`, `DELETE /:id`, `POST /:id/adjust`, `GET /:id/movements`, Starter 25-product limit** |
| `src/routes/salesRoutes.ts` | 64.39% | 41.26% | 66.66% | 63.28% | `GET /sales`, `GET /:id/receipt`, insufficient stock rollback, double-return rejection, missing customer on Udhaar |
| `src/routes/storeRoutes.ts` | 56.00% | **25.00%** | 50.00% | 56.25% | **`PUT /store`, `GET /subscriptions`** |
| `src/routes/supplierRoutes.ts` | 57.65% | 38.46% | 66.66% | 56.88% | **`POST /`, `PUT /:id`, `GET /:id/transactions`, overpayment rejection** |
| `src/routes/udhaarRoutes.ts` | 54.41% | 43.75% | 53.33% | 55.63% | **`POST /customers`, `PUT /customers/:id`, `GET /udhaar/summary`, `POST /udhaar/credit`, overdraft rejection** |
| `src/services/barcodeLookup.ts` | **43.37%** | **36.14%** | 57.14% | 48.00% | Category/unit inference, Open Food Facts parser/fallback, unknown 890 prefix |
| `src/services/billing.ts` | 92.30% | 50.00% | 100% | 93.65% | Discount/roundOff thermal receipt lines, Hindi PO |
| `src/services/seed.ts` | 97.50% | 83.33% | 100% | 100% | Idempotent re-call branch |

---

## 2. Testing Gaps Identified

### TEST-01 — Zero Authentication, Authorization & Multi-Tenant Isolation Tests
- **Severity:** Critical
- **Affected Area:** Backend API & Frontend Auth Flows
- **Root Cause:** Auth is currently disabled pending Phase 2 hardening.
- **Recommended Solution:** Add comprehensive tests for register, login, logout, HttpOnly cookie session expiry/refresh, password reset, RBAC enforcement (`OWNER` vs `CASHIER`), and two-tenant IDOR isolation (`Tenant A` attempting to read/modify `Tenant B`'s products, sales, customers, suppliers, galla).

### TEST-02 — Zero Frontend Unit, Component, or Responsive E2E Tests
- **Severity:** High
- **Affected Area:** `frontend/` (`BillingPage`, `InventoryPage`, `UdhaarPage`, `SuppliersPage`, `GallaPage`, `VoiceBillModal`, `Layout` PC/Phone modes)
- **Root Cause:** No frontend test runner (Vitest / React Testing Library / Playwright) is installed or configured.
- **Recommended Solution:** Add frontend unit/component tests and Playwright E2E responsive checks verifying zero horizontal scroll and working user flows across `360px`, `390px`, `768px`, `1024px`, and `1440px`.

### TEST-03 — Zero Concurrency, Idempotency & Edge-Case Tests
- **Severity:** High
- **Affected Area:** `backend/tests/`
- **Root Cause:** Only happy-path single-request flows are covered in `core.test.ts`.
- **Recommended Solution:** Add dedicated tests for:
  - Duplicate `POST /api/sales` submission with identical `idempotencyKey` (must create only 1 bill).
  - Concurrent `POST /api/sales/:id/return` (must restore stock only once).
  - Concurrent `POST /api/udhaar/payment` & `POST /api/suppliers/:id/payment` (must prevent overdraft).
  - Insufficient stock rollback on multi-line bills (line 1 succeeds, line 2 lacks stock -> line 1 stock restored).
  - Invalid ObjectIds, empty payloads, NoSQL operator payloads (`{"$gt": ""}`), invalid date ranges, Starter 25-product cap (`403`), rate limit (`429`), and external barcode API timeout / circuit breaker fallback.

### TEST-04 — Untested CRUD Modules (`Expenses`, `Product Edit/Delete/Adjust`, `Customer/Supplier CRUD`, `Store Settings`)
- **Severity:** Medium
- **Affected Area:** `backend/src/routes/{analyticsRoutes,productRoutes,udhaarRoutes,supplierRoutes,storeRoutes}.ts`
- **Root Cause:** Initial rebuild test suite focused on end-to-end smoke paths.
- **Recommended Solution:** Expand modular Jest test files (`auth.test.ts`, `security.test.ts`, `billing_concurrency.test.ts`, `crud_and_limits.test.ts`, `voice_and_barcode.test.ts`) targeting **>= 85% line & >= 75% branch coverage**.

### TEST-05 — No Lint or Format Script Configured
- **Severity:** Low
- **Affected Area:** Root & workspace `package.json`
- **Root Cause:** No ESLint / Prettier / `typecheck` scripts exist in root `package.json`.
- **Recommended Solution:** Add a clean root `typecheck` + `test` + `build` verification script (and optional lint check if approved).
