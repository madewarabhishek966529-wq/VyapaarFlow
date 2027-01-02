import crypto from 'crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  createStaffSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  supabaseOnboardSchema,
  type UserRole
} from '@vyapaarflow/shared';
import { ENV } from '../config/env';
import { Product, Store, User } from '../models';
import * as supabaseAuth from '../services/supabaseAuth';
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  hashToken,
  parseCookies,
  requireAuth,
  requireRoles,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  type AuthTokenPayload
} from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimit';
import { verifyTurnstileToken } from '../services/turnstile';
import { scheduleAutoBackup } from '../services/backupService';

const router = Router();

function formatUser(user: any) {
  return {
    _id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role as UserRole,
    storeId: user.storeId.toString()
  };
}

async function issueSession(res: any, user: any) {
  const payload: AuthTokenPayload = {
    userId: user._id.toString(),
    email: user.email,
    role: user.role as UserRole,
    storeId: user.storeId.toString()
  };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  await User.findByIdAndUpdate(user._id, {
    $set: { refreshTokenHash: hashToken(refreshToken) }
  });

  setAuthCookies(res, accessToken, refreshToken);
  return { accessToken, refreshToken };
}

router.post('/register', authRateLimiter, async (req, res, next) => {
  try {
    const payload = registerSchema.parse(req.body);
    const botCheck = await verifyTurnstileToken(payload.turnstileToken, req.ip);
    if (!botCheck.ok) {
      res.status(400).json({ success: false, message: botCheck.message });
      return;
    }

    const email = payload.email.toLowerCase();
    const existing = await User.findOne({ email }).select('_id').lean();
    if (existing) {
      res.status(409).json({ success: false, message: 'An account with this email already exists' });
      return;
    }

    const store = await Store.create({
      name: payload.shopName,
      ownerName: payload.name,
      mobile: payload.mobile,
      email,
      city: payload.city || '',
      state: 'Maharashtra',
      invoicePrefix: 'VF-',
      nextInvoiceNumber: 1001,
      subscription: {
        planId: 'FREE',
        cycle: 'MONTHLY',
        status: 'ACTIVE',
        activatedAt: new Date(),
        renewsAt: new Date(Date.now() + 30 * 86400_000),
        history: []
      }
    });

    const passwordHash = await bcrypt.hash(payload.password, ENV.bcryptRounds);
    const user = await User.create({
      name: payload.name,
      email,
      passwordHash,
      role: 'OWNER',
      storeId: store._id,
      isActive: true
    });

    store.ownerId = user._id;
    await store.save();

    await issueSession(res, user);
    if (!ENV.isTest) scheduleAutoBackup(store._id.toString(), 'shop-registered');

    res.status(201).json({
      success: true,
      data: {
        user: formatUser(user),
        store: { ...store.toObject(), activeProductsCount: 0 }
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const payload = loginSchema.parse(req.body);
    const email = payload.email.toLowerCase();

    const user = await User.findOne({ email });
    if (!user || !user.isActive || !user.passwordHash) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    const valid = await bcrypt.compare(payload.password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    await issueSession(res, user);

    const [store, activeProductsCount] = await Promise.all([
      Store.findById(user.storeId).lean(),
      Product.countDocuments({ storeId: user.storeId, isActive: true })
    ]);

    res.json({
      success: true,
      data: {
        user: formatUser(user),
        store: store ? { ...store, activeProductsCount } : null
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', authRateLimiter, async (req, res, next) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawRefresh = cookies[REFRESH_COOKIE];
    if (!rawRefresh) {
      res.status(401).json({ success: false, message: 'Refresh token missing' });
      return;
    }

    let decoded: AuthTokenPayload;
    try {
      decoded = jwt.verify(rawRefresh, ENV.refreshTokenSecret, {
        algorithms: ['HS256']
      }) as AuthTokenPayload;
    } catch {
      clearAuthCookies(res);
      res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
      return;
    }

    const user = await User.findById(decoded.userId);
    if (!user || !user.isActive || user.refreshTokenHash !== hashToken(rawRefresh)) {
      clearAuthCookies(res);
      res.status(401).json({ success: false, message: 'Session revoked. Please sign in again.' });
      return;
    }

    await issueSession(res, user);
    res.json({ success: true, data: { user: formatUser(user) } });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawRefresh = cookies[REFRESH_COOKIE];
    if (rawRefresh) {
      await User.updateOne(
        { refreshTokenHash: hashToken(rawRefresh) },
        { $set: { refreshTokenHash: '' } }
      );
    }
    clearAuthCookies(res);
    res.json({ success: true, message: 'Signed out' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [store, activeProductsCount] = await Promise.all([
      Store.findById(req.storeId).lean(),
      Product.countDocuments({ storeId: req.storeId, isActive: true })
    ]);
    res.json({
      success: true,
      data: {
        user: {
          _id: req.user!.userId,
          name: req.user!.name,
          email: req.user!.email,
          role: req.user!.role,
          storeId: req.user!.storeId
        },
        store: store ? { ...store, activeProductsCount } : null
      }
    });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const payload = forgotPasswordSchema.parse(req.body);
    const botCheck = await verifyTurnstileToken(payload.turnstileToken, req.ip);
    if (!botCheck.ok) {
      res.status(400).json({ success: false, message: botCheck.message });
      return;
    }

    const email = payload.email.toLowerCase();
    const user = await User.findOne({ email, isActive: true });
    let devResetToken: string | undefined;

    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      user.resetTokenHash = hashToken(rawToken);
      user.resetTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
      await user.save();
      if (!ENV.isProd) {
        devResetToken = rawToken;
      }
    }

    // Generic message prevents account enumeration
    res.json({
      success: true,
      message: 'If an account matches that email, password reset instructions have been issued.',
      ...(devResetToken ? { devResetToken } : {})
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const payload = resetPasswordSchema.parse(req.body);
    const email = payload.email.toLowerCase();
    const user = await User.findOne({
      email,
      isActive: true,
      resetTokenHash: hashToken(payload.token),
      resetTokenExpiresAt: { $gt: new Date() }
    });

    if (!user) {
      res.status(400).json({ success: false, message: 'Invalid or expired password reset token' });
      return;
    }

    user.passwordHash = await bcrypt.hash(payload.newPassword, ENV.bcryptRounds);
    user.resetTokenHash = '';
    user.resetTokenExpiresAt = undefined;
    user.refreshTokenHash = ''; // Invalidate existing sessions on password reset
    await user.save();

    clearAuthCookies(res);
    res.json({ success: true, message: 'Password updated. Please sign in with your new password.' });
  } catch (err) {
    next(err);
  }
});

// Provision or fetch a Store + OWNER User for a verified Supabase Auth identity
router.post('/supabase/onboard', authRateLimiter, async (req, res, next) => {
  try {
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '';
    if (!bearer) {
      res.status(401).json({ success: false, message: 'Supabase access token required' });
      return;
    }

    const verified = await supabaseAuth.verifySupabaseAccessToken(bearer);
    if (!verified) {
      res.status(401).json({ success: false, message: 'Invalid or expired Supabase session' });
      return;
    }

    const existing = await User.findOne({
      $or: [{ supabaseUserId: verified.sub }, { email: verified.email }]
    });

    if (existing) {
      if (!existing.isActive) {
        res.status(403).json({ success: false, message: 'Account is disabled' });
        return;
      }
      if (!existing.supabaseUserId) {
        existing.supabaseUserId = verified.sub;
        await existing.save();
      }
      const [store, activeProductsCount] = await Promise.all([
        Store.findById(existing.storeId).lean(),
        Product.countDocuments({ storeId: existing.storeId, isActive: true })
      ]);
      res.status(200).json({
        success: true,
        data: {
          user: formatUser(existing),
          store: store ? { ...store, activeProductsCount } : null
        }
      });
      return;
    }

    const payload = supabaseOnboardSchema.parse(req.body);
    const store = await Store.create({
      name: payload.shopName,
      ownerName: payload.name,
      mobile: payload.mobile,
      email: verified.email,
      city: payload.city || '',
      state: 'Maharashtra',
      invoicePrefix: 'VF-',
      nextInvoiceNumber: 1001,
      subscription: {
        planId: 'FREE',
        cycle: 'MONTHLY',
        status: 'ACTIVE',
        activatedAt: new Date(),
        renewsAt: new Date(Date.now() + 30 * 86400_000),
        history: []
      }
    });

    const user = await User.create({
      supabaseUserId: verified.sub,
      name: payload.name,
      email: verified.email,
      passwordHash: '',
      role: 'OWNER',
      storeId: store._id,
      isActive: true
    });

    store.ownerId = user._id;
    await store.save();
    if (!ENV.isTest) scheduleAutoBackup(store._id.toString(), 'shop-onboarded');

    res.status(201).json({
      success: true,
      data: {
        user: formatUser(user),
        store: { ...store.toObject(), activeProductsCount: 0 }
      }
    });
  } catch (err) {
    next(err);
  }
});

// Store Staff Management (Owner only)
router.get('/staff', requireAuth, requireRoles(['OWNER']), async (req, res, next) => {
  try {
    const staff = await User.find({ storeId: req.storeId })
      .select('_id name email role isActive createdAt')
      .sort({ createdAt: 1 })
      .lean();
    res.json({ success: true, data: staff });
  } catch (err) {
    next(err);
  }
});

router.post('/staff', requireAuth, requireRoles(['OWNER']), async (req, res, next) => {
  try {
    const payload = createStaffSchema.parse(req.body);
    const email = payload.email.toLowerCase();
    const exists = await User.findOne({ email }).select('_id').lean();
    if (exists) {
      res.status(409).json({ success: false, message: 'Email is already registered' });
      return;
    }
    const passwordHash = await bcrypt.hash(payload.password, ENV.bcryptRounds);
    const staffUser = await User.create({
      name: payload.name,
      email,
      passwordHash,
      role: payload.role,
      storeId: req.storeId,
      isActive: true
    });
    res.status(201).json({ success: true, data: formatUser(staffUser) });
  } catch (err) {
    next(err);
  }
});

export default router;
