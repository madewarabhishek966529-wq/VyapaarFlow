# VyapaarFlow — Performance & Reliability Audit (Phase 1)

**Audit Date:** 2026-12-31  
**Measured Frontend Build:** `frontend/dist/assets` (20 chunks)  
**Findings Summary:** 5 High, 3 Medium, 1 Low

---

## 1. Frontend Bundle & Asset Measurements (Baseline)

| Chunk | Uncompressed | Gzip | Issue / Notes |
|---|---:|---:|---|
| `vendor-pdf` (`jspdf` + `html2canvas`) | **548.1 KB** | 166.4 KB | Eagerly pulled into `DashboardPage` & `BillingPage` via static import in `ReceiptModal.tsx` |
| `vendor-scanner` (`@zxing/*`) | **442.9 KB** | 117.4 KB | Eagerly pulled into `BillingPage` & `InventoryPage` via static import in `BarcodeScannerModal.tsx` |
| `vendor-charts` (`recharts`) | 387.5 KB | 108.8 KB | Route-split to Dashboard & Analytics (acceptable) |
| `vendor-react` | 160.4 KB | 53.6 KB | Core runtime |
| `index.es` (`canvg`/PDF helper) | **147.4 KB** | 51.6 KB | Pulled by `jsPDF` static import |
| `index` (app shell + `VoiceBillModal` + `translations.ts`) | 128.4 KB | 33.4 KB | `VoiceBillModal` could be lazy-loaded on open |

---

## 2. Detailed Performance & Reliability Findings

### PERF-01 — ~1.14 MB of Heavy PDF & Camera Scanner Libraries Loaded Eagerly
- **Severity:** High
- **Affected Files:** `frontend/src/components/ReceiptModal.tsx` (lines 3–4), `frontend/src/components/BarcodeScannerModal.tsx` (line 2), `frontend/src/components/Layout.tsx` (`VoiceBillModal`)
- **Issue Description:** Opening Dashboard or Billing downloads `jsPDF` + `html2canvas` (~695 KB uncompressed) and `@zxing/browser` (~443 KB uncompressed) even when the shopkeeper never clicks "Download PDF" or "Scan Barcode".
- **Root Cause:** Static top-level ES imports instead of on-demand dynamic `import()`.
- **Recommended Solution:** Dynamically `await import('html2canvas')` and `await import('jspdf')` inside `handleDownloadPdf()`, dynamically `await import('@zxing/browser')` inside `BarcodeScannerModal`'s camera start effect, and lazy-load `VoiceBillModal` only when `voiceModalOpen` is true. Expected reduction: **>1.1 MB (~335 KB gzip) off initial route loads**.

### PERF-02 — Unbounded Collections & Missing Server-Side Pagination
- **Severity:** High
- **Affected Files:** `backend/src/routes/{productRoutes,udhaarRoutes,supplierRoutes,salesRoutes,analyticsRoutes}.ts`
- **Issue Description:** `GET /api/products`, `GET /api/customers`, `GET /api/suppliers`, and `GET /api/expenses` return the entire collection with no `page`/`limit` bounds. `GET /api/analytics/overview` and `GET /api/analytics/export-csv` load every matching `Sale`, `Product`, `Customer`, and `Supplier` document into Node RAM.
- **Root Cause:** Initial implementation skipped pagination for small seeded datasets.
- **Recommended Solution:** Add backward-compatible server-side pagination (`page`, `limit` default 25–50, max 200, returning `pagination: { page, limit, total, totalPages }`) on list endpoints, add UI pagination controls on Inventory, Udhaar, Suppliers, Bill History, and Expenses, and use MongoDB aggregation pipelines / `.select()` projections in `analyticsRoutes.ts`.

### PERF-03 — N+1 Queries, Duplicate Scans & Missing Compound Database Indexes
- **Severity:** High
- **Affected Files:** `backend/src/routes/{productRoutes,supplierRoutes,salesRoutes,analyticsRoutes}.ts`, `backend/src/models/index.ts`
- **Issue Description:**
  1. `productRoutes.ts` `GET /` executes **two** full `Product.find` scans on every search/filter request (1 to count `lowStockCount`/`outOfStockCount`, 1 for filtered products).
  2. `supplierRoutes.ts` `POST /:id/purchase` runs `Product.findOne` + `product.save()` + `StockMovement.create()` sequentially inside a `for` loop (`3N` DB round-trips for an `N`-item purchase).
  3. `salesRoutes.ts` `POST /:id/return` runs `Product.findOneAndUpdate` + `StockMovement.create()` sequentially inside a `for` loop (`2N` round-trips).
  4. Missing compound indexes:
     - `Product`: `{ storeId: 1, isActive: 1, name: 1 }` and `{ storeId: 1, isActive: 1, stock: 1 }`
     - `Sale`: `{ storeId: 1, status: 1, createdAt: -1 }` and `{ storeId: 1, customerId: 1, status: 1, createdAt: -1 }`
     - `Customer`: `{ storeId: 1, name: 1 }`
     - `Supplier`: `{ storeId: 1, payableBalance: -1, name: 1 }`
