import type { NextRequest } from 'next/server';

export const PIN_COOKIE_NAME = 'nfa_pin_session';
export const PERSONAL_OWNER_ID = '00000000-0000-4000-8000-000000000000';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

const globalForPin = globalThis as unknown as {
  __nfaFallbackSecret?: string;
};

function getSigningSecret(): string {
  const configured =
    process.env.NFA_SESSION_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!globalForPin.__nfaFallbackSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    globalForPin.__nfaFallbackSecret = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }
  return globalForPin.__nfaFallbackSecret;
}

const DEFAULT_PIN_SALT = 'nfa:personal-pin:v1:';
const DEFAULT_PIN_DIGEST_HEX =
  '974d31dc711e3f47a5b8265cfcdd24fe711c866d41f3d58ddf34bf984122406b';

async function sha256Hex(message: string): Promise<string> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(message));
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

export async function verifySubmittedPin(submitted: string): Promise<boolean> {
  const envPin = process.env.NFA_PIN?.trim();
  if (envPin && /^\d{4}$/.test(envPin)) {
    return constantTimeEqual(submitted, envPin);
  }
  const digest = await sha256Hex(`${DEFAULT_PIN_SALT}${submitted}`);
  return constantTimeEqual(digest, DEFAULT_PIN_DIGEST_HEX);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

export async function createPinSessionToken(): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `nfa:v1:${exp}`;
  const sig = await hmacSha256Hex(getSigningSecret(), payload);
  return `${payload}.${sig}`;
}

export async function verifyPinSessionToken(
  token: string | undefined | null
): Promise<boolean> {
  if (!token || typeof token !== 'string') return false;
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0) return false;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload.startsWith('nfa:v1:') || !/^[0-9a-f]{64}$/.test(sig)) {
    return false;
  }

  const expStr = payload.slice('nfa:v1:'.length);
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expectedSig = await hmacSha256Hex(getSigningSecret(), payload);
  return constantTimeEqual(sig, expectedSig);
}

export function isRequestHttps(req: Request | NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  const origin = req.headers.get('origin');
  if (origin?.startsWith('https://')) return true;
  const referer = req.headers.get('referer');
  if (referer?.startsWith('https://')) return true;
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function verifySameOrigin(req: Request): boolean {
  const secFetchSite = req.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite === 'same-origin') return true;
  if (secFetchSite === 'cross-site') return false;

  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const candidates = [
      req.headers.get('x-forwarded-host')?.split(',')[0]?.trim(),
      req.headers.get('host')?.trim(),
    ].filter(Boolean) as string[];
    if (candidates.includes(originHost)) return true;

    const referer = req.headers.get('referer');
    if (referer && new URL(referer).host === originHost) return true;
    return false;
  } catch {
    return false;
  }
}

export function buildSessionCookieHeader(
  token: string,
  req: Request,
  clear = false
): string {
  const https = isRequestHttps(req);
  const maxAge = clear ? 0 : SESSION_TTL_SECONDS;
  const value = clear ? '' : token;
  const parts = [
    `${PIN_COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export async function isAuthenticatedRequest(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(PIN_COOKIE_NAME)?.value;
  return verifyPinSessionToken(token);
}
