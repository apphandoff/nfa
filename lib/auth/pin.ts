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

export function getExpectedPinLength(): 4 | 6 {
  return getAppPin().length === 6 ? 6 : 4;
}

/**
 * Optional fallback: reads a PBKDF2 PIN hash from `app_state` (key = 'pin')
 * when APP_PIN is not set in `.env`.
 */
export async function getStoredPinHash(): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  try {
    const { data, error } = await admin
      .from('app_state')
      .select('value')
      .eq('key', 'pin')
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

export async function savePinToDatabase(
  pin: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const clean = pin.trim();
  if (!/^\d{4}$|^\d{6}$/.test(clean)) {
    return { ok: false, error: 'PIN must be 4 or 6 digits.' };
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      ok: false,
      error: 'Configure your Supabase environment variables first.',
    };
  }
  const hash = await hashPinForStorage(clean);
  const now = new Date().toISOString();
  const { error } = await admin.from('app_state').upsert(
    {
      key: 'pin',
      value: { hash, updatedAt: now },
      updated_at: now,
    },
    { onConflict: 'key' }
  );
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * Verifies a candidate PIN. `APP_PIN` from `.env` is always primary;
 * falls back to `app_state.pin` if `APP_PIN` is not set.
 */
export async function verifyConfiguredPin(candidate: string): Promise<boolean> {
  const clean = candidate.trim();
  if (!clean) return false;

  const envPin = getAppPin();
  if (envPin) {
    return verifyPinValue(clean, envPin);
  }

  const storedHash = await getStoredPinHash();
  if (storedHash) {
    return verifyStoredPinHash(clean, storedHash);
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

export async function isAuthenticatedRequest(
  req: NextRequest
): Promise<boolean> {
  return hasValidPinSession(req);
}
