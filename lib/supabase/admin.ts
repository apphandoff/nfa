import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseUrl } from '@/lib/env';

let cachedAdmin: SupabaseClient | null | undefined;

/**
 * Server-only Supabase admin client backed by SUPABASE_SECRET_KEY.
 * Never import this module from client components.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseAdmin cannot run in the browser');
  }
  if (cachedAdmin !== undefined) return cachedAdmin;

  const url = getSupabaseUrl();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim() ?? '';

  if (!url || !secretKey) {
    cachedAdmin = null;
    return null;
  }

  cachedAdmin = createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return cachedAdmin;
}
