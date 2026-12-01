import { NextResponse } from 'next/server';
import { buildSessionCookieHeader, verifySameOrigin } from '@/lib/auth/pin';

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }

  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildSessionCookieHeader('', req, true));
  return res;
}
