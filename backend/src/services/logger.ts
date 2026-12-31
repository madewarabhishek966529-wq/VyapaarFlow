import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { ENV } from '../config/env';

const SENSITIVE_KEY_PATTERN = /(password|secret|token|cookie|authorization|apikey|api_key|key)/i;

export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k) ? '[REDACTED]' : redactSensitive(v, depth + 1);
    }
    return out;
  }
  return value;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    if (ENV.isTest) return;
    console.log(
      JSON.stringify({
        level: 'info',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redactSensitive(meta) } : {})
      })
    );
  },
  warn(message: string, meta?: Record<string, unknown>) {
    if (ENV.isTest) return;
    console.warn(
      JSON.stringify({
        level: 'warn',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redactSensitive(meta) } : {})
      })
    );
  },
  error(message: string, err?: unknown, meta?: Record<string, unknown>) {
    const errorInfo =
      err instanceof Error
        ? { name: err.name, message: err.message, stack: ENV.isProd ? undefined : err.stack }
        : { raw: String(err) };
    if (!ENV.isTest) {
      console.error(
        JSON.stringify({
          level: 'error',
          ts: new Date().toISOString(),
          message,
          error: errorInfo,
          ...(meta ? { meta: redactSensitive(meta) } : {})
        })
      );
    }
    // Optional Sentry hook when SENTRY_DSN is configured (non-blocking)
    if (ENV.sentryDsn && !ENV.isTest) {
      forwardToSentry(message, errorInfo, meta).catch(() => {});
    }
  }
};

async function forwardToSentry(
  message: string,
  errorInfo: Record<string, unknown>,
  meta?: Record<string, unknown>
): Promise<void> {
  try {
    const url = new URL(ENV.sentryDsn);
    const projectId = url.pathname.replace(/^\//, '');
    const publicKey = url.username;
    if (!projectId || !publicKey) return;
    const endpoint = `${url.protocol}//${url.host}/api/${projectId}/store/`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}`
      },
      body: JSON.stringify({
        event_id: crypto.randomBytes(16).toString('hex'),
        timestamp: Math.floor(Date.now() / 1000),
        platform: 'node',
        level: 'error',
        message,
        extra: redactSensitive({ errorInfo, ...(meta || {}) })
      })
    });
    clearTimeout(timer);
  } catch {
    // Monitoring must never crash application requests
  }
}

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && incoming.trim().length > 0 && incoming.length <= 64
      ? incoming.trim()
      : crypto.randomUUID();
  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
