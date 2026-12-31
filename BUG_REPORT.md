# VyapaarFlow — Bug & Defect Report (Phase 1)

**Audit Date:** 2026-12-31  
**Total Issues Found:** 11 (4 High, 5 Medium, 2 Low)

---

### BUG-01 — Duplicate Bills & Double Stock Deduction on Double-Click / Retry
- **Severity:** High
- **Affected File:** `backend/src/routes/salesRoutes.ts` (`POST /api/sales`), `frontend/src/pages/BillingPage.tsx`
- **Issue Description:** Submitting a bill has no idempotency key. If a network glitch retries the request or two requests reach the server before the client disables the button, two separate invoices are created, stock is deducted twice, and Udhaar is billed twice.
- **Root Cause:** `SaleSchema` has no `idempotencyKey` unique sparse index and `POST /api/sales` does not deduplicate repeated client submission IDs.
- **Recommended Solution:** Generate a UUID per checkout attempt in `BillingPage.tsx`, store a unique sparse `{ storeId, idempotencyKey }` index on `Sale`, and return the existing invoice on duplicate submission.

### BUG-02 — Race Condition Allows Double Bill Return (Double Stock Restore & Udhaar Reversal)
- **Severity:** High
- **Affected File:** `backend/src/routes/salesRoutes.ts` (`POST /api/sales/:id/return`, lines 263–275)
- **Issue Description:** Two concurrent `POST /api/sales/:id/return` requests can both read `sale.status === 'COMPLETED'`, both pass the guard, and both increment product stock and reverse customer Udhaar twice.
- **Root Cause:** Non-atomic read-then-save (`Sale.findOne` → `if (sale.status === 'RETURNED')` → `sale.save()`).
- **Recommended Solution:** Use atomic `Sale.findOneAndUpdate({ _id, storeId, status: 'COMPLETED' }, { $set: { status: 'RETURNED', returnedAt: new Date() } }, { new: true })`; if null, return `400/404` before touching stock or Udhaar.

### BUG-03 — Non-Atomic Balance Checks on Udhaar & Supplier Payments
- **Severity:** High
- **Affected File:** `backend/src/routes/udhaarRoutes.ts` (`POST /udhaar/payment`, lines 229–243), `backend/src/routes/supplierRoutes.ts` (`POST /:id/payment`, lines 214–229)
- **Issue Description:** Concurrent repayments or credit updates read `udhaarBalance` / `payableBalance`, check bounds in JS, and call `.save()`, risking negative balances, lost updates, or inaccurate `balanceAfter` ledger snapshots.
- **Root Cause:** Read-modify-write in application memory instead of MongoDB conditional atomic `$inc`.
- **Recommended Solution:** Use `Customer.findOneAndUpdate({ _id, storeId, udhaarBalance: { $gte: amount } }, { $inc: { udhaarBalance: -amount } }, { new: true })` and equivalent atomic update on `Supplier`, then log `balanceAfter` from the returned updated document.

### BUG-04 — Tablet Viewport (`768px`) Header & Sidebar Horizontal Cramping
- **Severity:** High
- **Affected File:** `frontend/src/context/DeviceContext.tsx` (line 45), `frontend/src/components/Layout.tsx` (line 289)
- **Issue Description:** `isPhoneUI` switches to PC layout at `viewportWidth >= 768`. At `768px` tablet width, the fixed `248px` sidebar leaves only `520px` for the header (`store name` + `PC/Phone` + `EN/HI/MR` + `Voice bill F8` + `New bill F2`), causing header buttons to clip/overflow horizontally.
- **Root Cause:** Desktop fixed sidebar and full desktop header appear at `768px` without a collapsible tablet sidebar or responsive header wrapping.
- **Recommended Solution:** Collapse the fixed sidebar into a slide-out drawer below `1024px` (`lg`), keep tablet (`768px–1023px`) responsive with compact top bar controls, and verify zero horizontal scroll at `360px`, `390px`, `768px`, `1024px`, and `1440px`.

### BUG-05 — Mobile `360px` Layout Overflow on Galla Counter, Udhaar KPIs & A4 Invoice Preview
- **Severity:** Medium
- **Affected File:** `frontend/src/pages/GallaPage.tsx` (lines 201–237), `frontend/src/pages/UdhaarPage.tsx` (line 301), `frontend/src/components/ReceiptModal.tsx` (line 180)
- **Issue Description:**
  - `GallaPage` note rows place fixed `w-16` + stepper (`w-9 + w-20 + w-9`) + `w-24` + gaps (`>356px`) on a single line, overflowing `360px` screens.
  - `UdhaarPage` forces `grid-cols-3` on `isPhoneUI`, squeezing large rupee figures into ~95px cards.
  - `ReceiptModal` A4 `<table>` lacks an `overflow-x-auto` wrapper, overflowing mobile modals.
