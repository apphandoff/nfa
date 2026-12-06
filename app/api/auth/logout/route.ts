import { NextResponse } from 'next/server';
import { verifySameOrigin } from '@/lib/auth/owner';
import { PIN_SESSION_COOKIE } from '@/lib/auth/pin-core';

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(PIN_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
