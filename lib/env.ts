/**
 * Normalised public environment accessors (spec A5).
 * Secret/service-role keys are NEVER imported or exposed to client code.
 */
export function getSupabaseUrl(): string {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    process.env.SUPABASE_PROJECT_URL ??
    '';
  return url.trim();
}

export function getSupabasePublishableKey(): string {
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    '';
  return key.trim();
}

export function getTldrawLicenseKey(): string | undefined {
  const key = process.env.NEXT_PUBLIC_TLDRAW_LICENSE_KEY?.trim();
  return key ? key : undefined;
}

export function hasSupabaseConfig(): boolean {
  return Boolean(getSupabaseUrl() && getSupabasePublishableKey());
}
