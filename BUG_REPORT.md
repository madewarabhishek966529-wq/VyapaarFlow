# VyapaarFlow — Bug & Defect Report (Final Post-Hardening)

**Audit Date:** 2026-12-31  
**Total Issues Tracked:** 13 (4 High, 7 Medium, 2 Low) — **13 Resolved, 0 Open**

---

## Resolution Summary Table

| ID | Severity | Area | Status | Verification |
|---|---|---|---|---|
| **BUG-01** | High | Duplicate bills on double-click / retry | **RESOLVED** | `concurrency_edge.test.ts` (3 parallel identical `POST /api/sales` -> 1 invoice, stock deducted once) |
| **BUG-02** | High | Double bill return race condition | **RESOLVED** | `concurrency_edge.test.ts` (2 parallel `POST /api/sales/:id/return` -> `[200, 400]`, stock/Udhaar reversed once) |
| **BUG-03** | High | Non-atomic Udhaar & Supplier payment overdrafts | **RESOLVED** | `concurrency_edge.test.ts` (parallel repayments/supplier payments -> `[201, 400]`, zero negative balances) |
| **BUG-04** | High | `768px` tablet sidebar/header cramping | **RESOLVED** | `Layout.tsx` hides fixed sidebar below `lg` (`1024px`) with slide-over tablet drawer & compact header controls |
| **BUG-05** | Medium | `360px` mobile overflows (Galla, Udhaar, A4 modal) | **RESOLVED** | Compact flexible note rows in `GallaPage.tsx`, 2-row responsive KPI grid in `UdhaarPage.tsx`, `overflow-x-auto` in `ReceiptModal.tsx` |
| **BUG-06** | Medium | Missing React ErrorBoundary & unhandled errors | **RESOLVED** | Added `ErrorBoundary.tsx`, `ErrorBanner` with retry on all pages, `try/catch` in `PlansSettingsPage.tsx`, `onError` on all mutations |
| **BUG-07** | Medium | Invalid `from`/`to` dates break analytics + missing date UI | **RESOLVED** | Strict `YYYY-MM-DD` & `from <= to` validation (`400`) in `analyticsRoutes.ts` (`auth_security.test.ts`), custom `From`/`To` pickers in `AnalyticsPage.tsx` |
| **BUG-08** | Medium | `F4` hotkey re-binding every render & firing in inputs | **RESOLVED** | Memoized `parkCurrentBill` with proper dependency array + ignored inside `INPUT`/`TEXTAREA`/`SELECT`/contentEditable |
| **BUG-09** | Medium | Split UPI payments miscounted as Cash in Galla | **RESOLVED** | Added `splitPaidMethod: 'CASH' \| 'UPI' \| 'CARD'` on `Sale` & Billing UI; Galla counts only `CASH` split payments (`core.test.ts`) |
| **BUG-10** | Low | Native `window.confirm()` & missing empty states | **RESOLVED** | Replaced all `window.confirm()` with `ConfirmModal.tsx`; added `EmptyState.tsx` with CTAs across pages |
| **BUG-11** | Low | Broken `backend/package.json` `seed` script | **RESOLVED** | Created `backend/src/scripts/seedCli.ts` wired to `"seed"` |
| **BUG-12** | Medium | *(Found in Phase 7)* Compound `sparse: true` index on `Sale.idempotencyKey` collided on `null` | **RESOLVED** | Replaced with `partialFilterExpression: { idempotencyKey: { $type: 'string' } }` in `backend/src/models/index.ts`; all 23 Jest tests pass |
| **BUG-13** | Medium | *(Found in Phase 9)* `start.js` async `taskkill` left orphaned Windows process on port 5000 | **RESOLVED** | Switched Windows shutdown in `start.js` to synchronous `execSync('taskkill /pid ... /T /F')` and verified clean startup on `:3000` & `:5000` |

---

## Detailed Root-Cause & Fix Notes

### BUG-01 — Duplicate Bills & Double Stock Deduction
- **Files:** `backend/src/models/index.ts`, `backend/src/routes/salesRoutes.ts`, `frontend/src/pages/BillingPage.tsx`, `shared/src/schemas.ts`
- **Fix:** Added `idempotencyKey` generated via `crypto.randomUUID()` per cart session (regenerated on cart edit or successful checkout), unique partial index `{ storeId: 1, idempotencyKey: 1 }`, pre-check deduplication, and `E11000` concurrent-race recovery returning the already-created invoice.

### BUG-02 — Concurrent Double Bill Return
- **Files:** `backend/src/routes/salesRoutes.ts`
- **Fix:** Replaced read-then-save with atomic `Sale.findOneAndUpdate({ _id, storeId, status: 'COMPLETED' }, { $set: { status: 'RETURNED', returnedAt: new Date() } }, { new: true })`, batched `Product.bulkWrite`, `StockMovement.insertMany`, and atomic MongoDB pipeline `$max` balance reversal on `Customer`.

### BUG-03 — Non-Atomic Udhaar & Supplier Payment Overdrafts
- **Files:** `backend/src/routes/udhaarRoutes.ts`, `backend/src/routes/supplierRoutes.ts`
- **Fix:** Replaced read-modify-write with atomic conditional `findOneAndUpdate({ _id, storeId, udhaarBalance: { $gte: amount } }, { $inc: { udhaarBalance: -amount } })` (and `payableBalance: { $gte: amount }` on `Supplier`).

### BUG-04 & BUG-05 — Responsive Overflows (`768px` Tablet & `360px` Mobile)
- **Files:** `frontend/src/components/Layout.tsx`, `frontend/src/pages/GallaPage.tsx`, `frontend/src/pages/UdhaarPage.tsx`, `frontend/src/components/ReceiptModal.tsx`, `frontend/src/pages/AnalyticsPage.tsx`, `frontend/src/pages/PlansSettingsPage.tsx`
- **Fix:** Sidebar collapses into a slide-over drawer below `lg` (`1024px`); compact header controls; `GallaPage` note rows use `w-11` / `w-14` / `flex-1 min-w-0` on phones; `UdhaarPage` summary cards use `grid-cols-2 sm:grid-cols-3` with full-width receivable card; `overflow-x-auto` added on A4 invoice, expenses, and subscription billing tables.

### BUG-12 — MongoDB Compound `sparse: true` Collision on Optional `idempotencyKey`
- **Files:** `backend/src/models/index.ts`
- **Root Cause:** MongoDB compound sparse indexes still index documents when any field in the key (`storeId`) exists, causing `E11000` on `{ storeId, idempotencyKey: null }` once a store had >1 sale without an `idempotencyKey`.
- **Fix:** Switched to `{ unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }`.