- **Root Cause:** Individual Mongoose calls inside loops and single-field indexes.
- **Recommended Solution:** Batch reads (`$in`), use `Product.bulkWrite` + `StockMovement.insertMany`, compute product alert counts via a single `$facet` aggregation (or single query when unfiltered), and add the compound indexes above.

### PERF-04 — Un-Debounced Search Inputs & Missing Request Cancellation
- **Severity:** High
- **Affected Files:** `frontend/src/pages/{InventoryPage,UdhaarPage,SuppliersPage,BillingPage}.tsx`, `frontend/src/lib/api.ts`
- **Issue Description:** Typing a 10-character query fires 10 consecutive backend HTTP requests without debouncing or `AbortSignal` cancellation. Out-of-order responses can overwrite newer search results.
- **Root Cause:** Search input state is placed directly into TanStack Query `queryKey` with no `useDebouncedValue(search, 300)` hook and `api.get` does not forward `signal`.
- **Recommended Solution:** Add a shared `useDebouncedValue(value, 300)` hook and pass React Query's `signal` into `api.get(url, { signal })` so outdated fetches cancel automatically.

### PERF-05 — Missing HTTP Compression & Static Asset Caching Headers
- **Severity:** High
- **Affected Files:** `backend/src/app.ts`, `frontend/nginx.conf`
- **Issue Description:** Neither Express nor Nginx compresses JSON/JS/CSS responses (`gzip` or Brotli). Nginx does not set `Cache-Control: public, max-age=31536000, immutable` on content-hashed `/assets/*` or `no-cache` on `/index.html`.
- **Root Cause:** Compression and caching directives were omitted during initial setup.
- **Recommended Solution:** Add response gzip compression in Express (`zlib` or `compression` middleware for JSON >1 KB, skipping already-compressed payloads), enable `gzip on` (and `gzip_types`) in `frontend/nginx.conf`, and add immutable caching for `/assets/` with `no-cache` for `index.html`.

### PERF-06 — External Barcode Lookup Lacks Circuit Breaker, Backoff & Result Caching
- **Severity:** Medium
- **Affected Files:** `backend/src/services/barcodeLookup.ts`
- **Issue Description:** `fetchOpenFoodFacts` tries 2 sequential external hosts with 3.5 s timeouts (up to 7 s delay per scan if external hosts stall/fail), has no circuit breaker to fast-fail during an outage, and re-queries the same barcode repeatedly.
- **Root Cause:** Basic `AbortController` timeout without caching or failure-window tracking.
- **Recommended Solution:** Add a bounded in-memory TTL cache (e.g., 24 h for found barcodes, 10 min negative cache), a lightweight circuit breaker (open for 60 s after 3 consecutive external failures -> instant fallback to local Indian 890 catalog/manual), and a single controlled retry on transient 5xx.

### PERF-07 — Layout Shifts (CLS) from Plain Text Loaders & Missing Optimistic UI
- **Severity:** Medium
- **Affected Files:** `frontend/src/pages/{DashboardPage,InventoryPage,UdhaarPage,SuppliersPage,AnalyticsPage,GallaPage}.tsx`, `frontend/src/App.tsx`
- **Issue Description:** Pages render `<div className="py-20">Loading...</div>`, causing full-page content jumps when data arrives. Quick non-financial toggles/adjustments wait for full round-trip + refetch before updating UI.
- **Root Cause:** No reusable skeleton components or optimistic React Query updates on safe mutations.
- **Recommended Solution:** Add layout-matched Warm Khata Skeleton Loaders (`DashboardSkeleton`, `TableSkeleton`, `CardListSkeleton`), apply optimistic UI with rollback **only** on safe UI actions (e.g., quick stock steppers, language/setting toggles — **never** on financial sales/udhaar/galla transactions).

### PERF-08 — Images & Static Media Review
- **Severity:** Low
- **Affected Files:** `frontend/public/logo.svg`, `frontend/index.html`
- **Issue Description:** The app uses crisp vector SVG (`logo.svg`, 285 B) and Lucide icons with zero heavy raster images, and Google Fonts uses `display=swap`. If product photos are added later, they will need explicit `width`/`height` or `aspect-*`, `loading="lazy"`, and WebP/AVIF support.
- **Recommended Solution:** Document image standards in `DEPLOYMENT_GUIDE.md`; no immediate raster bloat exists.

### PERF-09 — Redis Caching & Horizontal Scalability Assessment
- **Severity:** Low
- **Affected Files:** `backend/src/app.ts`, `backend/src/services/seed.ts`, `backend/src/config/db.ts`
- **Issue Description:**
  - **Redis evaluation:** At single/small-cluster SMB scale with MongoDB indexes and 300 ms debounced paginated queries, introducing a paid managed Redis instance is **not justified yet**. A bounded in-memory TTL cache for public/non-private barcode metadata is sufficient and zero-cost; Redis should only be added when scaling across multiple backend replicas requiring shared rate-limit stores or shared session/analytics caches.
  - **Horizontal scaling:** Backend is already stateless (no local file uploads, no in-memory session storage once JWT cookies are used). Adding `/api/health` readiness check (verifying `mongoose.connection.readyState === 1`) prepares it for load balancers if multiple replicas are ever needed.
