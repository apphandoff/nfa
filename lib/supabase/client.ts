'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;
let browserClientKey = '';

/**
 * Creates a browser Supabase client using runtime config fetched from an authenticated
 * server route (zero NEXT_PUBLIC_* env vars exposed in the client bundle).
 */
export function createClient(url: string, publishableKey: string): SupabaseClient {
  const cacheKey = `${url}|${publishableKey}`;
  if (browserClient && browserClientKey === cacheKey) {
    return browserClient;
  }
  browserClient = createBrowserClient(url, publishableKey);
  browserClientKey = cacheKey;
  return browserClient;
}
