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

const app = express();

app.set('trust proxy', 1);
app.use(attachRequestId);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

app.use(
  cors({
    origin: (origin, cb) => {
      if (
        !origin ||
        (!ENV.isProd && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) ||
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

app.use('/api', storeRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api', udhaarRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api', analyticsRoutes);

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
