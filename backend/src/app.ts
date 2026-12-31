import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { ZodError } from 'zod';
import { attachStoreContext } from './middleware/storeContext';
import storeRoutes from './routes/storeRoutes';
import productRoutes from './routes/productRoutes';
import salesRoutes from './routes/salesRoutes';
import udhaarRoutes from './routes/udhaarRoutes';
import supplierRoutes from './routes/supplierRoutes';
import analyticsRoutes from './routes/analyticsRoutes';

const app = express();

app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) || origin === process.env.FRONTEND_URL) {
        return cb(null, true);
      }
      return cb(new Error('Blocked by CORS policy'));
    },
    credentials: true
  })
);

app.use(express.json({ limit: '5mb' }));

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

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'healthy',
    service: 'VyapaarFlow API',
    timestamp: new Date().toISOString()
  });
});

// Active store context (open mode while auth is deferred)
app.use('/api', attachStoreContext);

app.use('/api', storeRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api', udhaarRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api', analyticsRoutes);

// Centralized error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: err.issues[0]?.message || 'Validation failed',
      errors: err.issues
    });
    return;
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[1] || Object.keys(err.keyPattern || {})[0] || 'field';
    res.status(409).json({
      success: false,
      message: `Duplicate value for ${field}`
    });
    return;
  }
  const status = err?.statusCode || 500;
  res.status(status).json({
    success: false,
    message: err?.message || 'Internal server error'
  });
});

export default app;