- **Root Cause:** Fixed widths and non-wrapping grids assumed `>= 400px` mobile width.
- **Recommended Solution:** Use flexible/compact mobile widths (`w-12`, `w-14`, `min-w-0`), stack Udhaar summary cards cleanly (`grid-cols-2` with full-width receivable card on phone), and wrap the A4 table in `overflow-x-auto`.

### BUG-06 — Missing React Error Boundary & Unhandled Query/Mutation Errors
- **Severity:** Medium
- **Affected File:** `frontend/src/App.tsx`, `frontend/src/pages/{DashboardPage,AnalyticsPage,GallaPage,PlansSettingsPage}.tsx`
- **Issue Description:** Any uncaught render exception crashes the whole app to a blank screen. Network/API failures in `DashboardPage`, `AnalyticsPage`, `GallaPage`, `PlansSettingsPage.handleSaveSettings`, and `AnalyticsPage` expense mutations are not surfaced cleanly to the user.
- **Root Cause:** No top-level `ErrorBoundary`, missing `isError` / retry states on queries, and missing `try/catch` or `onError` handlers on several mutations.
- **Recommended Solution:** Add a Warm Khata `ErrorBoundary` in `App.tsx`, reusable error/retry state banners on all data-fetching pages, and consistent error toast/banner handling on every mutation.

### BUG-07 — Invalid `from` / `to` Date Query Parameters Break Analytics & CSV Export
- **Severity:** Medium
- **Affected File:** `backend/src/routes/analyticsRoutes.ts` (`parseDateRange`, lines 20–33), `frontend/src/pages/AnalyticsPage.tsx`
- **Issue Description:** Passing malformed `from` or `to` strings produces `Invalid Date` in MongoDB queries, causing silent empty reports or 500 CastErrors. Additionally, `AnalyticsPage` only exposes `7D/30D/90D` buttons without custom date inputs.
- **Root Cause:** `new Date(\`${query.to}T23:59:59.999\`)` is never validated with `!Number.isNaN(d.getTime())`.
- **Recommended Solution:** Validate ISO dates explicitly in `parseDateRange` (return `400` on invalid dates or inverted `from > to`), and add optional `From` / `To` date pickers in `AnalyticsPage.tsx`.

### BUG-08 — `F4` Hotkey Listener Re-Binds Every Render & Fires Inside Text Inputs
- **Severity:** Medium
- **Affected File:** `frontend/src/pages/BillingPage.tsx` (lines 268–278)
- **Issue Description:** `useEffect` registering the `F4` keydown listener omits its dependency array, detaching and re-attaching a `window` listener on every keystroke/state change, and ignores whether focus is inside an input/modal.
- **Root Cause:** Missing dependency array and missing target-element guard.
- **Recommended Solution:** Memoize `parkCurrentBill` or use a ref with clean `useEffect(..., [])` and ignore shortcuts when a modal is open.

### BUG-09 — Split Bill Paid Portion Always Counted as Cash in Galla Tally
- **Severity:** Medium
- **Affected File:** `backend/src/routes/analyticsRoutes.ts` (`computeTodayCashFlows`, lines 435–440), `shared/src/schemas.ts`
- **Issue Description:** `computeTodayCashFlows` adds `paidAmount` of every `SPLIT` sale into `cashSales`. If a customer pays part UPI and puts the rest on Udhaar, the UPI portion inflates expected physical Cash in the Galla.
- **Root Cause:** `Sale` schema records `paymentMode: 'SPLIT'` without a `splitPaidMethod` (`CASH` vs `UPI` vs `CARD`).
- **Recommended Solution:** Add optional `splitPaidMethod: 'CASH' | 'UPI' | 'CARD'` (default `'CASH'`) to `Sale` and only include `SPLIT` sales with `splitPaidMethod === 'CASH'` in `cashSales`.

### BUG-10 — Native `window.confirm()` Dialogs & Missing Empty States
- **Severity:** Low
- **Affected File:** `frontend/src/pages/BillingPage.tsx` (lines 1216, 1280), `frontend/src/pages/InventoryPage.tsx` (line 702), `DashboardPage.tsx`, `AnalyticsPage.tsx`
- **Issue Description:** Destructive actions (Return Bill, Remove Product) use synchronous `window.confirm()` popups, and Bill History / Recent Bills / Expenses / Payment Mix lack helpful empty states with action buttons.
- **Root Cause:** Quick inline confirmations and omitted empty branches during initial build.
- **Recommended Solution:** Add a small reusable `ConfirmModal` component and informative empty states with primary CTAs.

### BUG-11 — Outdated `backend/package.json` `seed` Script
- **Severity:** Low
- **Affected File:** `backend/package.json` (line 10)
- **Issue Description:** Running `npm run seed` fails because `src/scripts/seed.ts` was removed during the rebuild.
- **Root Cause:** Script path was not updated when seeding moved to `src/services/seed.ts`.
- **Recommended Solution:** Point `seed` to a clean CLI wrapper calling `ensureSeededStore()` or `seedFreshStore()`.
