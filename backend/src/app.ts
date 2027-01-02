import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import zlib from 'zlib';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ENV } from './config/env';
import { attachRequestId, logger } from './services/logger';
import { requireAuth } from './middleware/auth';
import { apiRateLimiter } from './middleware/rateLimit';
import authRoutes from './routes/authRoutes';
import storeRoutes from './routes/storeRoutes';
import productRoutes from './routes/productRoutes';
import salesRoutes from './routes/salesRoutes';
import udhaarRoutes from './routes/udhaarRoutes';
import supplierRoutes from './routes/supplierRoutes';
import analyticsRoutes from './routes/analyticsRoutes';
import backupRoutes from './routes/backupRoutes';
import { scheduleAutoBackup } from './services/backupService';

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(attachRequestId);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

// Strict API-only CSP; SPA frontend routes receive app-safe CSP below
app.use(
  '/api',
  helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  })
);

const MOBILE_APP_ORIGINS = new Set([
  'capacitor://localhost',
  'https://localhost',
  'http://localhost'
]);

app.use(
  cors({
    origin: (origin, cb) => {
      if (
        !origin ||
        MOBILE_APP_ORIGINS.has(origin) ||
        (ENV.allowLanMobile &&
          /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(
            origin
          )) ||
        ENV.allowedOrigins.includes(origin)
      ) {
        return cb(null, true);
      }
      return cb(new Error('Blocked by CORS policy'));
    },
    credentials: true
  })
);

// Native gzip compression for text/JSON responses > 1 KB (skipping already-compressed payloads)
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) {
    next();
    return;
  }

  const originalSend = res.send.bind(res);
  res.send = function (body: any): Response {
    if (res.getHeader('Content-Encoding')) {
      return originalSend(body);
    }
    const str = typeof body === 'string' ? body : Buffer.isBuffer(body) ? null : null;
    if (str && str.length > 1024) {
      try {
        const compressed = zlib.gzipSync(Buffer.from(str, 'utf-8'));
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        return originalSend(compressed);
      } catch {
        return originalSend(body);
      }
    }
    return originalSend(body);
  };
  next();
});

app.use(express.json({ limit: '512kb' }));

// Strip MongoDB operator keys from incoming payloads
function stripMongoOperators(val: any): any {
  if (!val || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(stripMongoOperators);
  for (const key of Object.keys(val)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete val[key];
    } else {
      val[key] = stripMongoOperators(val[key]);
    }
  }
  return val;
}

app.use((req, _res, next) => {
  if (req.body) stripMongoOperators(req.body);
  if (req.query) stripMongoOperators(req.query);
  next();
});

if (!ENV.isTest) {
  app.use(morgan('dev'));
}

// Public health & readiness probe
app.get('/api/health', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'healthy' : 'degraded',
    db: dbReady ? 'connected' : 'disconnected',
    service: 'VyapaarFlow API',
    timestamp: new Date().toISOString()
  });
});

// Rate-limit all API endpoints
app.use('/api', apiRateLimiter);

// Public authentication endpoints (login/register/refresh/logout/reset)
app.use('/api/auth', authRoutes);

// Require verified HttpOnly cookie or Bearer JWT + strict store ownership on all business endpoints
app.use('/api', requireAuth);

// Automatically regenerate per-store .xlsx & .csv backups after every successful data change
app.use('/api', (req, res, next) => {
  if (
    !ENV.isTest &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    !req.path.startsWith('/backups')
  ) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300 && req.storeId) {
        scheduleAutoBackup(req.storeId, `${req.method} ${req.path}`);
      }
    });
  }
  next();
});

app.use('/api', storeRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api', udhaarRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api', analyticsRoutes);
app.use('/api/backups', backupRoutes);

// Serve built React SPA when running in unified Desktop / single-port app mode
const spaIndexPath = path.join(ENV.frontendDistDir, 'index.html');
if (ENV.serveFrontend && !ENV.isTest && fs.existsSync(spaIndexPath)) {
  const spaCsp = helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://challenges.cloudflare.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: [
        "'self'",
        'https://*.supabase.co',
        'wss://*.supabase.co',
        'https://world.openfoodfacts.org',
        'https://challenges.cloudflare.com'
      ],
      mediaSrc: ["'self'", 'blob:'],
      workerSrc: ["'self'", 'blob:'],
      frameSrc: ["'self'", 'https://challenges.cloudflare.com'],
      frameAncestors: ["'none'"]
    }
  });

  app.use(
    express.static(ENV.frontendDistDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    })
  );

  app.get('*', spaCsp, (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(spaIndexPath);
  });
}

// Centralized error handler with structured redacted logging & prod error masking
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: err.issues[0]?.message || 'Validation failed',
      errors: err.issues
    });
    return;
  }
  if (err?.code === 11000) {
    const field =
      Object.keys(err.keyPattern || {})[1] || Object.keys(err.keyPattern || {})[0] || 'field';
    res.status(409).json({
      success: false,
      message: `Duplicate value for ${field}`
    });
    return;
  }

  const status = err?.statusCode || (err?.message === 'Blocked by CORS policy' ? 403 : 500);
  if (status >= 500) {
    logger.error('Unhandled API error', err, {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      userId: req.user?.userId
    });
  }

  const publicMessage =
    status >= 500 && ENV.isProd
      ? `Internal server error (ref: ${req.requestId})`
      : err?.message || 'Internal server error';

  res.status(status).json({
    success: false,
    message: publicMessage,
    ...(req.requestId ? { requestId: req.requestId } : {})
  });
});

export default app;
