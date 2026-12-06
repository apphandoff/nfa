import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { verifySameOrigin } from '@/lib/auth/owner';
import {
  buildPinSigningSecret,
  extractCookieValue,
  hashPinForStorage,
  PIN_SESSION_COOKIE,
  PIN_SESSION_MAX_AGE,
  signPinSessionToken,
  verifyPinSessionToken,
  verifyPinValue,
  verifyStoredPinHash,
} from '@/lib/auth/pin-core';
import { getAppPin, getSupabaseSecretKey } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export {
  PIN_SESSION_COOKIE,
  PIN_SESSION_MAX_AGE,
  verifyPinValue,
  verifySameOrigin,
};

function getCurrentPinSigningSecret(): string | null {
  const secretKey = getSupabaseSecretKey() || getAppPin();
  if (!secretKey) return null;
  return buildPinSigningSecret(secretKey);
}

/**
 * Reads the salted PBKDF2 PIN hash stored in Supabase `app_meta` (key = 'app_pin_hash').
 */
export async function getStoredPinHash(): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  try {
    const { data, error } = await admin
      .from('app_meta')
      .select('value')
      .eq('key', 'app_pin_hash')
      .maybeSingle();
    if (error || !data) return null;
    const hash = (data.value as { hash?: unknown } | null)?.hash;
    return typeof hash === 'string' && hash.length > 0 ? hash : null;
  } catch {
    return null;
  }
}

export async function isPinConfigured(): Promise<boolean> {
  if (getAppPin()) return true;
  const stored = await getStoredPinHash();
  return Boolean(stored);
}

/**
 * Saves a newly chosen 4-digit PIN (salted PBKDF2-SHA256) into Supabase `app_meta`.
 */
export async function savePinToDatabase(
  pin: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const clean = pin.trim();
  if (!/^\d{4}$/.test(clean)) {
    return { ok: false, error: 'PIN must be exactly 4 digits.' };
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      ok: false,
      error: 'Configure SUPABASE_PROJECT_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY first.',
    };
  }
  const hash = await hashPinForStorage(clean);
  const { error } = await admin.from('app_meta').upsert(
    {
      key: 'app_pin_hash',
      value: { hash, updated_at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * Verifies a candidate PIN against the DB-stored PBKDF2 hash (preferred) or optional APP_PIN env override.
 */
export async function verifyConfiguredPin(candidate: string): Promise<boolean> {
  const clean = candidate.trim();
  if (!clean) return false;

  const storedHash = await getStoredPinHash();
  if (storedHash) {
    return verifyStoredPinHash(clean, storedHash);
  }

  const envPin = getAppPin();
  if (envPin) {
    return verifyPinValue(clean, envPin);
  }

  return false;
}

export async function createPinSessionToken(): Promise<string | null> {
  const secret = getCurrentPinSigningSecret();
  if (!secret) return null;
  return signPinSessionToken(secret);
}

export async function hasValidPinSession(
  req?: Request | NextRequest
): Promise<boolean> {
  const secret = getCurrentPinSigningSecret();
  if (!secret) return false;

  let token: string | undefined;
  if (req && 'cookies' in req && typeof req.cookies?.get === 'function') {
    token = req.cookies.get(PIN_SESSION_COOKIE)?.value;
  } else if (req) {
    token = extractCookieValue(req.headers.get('cookie'), PIN_SESSION_COOKIE);
  } else {
    try {
      const store = await cookies();
      token = store.get(PIN_SESSION_COOKIE)?.value;
    } catch {
      return false;
    }
  }

  return verifyPinSessionToken(token, secret);
}

/**
 * Checks whether a browser or API request is authenticated via a valid PIN session cookie
 * or OAuth 2.1 Bearer token.
 */
export async function isAuthenticatedRequest(
  req: NextRequest
): Promise<boolean> {
  if (await hasValidPinSession(req)) {
    return true;
  }
  const { getAuthenticatedOwner } = await import('@/lib/auth/owner');
  const result = await getAuthenticatedOwner(req);
  return result.ok;
}
