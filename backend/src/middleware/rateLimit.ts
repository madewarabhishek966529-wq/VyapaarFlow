import rateLimit from 'express-rate-limit';
import type { Request } from 'express';
import { ENV } from '../config/env';

// In tests, skip rate limits unless a test explicitly sends x-test-rate-limit: 1
const shouldSkip = (req: Request): boolean => {
  if (ENV.isTest) {
    return req.headers['x-test-rate-limit'] !== '1';
  }
  return false;
};

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkip,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please wait 15 minutes and try again.'
  }
});

export const expensiveRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkip,
  message: {
    success: false,
    message: 'Too many lookup or export requests. Please slow down for a moment.'
  }
});

export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkip,
  message: {
    success: false,
    message: 'Request limit reached. Please wait a minute before trying again.'
  }
});
