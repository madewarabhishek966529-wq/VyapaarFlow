import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import type { UserRole } from '@vyapaarflow/shared';
import { ENV } from '../config/env';
import { User } from '../models';

export const ACCESS_COOKIE = 'vf_access';
export const REFRESH_COOKIE = 'vf_refresh';

export interface AuthTokenPayload {
  userId: string;
  email: string;
  role: UserRole;
  storeId: string;
}

declare global {
  namespace Express {
    interface Request {
      storeId: string;
      user?: {
        userId: string;
        name: string;
        email: string;
        role: UserRole;
        storeId: string;
      };
      requestId?: string;
    }
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signAccessToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, ENV.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: ENV.accessTokenTtl as any
  });
}

export function signRefreshToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, ENV.refreshTokenSecret, {
    algorithm: 'HS256',
    expiresIn: ENV.refreshTokenTtl as any
  });
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: ENV.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 15 * 60 * 1000
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: ENV.cookieSecure,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { httpOnly: true, secure: ENV.cookieSecure, sameSite: 'lax', path: '/' });
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: ENV.cookieSecure,
    sameSite: 'lax',
    path: '/api/auth'
  });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const cookies = parseCookies(req.headers.cookie);
    let token = cookies[ACCESS_COOKIE];

    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }

    if (!token) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const decoded = jwt.verify(token, ENV.jwtSecret, {
      algorithms: ['HS256']
    }) as AuthTokenPayload;

    // Verify user is still active and bind req.storeId exclusively from DB record to prevent IDOR
    const user = await User.findById(decoded.userId)
      .select('_id name email role storeId isActive')
      .lean();
    if (!user || !user.isActive) {
      res.status(401).json({ success: false, message: 'Session is no longer valid' });
      return;
    }

    const storeId = user.storeId.toString();
    req.user = {
      userId: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role as UserRole,
      storeId
    };
    req.storeId = storeId;
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Invalid or expired session' });
  }
}

export function requireRoles(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: 'You do not have permission for this action'
      });
      return;
    }
    next();
  };
}
