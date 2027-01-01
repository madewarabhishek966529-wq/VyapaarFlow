import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) || '';
const SUPABASE_PUBLISHABLE_KEY =
  (typeof import.meta !== 'undefined' &&
    (import.meta as any).env?.VITE_SUPABASE_PUBLISHABLE_KEY) ||
  '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;

export interface SupabaseProfileFields {
  id: string;
  email: string;
  fullName: string;
  shopName: string;
  mobile: string;
  city?: string;
}

/**
 * Syncs shop profile metadata to public.profiles (protected by RLS: (select auth.uid()) = id).
 * Non-fatal so transient PostgREST network issues never block shop access.
 */
export async function syncSupabaseProfile(fields: SupabaseProfileFields): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from('profiles').upsert(
      {
        id: fields.id,
        email: fields.email.toLowerCase(),
        full_name: fields.fullName,
        shop_name: fields.shopName,
        mobile: fields.mobile,
        city: fields.city || ''
      },
      { onConflict: 'id' }
    );
  } catch {
    // Non-fatal profile mirror failure
  }
}
