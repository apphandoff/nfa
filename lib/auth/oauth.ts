import { hmacSha256Hex, sha256Bytes, timingSafeEqualBytes } from '@/lib/auth/pin-core';
import { getSupabaseSecretKey } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

const encoder = new TextEncoder();

export const ACCESS_TOKEN_TTL_SEC = 60 * 60; // 1 hour
export const REFRESH_TOKEN_TTL_SEC = 60 * 60 * 24 * 30; // 30 days
export const AUTH_CODE_TTL_SEC = 60 * 5; // 5 minutes

export interface OAuthClientRecord {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
}

export interface OAuthCodeRecord {
  code: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  scope: string;
  resource: string | null;
  expires_at: string;
  used_at: string | null;
}

export interface VerifiedOAuthToken {
  kind: 'access' | 'refresh';
  sub: string;
  clientId: string;
  scope: string;
  resource?: string;
  iat: number;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): string {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return atob(padded + '='.repeat(padLen));
}

function randomToken(bytesLen = 24): string {
  const buf = new Uint8Array(bytesLen);
  crypto.getRandomValues(buf);
  return toBase64Url(buf);
}

/**
 * Validates OAuth 2.1 redirect URIs (allows https:// or loopback http://localhost / 127.0.0.1).
 */
export function isValidRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Computes PKCE S256 challenge: BASE64URL(SHA256(verifier)).
 */
export async function computePkceS256Challenge(verifier: string): Promise<string> {
  const digest = await sha256Bytes(verifier);
  return toBase64Url(digest);
}

export async function verifyPkceS256(
  verifier: string,
  expectedChallenge: string
): Promise<boolean> {
  if (!verifier || !expectedChallenge) return false;
  const computed = await computePkceS256Challenge(verifier);
  return timingSafeEqualBytes(
    encoder.encode(computed),
    encoder.encode(expectedChallenge)
  );
}

function getOAuthSigningSecret(overrideSecret?: string): string {
  const secret = (overrideSecret ?? getSupabaseSecretKey()).trim();
  if (!secret) {
    throw new Error('SUPABASE_SECRET_KEY is required to sign OAuth tokens.');
  }
  return `nfa-oauth21-v1:${secret}`;
}

export async function signOAuthToken(
  payload: Omit<VerifiedOAuthToken, 'iat' | 'exp'>,
  options?: { secret?: string; nowSec?: number; ttlSec?: number }
): Promise<string> {
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const ttl =
    options?.ttlSec ??
    (payload.kind === 'refresh' ? REFRESH_TOKEN_TTL_SEC : ACCESS_TOKEN_TTL_SEC);
  const full: VerifiedOAuthToken = {
    ...payload,
    iat: nowSec,
    exp: nowSec + ttl,
  };
  const encoded = toBase64Url(encoder.encode(JSON.stringify(full)));
  const sig = await hmacSha256Hex(getOAuthSigningSecret(options?.secret), encoded);
  return `nfa_${payload.kind === 'refresh' ? 'rt' : 'at'}.${encoded}.${sig}`;
}

export async function verifyOAuthToken(
  token: string | null | undefined,
  expectedKind: 'access' | 'refresh',
  options?: { secret?: string; nowSec?: number }
): Promise<VerifiedOAuthToken | null> {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [prefix, encoded, providedSig] = parts;
  const expectedPrefix = expectedKind === 'refresh' ? 'nfa_rt' : 'nfa_at';
  if (prefix !== expectedPrefix || !encoded || !providedSig) return null;

  let secret: string;
  try {
    secret = getOAuthSigningSecret(options?.secret);
  } catch {
    return null;
  }

  const expectedSig = await hmacSha256Hex(secret, encoded);
  if (
    !timingSafeEqualBytes(
      encoder.encode(providedSig),
      encoder.encode(expectedSig)
    )
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as Partial<VerifiedOAuthToken>;
    const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
    if (
      parsed.kind !== expectedKind ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.clientId !== 'string' ||
      typeof parsed.scope !== 'string' ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowSec
    ) {
      return null;
    }
    return parsed as VerifiedOAuthToken;
  } catch {
    return null;
  }
}

export async function registerOAuthClient(params: {
  clientName?: string;
  redirectUris: string[];
}): Promise<
  | { ok: true; client: OAuthClientRecord }
  | { ok: false; error: string }
> {
  const validUris = params.redirectUris
    .map((u) => u.trim())
    .filter((u) => isValidRedirectUri(u));

  if (validUris.length === 0) {
    return {
      ok: false,
      error: 'At least one valid https:// or localhost redirect_uri is required.',
    };
  }

  const clientName =
    (params.clientName ?? '').trim().slice(0, 120) || 'MCP Client';
  const clientId = `nfa_client_${randomToken(12)}`;

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, error: 'Supabase is not configured.' };
  }

  const { error } = await admin.from('oauth_clients').insert({
    client_id: clientId,
    client_name: clientName,
    redirect_uris: validUris,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    client: {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: validUris,
    },
  };
}

export async function getOAuthClient(
  clientId: string
): Promise<OAuthClientRecord | null> {
  const admin = getSupabaseAdmin();
  if (!admin || !clientId) return null;
  const { data, error } = await admin
    .from('oauth_clients')
    .select('client_id, client_name, redirect_uris')
    .eq('client_id', clientId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    client_id: String(data.client_id),
    client_name: String(data.client_name || 'MCP Client'),
    redirect_uris: Array.isArray(data.redirect_uris)
      ? data.redirect_uris.map(String)
      : [],
  };
}

export async function createOAuthAuthorizationCode(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod?: string;
  scope?: string;
  resource?: string | null;
}): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: 'Supabase is not configured.' };

  const code = `nfa_code_${randomToken(24)}`;
  const expiresAt = new Date(Date.now() + AUTH_CODE_TTL_SEC * 1000).toISOString();

  const { error } = await admin.from('oauth_codes').insert({
    code,
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code_challenge: params.codeChallenge,
    code_challenge_method: params.codeChallengeMethod || 'S256',
    scope: params.scope || 'mcp',
    resource: params.resource ?? null,
    expires_at: expiresAt,
  });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, code };
}

export async function consumeOAuthAuthorizationCode(params: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<
  | { ok: true; record: OAuthCodeRecord }
  | { ok: false; error: string; errorCode: string }
> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, errorCode: 'server_error', error: 'Supabase is not configured.' };
  }

  const { data, error } = await admin
    .from('oauth_codes')
    .select('*')
    .eq('code', params.code)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'Authorization code is invalid or expired.',
    };
  }

  const record = data as unknown as OAuthCodeRecord;
  if (record.used_at) {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'Authorization code has already been used.',
    };
  }

  if (new Date(record.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'Authorization code has expired.',
    };
  }

  if (record.client_id !== params.clientId || record.redirect_uri !== params.redirectUri) {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'Client ID or redirect URI mismatch.',
    };
  }

  if (record.code_challenge_method !== 'S256') {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'Unsupported PKCE challenge method.',
    };
  }

  const pkceValid = await verifyPkceS256(
    params.codeVerifier,
    record.code_challenge
  );
  if (!pkceValid) {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'PKCE code_verifier verification failed.',
    };
  }

  // Atomically mark the code as used (single-use)
  const { error: updateErr } = await admin
    .from('oauth_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('code', params.code)
    .is('used_at', null);

  if (updateErr) {
    return {
      ok: false,
      errorCode: 'invalid_grant',
      error: 'Authorization code could not be redeemed.',
    };
  }

  return { ok: true, record };
}
