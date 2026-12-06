import { NextResponse, type NextRequest } from 'next/server';
import {
  buildPinSigningSecret,
  PIN_SESSION_COOKIE,
  verifyPinSessionToken,
} from '@/lib/auth/pin-core';
import {
  getAppPin,
  getSupabaseSecretKey,
  hasFullServerSupabaseConfig,
} from '@/lib/env';

async function hasValidPinCookieInProxy(request: NextRequest): Promise<boolean> {
  const secretKey = getSupabaseSecretKey() || getAppPin();
  if (!secretKey) return false;
  const token = request.cookies.get(PIN_SESSION_COOKIE)?.value;
  if (!token) return false;
  return verifyPinSessionToken(token, buildPinSigningSecret(secretKey));
}

/**
 * Next.js proxy/middleware PIN gate.
 * CRITICAL: Never redirects `/mcp` or `/.well-known/*` or `/api/*`.
 */
export async function updateSession(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  if (
    pathname === '/mcp' ||
    pathname.startsWith('/mcp/') ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/api/')
  ) {
    return NextResponse.next({ request });
  }

  const isWorkspacePath =
    pathname === '/' ||
    pathname === '/todo' ||
    pathname === '/flow' ||
    pathname.startsWith('/flow/') ||
    pathname === '/agenda' ||
    pathname.startsWith('/agenda/') ||
    pathname === '/settings';

  const isDevPreview =
    process.env.NODE_ENV === 'development' &&
    isWorkspacePath &&
    (searchParams.get('preview') === 'empty' ||
      searchParams.get('preview') === 'seeded');

  if (isDevPreview) {
    return NextResponse.next({ request });
  }

  const isPublicEntryPath =
    pathname === '/onboarding' ||
    pathname === '/login' ||
    pathname === '/oauth/consent';

  if (!hasFullServerSupabaseConfig() && !getAppPin()) {
    if (isPublicEntryPath) {
      return NextResponse.next({ request });
    }
    const onboardingUrl = request.nextUrl.clone();
    onboardingUrl.pathname = '/onboarding';
    onboardingUrl.search = '';
    return NextResponse.redirect(onboardingUrl);
  }

  const unlocked = await hasValidPinCookieInProxy(request);

  if (isPublicEntryPath) {
    if (unlocked && pathname === '/login' && !searchParams.get('next')) {
      const homeUrl = request.nextUrl.clone();
      homeUrl.pathname = '/flow';
      homeUrl.search = '';
      return NextResponse.redirect(homeUrl);
    }
    return NextResponse.next({ request });
  }

  if (!unlocked) {
    const loginUrl = request.nextUrl.clone();
    const nextTarget = `${pathname}${request.nextUrl.search}`;
    loginUrl.pathname = '/login';
    loginUrl.search = `?next=${encodeURIComponent(nextTarget)}`;
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next({ request });
}
