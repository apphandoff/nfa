export const PIN_SESSION_COOKIE = 'nfa_pin_session';
export const PIN_SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function randomHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export async function sha256Bytes(value: string): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return new Uint8Array(buf);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return toHex(new Uint8Array(sig));
}

/**
 * Constant-time PIN verification via SHA-256 digest comparison.
 * Always returns false if either value is empty.
 */
export async function verifyPinValue(
  candidate: string,
  expectedPin: string
): Promise<boolean> {
  const cleanCandidate = candidate.trim();
  const cleanExpected = expectedPin.trim();
  if (!cleanCandidate || !cleanExpected) return false;
  const [a, b] = await Promise.all([
    sha256Bytes(cleanCandidate),
    sha256Bytes(cleanExpected),
  ]);
  return timingSafeEqualBytes(a, b);
}

/**
 * Hashes a 4-digit (or arbitrary) PIN with a random salt + PBKDF2-SHA256 for storage in app_meta.
 * Format: `pbkdf2$<saltHex>$<derivedHex>`
 */
export async function hashPinForStorage(pin: string): Promise<string> {
  const clean = pin.trim();
  const saltHex = randomHex(16);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(clean),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(saltHex),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${saltHex}$${toHex(new Uint8Array(bits))}`;
}

/**
 * Verifies a candidate PIN against a stored `pbkdf2$<salt>$<hash>` record in constant time.
 */
export async function verifyStoredPinHash(
  candidate: string,
  stored: string
): Promise<boolean> {
  const clean = candidate.trim();
  if (!clean || !stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const [, saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex) return false;

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(clean),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(saltHex),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const actualHex = toHex(new Uint8Array(bits));
  return timingSafeEqualBytes(
    encoder.encode(actualHex),
    encoder.encode(expectedHex)
  );
}

/**
 * Derives the session cookie HMAC signing secret from SUPABASE_SECRET_KEY (and optional APP_PIN).
 * Works identically in Node.js and Edge proxy without requiring a DB round-trip per navigation.
 */
export function buildPinSigningSecret(serverSecret: string): string {
  return `nfa-pin-session-v2:${serverSecret}`;
}

export async function signPinSessionToken(
  signingSecret: string,
  issuedAtSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const exp = issuedAtSec + PIN_SESSION_MAX_AGE;
  const payload = `v2.${issuedAtSec}.${exp}`;
  const sig = await hmacSha256Hex(signingSecret, payload);
  return `${payload}.${sig}`;
}

export async function verifyPinSessionToken(
  token: string | null | undefined,
  signingSecret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  if (!token || !signingSecret) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [version, iatStr, expStr, providedSig] = parts;
  if ((version !== 'v2' && version !== 'v1') || !providedSig) return false;

  const iat = Number(iatStr);
  const exp = Number(expStr);
  if (!Number.isFinite(iat) || !Number.isFinite(exp)) return false;
  if (exp <= nowSec || iat > nowSec + 300) return false;

  const expectedSig = await hmacSha256Hex(
    signingSecret,
    `${version}.${iatStr}.${expStr}`
  );
  return timingSafeEqualBytes(
    encoder.encode(providedSig),
    encoder.encode(expectedSig)
  );
}

export function extractCookieValue(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | undefined {
  if (!cookieHeader) return undefined;
  const prefix = `${cookieName}=`;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return undefined;
}
