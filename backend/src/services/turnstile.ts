import { ENV } from '../config/env';
import { logger } from './logger';

/**
 * Verifies Cloudflare Turnstile CAPTCHA token on public registration/password-reset forms.
 * Active automatically when TURNSTILE_SECRET_KEY is configured; bypassed cleanly in dev/test when unset.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string
): Promise<{ ok: boolean; message?: string }> {
  if (!ENV.turnstileSecretKey) {
    return { ok: true };
  }
  if (!token || !token.trim()) {
    return { ok: false, message: 'Human verification check is required.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const body = new URLSearchParams({
      secret: ENV.turnstileSecretKey,
      response: token.trim(),
      ...(remoteIp ? { remoteip: remoteIp } : {})
    });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const data: any = await res.json();
    if (data?.success === true) {
      return { ok: true };
    }
    return { ok: false, message: 'Bot verification failed. Please retry.' };
  } catch (err) {
    logger.warn('Turnstile verification request failed', { reason: (err as Error)?.message });
    return { ok: false, message: 'Verification service temporarily unavailable. Please try again.' };
  } finally {
    clearTimeout(timer);
  }
}
