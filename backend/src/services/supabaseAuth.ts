import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ENV } from '../config/env';

export interface VerifiedSupabaseIdentity {
  sub: string;
  email: string;
}

let cachedClient: SupabaseClient | null = null;

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(ENV.supabaseUrl && ENV.supabasePublishableKey);
}

function getSupabaseServerClient(): SupabaseClient | null {
  if (!isSupabaseAuthConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(ENV.supabaseUrl, ENV.supabasePublishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
  }
  return cachedClient;
}

/**
 * Verifies a Supabase Auth access token using getClaims() (cached JWKS asymmetric verification).
 * Only returns identity fields (sub, email) — never trusts user_metadata for authorization.
 */
export async function verifySupabaseAccessToken(
  token: string
): Promise<VerifiedSupabaseIdentity | null> {
  if (!token) return null;
  const client = getSupabaseServerClient();
  if (!client) return null;

  try {
    const { data, error } = await client.auth.getClaims(token);
    if (error || !data?.claims?.sub) return null;

    const sub = String(data.claims.sub);
    const email = typeof data.claims.email === 'string' ? data.claims.email.toLowerCase() : '';
    if (!sub || !email) return null;

    return { sub, email };
  } catch {
    return null;
  }
}
