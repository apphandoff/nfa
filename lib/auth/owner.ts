import type { NextRequest } from 'next/server';
import { verifyOAuthToken } from '@/lib/auth/oauth';
import { hasValidPinSession } from '@/lib/auth/pin';
import { hasFullServerSupabaseConfig } from '@/lib/env';

export interface AuthenticatedOwner {
  id: string;
  email: string;
}

export type OwnerAuthResult =
  | { ok: true; user: AuthenticatedOwner; method: 'bearer' | 'pin' }
  | {
      ok: false;
      status: 401 | 403 | 503;
      reason: 'unauthenticated' | 'not_owner' | 'unconfigured';
      message: string;
    };

/**
 * Pure case-insensitive email match helper (kept exported for backwards compatibility/tests).
 */
export function isOwnerEmailMatch(
  candidateEmail: string | null | undefined,
  configuredOwnerEmail: string | null | undefined
): boolean {
  const cleanCandidate = (candidateEmail ?? '').trim().toLowerCase();
  const cleanOwner = (configuredOwnerEmail ?? '').trim().toLowerCase();
  if (!cleanCandidate || !cleanOwner) return false;
  return cleanCandidate === cleanOwner;
}

/**
 * Dynamically derives the public origin of the current request without any hardcoded domains.
 */
export function getOriginFromRequest(req: Request | NextRequest): string {
  const forwardedProto = req.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim();
  const forwardedHost = req.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim();
  const host = forwardedHost || req.headers.get('host')?.trim();
  if (host) {
    const proto =
      forwardedProto ||
      (host.startsWith('localhost') || host.startsWith('127.0.0.1')
        ? 'http'
        : 'https');
    return `${proto}://${host}`;
  }
  try {
    return new URL(req.url).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

/**
 * Verifies same-origin for cookie-authenticated browser mutations (CSRF protection).
 * Bearer-authenticated requests are exempt from browser CSRF checks.
 */
export function verifySameOrigin(req: Request): boolean {
  const authHeader = req.headers.get('authorization');
  if (authHeader && /^Bearer\s+\S+/i.test(authHeader)) {
    return true;
  }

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

/**
 * Verifies a self-contained nfa OAuth 2.1 Bearer access token.
 */
export async function verifyOwnerBearerToken(
  token: string
): Promise<OwnerAuthResult> {
  if (!hasFullServerSupabaseConfig()) {
    return {
      ok: false,
      status: 503,
      reason: 'unconfigured',
      message: 'Supabase environment variables must be configured.',
    };
  }

  const verified = await verifyOAuthToken(token, 'access');
  if (!verified) {
    return {
      ok: false,
      status: 401,
      reason: 'unauthenticated',
      message: 'Invalid or expired access token.',
    };
  }

  return {
    ok: true,
    method: 'bearer',
    user: { id: verified.sub, email: 'owner' },
  };
}

/**
 * Verifies the current request via OAuth 2.1 Bearer token (for MCP) OR signed PIN session cookie (for web app).
 */
export async function getAuthenticatedOwner(
  req?: Request | NextRequest,
  options?: { allowPinSession?: boolean }
): Promise<OwnerAuthResult> {
  const authHeader = req?.headers.get('authorization')?.trim() ?? '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return {
        ok: false,
        status: 401,
        reason: 'unauthenticated',
        message: 'Missing bearer token.',
      };
    }
    return verifyOwnerBearerToken(token);
  }

  if (options?.allowPinSession !== false && (await hasValidPinSession(req))) {
    return {
      ok: true,
      method: 'pin',
      user: {
        id: 'owner',
        email: 'owner',
      },
    };
  }

  if (!hasFullServerSupabaseConfig()) {
    return {
      ok: false,
      status: 503,
      reason: 'unconfigured',
      message:
        'Set SUPABASE_PROJECT_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in .env.',
    };
  }

  return {
    ok: false,
    status: 401,
    reason: 'unauthenticated',
    message: 'PIN unlock required.',
  };
}

/**
 * Builds the RFC 9728 WWW-Authenticate header for 401 MCP responses.
 */
export function buildMcpWwwAuthenticate(origin: string): string {
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
}
