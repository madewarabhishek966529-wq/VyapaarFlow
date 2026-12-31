# VyapaarFlow — Production Deployment & Operations Guide

## 1. Required Environment Variables

Copy `.env.example` to `.env` (for Docker Compose) and/or `backend/.env` (for standalone Node deployments). **Never commit `.env` files to Git.**

| Variable | Required | Default (Dev) | Production Requirement / Notes |
|---|---:|---|---|
| `NODE_ENV` | Yes | `development` | Set to `production` |
| `PORT` | No | `5000` | Backend HTTP port |
| `FRONTEND_URL` | Yes | `http://localhost:3000` | Comma-separated allowed CORS origins (e.g. `https://app.yourdomain.com`) |
| `MONGODB_URI` | Yes (prod) | `mongodb://localhost:27017/vyapaarflow` | Full MongoDB / MongoDB Atlas URI. Backend refuses in-memory fallback when `NODE_ENV=production`. |
| `MONGO_ROOT_USERNAME` | Docker | `vyapaar_admin` | Root username for Docker MongoDB service |
| `MONGO_ROOT_PASSWORD` | Docker | *(none)* | Strong password (required by `docker-compose.yml`) |
| `MONGO_DATABASE` | Docker | `vyapaarflow` | MongoDB database name |
| `JWT_SECRET` | **Yes (prod)** | dev fallback | Minimum **32 random chars**. Startup fails fast in prod if missing or weak. |
| `REFRESH_TOKEN_SECRET` | **Yes (prod)** | dev fallback | Distinct secret, minimum **32 random chars**. |
| `JWT_EXPIRES_IN` | No | `15m` | Short-lived access token expiry |
| `REFRESH_TOKEN_EXPIRES_IN` | No | `7d` | Refresh cookie expiry (hash stored in DB for revocation) |
| `COOKIE_SECURE` | **Yes (HTTPS)** | `false` | Set `true` behind HTTPS so `vf_access` / `vf_refresh` cookies carry the `Secure` attribute |
| `TURNSTILE_SECRET_KEY` | Optional | empty | Cloudflare Turnstile server secret (enables bot check on public `/register` & `/forgot-password`) |
| `VITE_TURNSTILE_SITE_KEY` | Optional | empty | Cloudflare Turnstile public site key (embedded at frontend build time) |
| `SENTRY_DSN` | Optional | empty | Backend Sentry DSN for non-blocking error reporting |
| `VITE_SENTRY_DSN` | Optional | empty | Frontend Sentry DSN for `ErrorBoundary` & client error reporting |

Generate cryptographically strong secrets with Node.js:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

> **Credential Rotation Notice:** Early pre-hardening commits contained sample credentials in `docker-compose.yml` (`vyapaar_secure_password_2026`, `vyapaarflow_production_jwt_secret_key_2026`). Never reuse those values anywhere.

---

## 2. Local Development

```bash
pnpm install
pnpm run dev
```

- Frontend: http://localhost:3000 (Vite proxies `/api` to `:5000` on same origin so `SameSite=Lax` cookies work locally)
- Backend API: http://localhost:5000
- Health check: http://localhost:5000/api/health
- Demo seeded accounts (non-production only, auto-created on empty DB):
  - **Owner:** `ramesh@ganeshkirana.in` / `Demo@1234`
  - **Cashier:** `staff@ganeshkirana.in` / `Staff@1234`
- Manual non-destructive seed CLI: `pnpm run seed`

---

## 3. Production Build & Validation Commands

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

---

## 4. Production Deployment with Docker Compose

1. Create `.env` at the repository root from `.env.example` and populate strong `MONGO_ROOT_PASSWORD`, `MONGODB_URI`, `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `FRONTEND_URL`, and `COOKIE_SECURE=true`.
2. Build and start the stack:
   ```bash
   docker compose up -d --build
   ```
3. Place a TLS-terminating reverse proxy (Caddy, Nginx, Cloudflare Tunnel, or cloud ALB) in front of the `frontend` container (port 80) so traffic is served over HTTPS and `X-Forwarded-Proto: https` is passed.
4. Verify readiness:
   ```bash
   curl -i https://your-domain.com/api/health
   # Expect HTTP 200: {"status":"ok","db":"connected",...}
   ```

### CDN, Compression & Caching
- `frontend/nginx.conf` enables `gzip`, sets `Cache-Control: public, max-age=31536000, immutable` on content-hashed `/assets/*`, and sets `no-cache` on `/index.html`.
- If deploying behind Cloudflare, Vercel, or CloudFront, their built-in CDN + Brotli compression automatically accelerates `/assets/*` with zero extra paid CDN service needed.
- If product photos are introduced in the future, store them in shared object storage (S3 / Cloudflare R2), serve WebP/AVIF, specify explicit dimensions/`aspect-*` to avoid CLS, and apply `loading="lazy"` below the fold.

### Horizontal Scaling & Redis Assessment
- The backend is **stateless** (JWT cookies + MongoDB persistence, zero local disk uploads) and supports multiple replicas behind any load balancer checking `GET /api/health`.
- Managed Redis is intentionally omitted at single-instance / SMB scale to avoid unnecessary paid infrastructure. Introduce Redis only when scaling to multiple backend replicas that require shared `express-rate-limit` counters or cross-instance caching.

---

## 5. Database Backups & Verified Restore Procedure

### Option A — MongoDB Atlas (Recommended for Managed Production)
- Enable **Continuous Cloud Backup / Automated Daily Snapshots** in MongoDB Atlas (M10+ or free daily snapshots on M2/M5) with point-in-time recovery.

### Option B — Self-Hosted MongoDB Backup Scripts (Windows / Cron)
Requires MongoDB Database Tools (`mongodump` and `mongorestore`) on `PATH`.

**Create an automated compressed backup (retains 14 days by default):**
```powershell
.\scripts\backup-mongo.ps1 -MongoUri $env:MONGODB_URI -OutputDir "D:\Backups\VyapaarFlow" -RetentionDays 14
```
Schedule daily via Windows Task Scheduler (e.g. `02:00 AM` local time) and sync `D:\Backups\VyapaarFlow` to offsite encrypted storage (S3 / R2 / Backblaze B2).

**Safe Restoration Drill (NEVER overwrite production during testing):**
1. Restore into an isolated staging/test database URI first:
   ```powershell
   .\scripts\restore-mongo.ps1 -ArchivePath "D:\Backups\VyapaarFlow\vyapaarflow-20261231-020000.archive.gz" -TargetUri "mongodb://localhost:27017/vyapaarflow_restore_test"
   ```
2. Verify collection counts (`users`, `stores`, `products`, `sales`, `customers`, `udhaarentries`, `suppliers`, `gallaclosings`) and test sign-in against the staging DB.
3. For an actual production recovery, pass `-ConfirmOverwrite` explicitly only after pausing writes.

---

## 6. Email / Password Reset in Production
In `NODE_ENV=development` and `test`, `POST /api/auth/forgot-password` returns `devResetToken` for local testing. In `NODE_ENV=production`, `devResetToken` is strictly suppressed; wire your transactional email/SMS provider (Resend, AWS SES, or WhatsApp Business API) in `backend/src/routes/authRoutes.ts` to deliver the raw reset token before allowing public self-service resets.
