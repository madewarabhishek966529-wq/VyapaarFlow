import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import type { UserRole } from '@vyapaarflow/shared';
import { ENV } from '../config/env';
import { User } from '../models';
import * as supabaseAuth from '../services/supabaseAuth';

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
    const cookieToken = cookies[ACCESS_COOKIE];
    const bearerToken = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '';

    const token = bearerToken || cookieToken;
    if (!token) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    let user: any = null;

    // 1. Try local JWT verification first (cookie or local HS256 bearer token)
    let localDecoded: AuthTokenPayload | null = null;
    try {
      localDecoded = jwt.verify(token, ENV.jwtSecret, {
        algorithms: ['HS256']
      }) as AuthTokenPayload;
    } catch {
      localDecoded = null;
    }

    if (localDecoded?.userId) {
      user = await User.findById(localDecoded.userId)
        .select('_id name email role storeId isActive')
        .lean();
    } else if (bearerToken) {
      // 2. Verify Supabase Auth JWT via JWKS getClaims() and map to authoritative DB User/Store
      const verified = await supabaseAuth.verifySupabaseAccessToken(bearerToken);
      if (!verified) {
        res.status(401).json({ success: false, message: 'Invalid or expired session' });
        return;
      }

      user = await User.findOne({ supabaseUserId: verified.sub })
        .select('_id name email role storeId isActive supabaseUserId')
        .lean();

      if (!user) {
        // Link existing pre-created staff/owner record matching the verified email (only if unlinked)
        const byEmail = await User.findOneAndUpdate(
          {
            email: verified.email,
            $or: [{ supabaseUserId: { $exists: false } }, { supabaseUserId: '' }]
          },
          { $set: { supabaseUserId: verified.sub } },
          { new: true }
        )
          .select('_id name email role storeId isActive')
          .lean();
        user = byEmail;
      }

      if (!user) {
        res.status(403).json({
          success: false,
          code: 'SHOP_ONBOARDING_REQUIRED',
          message: 'Complete shop setup to access your ledger'
        });
        return;
      }
    } else {
      res.status(401).json({ success: false, message: 'Invalid or expired session' });
      return;
    }

    if (!user || !user.isActive) {
      res.status(401).json({ success: false, message: 'Session is no longer valid' });
      return;
    }

    // Bind req.storeId and req.user strictly from DB record (never from user_metadata)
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
