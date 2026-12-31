import { Request, Response, NextFunction } from 'express';
import { ensureSeededStore } from '../services/seed';

declare global {
  namespace Express {
    interface Request {
      storeId: string;
    }
  }
}

// shortcut: single-store open context while authentication is intentionally omitted; swap to JWT user/tenant lookup when adding auth
export async function attachStoreContext(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    req.storeId = await ensureSeededStore();
    next();
  } catch (err) {
    next(err);
  }
}
