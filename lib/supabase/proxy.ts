import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest } from '@/lib/auth/pin';

export async function updateSession(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // API routes enforce authentication directly with JSON 401 responses.
  if (pathname.startsWith('/api/')) {
    return NextResponse.next({ request });
  }

  // Strictly development-only preview harness for visual/Playwright QA.
  const isWorkspacePath =
    pathname === '/' ||
    pathname === '/todo' ||
    pathname === '/flow' ||
    pathname.startsWith('/flow/') ||
    pathname === '/agenda' ||
    pathname.startsWith('/agenda/');

  const isDevPreview =
    process.env.NODE_ENV === 'development' &&
    isWorkspacePath &&
    (searchParams.get('preview') === 'empty' ||
      searchParams.get('preview') === 'seeded');

  if (isDevPreview) {
    return NextResponse.next({ request });
  }

  const authed = await isAuthenticatedRequest(request);

  if (!authed && pathname !== '/login') {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    return NextResponse.redirect(loginUrl);
  }

  if (authed && pathname === '/login') {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/todo';
    homeUrl.search = '';
    return NextResponse.redirect(homeUrl);
  }

  return NextResponse.next({ request });
}
