/**
 * Server-side environment accessors.
 * Only 4 env vars: SUPABASE_PROJECT_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, APP_PIN.
 * Zero NEXT_PUBLIC_* or email env vars.
 */
export function getSupabaseUrl(): string {
  if (typeof window !== 'undefined') return '';
  return (process.env.SUPABASE_PROJECT_URL ?? '').trim().replace(/\/+$/, '');
}

export function getSupabasePublishableKey(): string {
  if (typeof window !== 'undefined') return '';
  return (process.env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
}

export function getSupabaseSecretKey(): string {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseSecretKey cannot be called in the browser');
  }
  return (process.env.SUPABASE_SECRET_KEY ?? '').trim();
}

export function getAppPin(): string {
  if (typeof window !== 'undefined') {
    throw new Error('getAppPin cannot be called in the browser');
  }
  return (process.env.APP_PIN ?? '').trim();
}

export function hasAppPin(): boolean {
  return getAppPin().length > 0;
}

export function hasSupabaseConfig(): boolean {
  return Boolean(getSupabaseUrl() && getSupabasePublishableKey());
}

export function hasFullServerSupabaseConfig(): boolean {
  return Boolean(
    getSupabaseUrl() && getSupabasePublishableKey() && getSupabaseSecretKey()
  );
}

export function getMissingServerEnv(): string[] {
  const missing: string[] = [];
  if (!getSupabaseUrl()) missing.push('SUPABASE_PROJECT_URL');
  if (!getSupabasePublishableKey()) missing.push('SUPABASE_PUBLISHABLE_KEY');
  if (!getSupabaseSecretKey()) missing.push('SUPABASE_SECRET_KEY');
  if (!getAppPin()) missing.push('APP_PIN');
  return missing;
}
