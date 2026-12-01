import { NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  constantTimeEqual,
  createPinSessionToken,
  getExpectedPin,
  verifySameOrigin,
} from '@/lib/auth/pin';

const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 15;
const attempts = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]?.trim() || 'unknown';
  return req.headers.get('x-real-ip') || 'unknown';
}

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }

  const ip = getClientIp(req);
  const now = Date.now();
  const record = attempts.get(ip);
  if (record && record.resetAt > now && record.count >= MAX_ATTEMPTS) {
    return NextResponse.json({ error: 'too many attempts' }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid request' }, { status: 400 });
  }

  const pin =
    typeof (body as { pin?: unknown })?.pin === 'string'
      ? (body as { pin: string }).pin.trim()
      : '';

  if (!/^\d{4}$/.test(pin)) {
    return NextResponse.json({ error: 'wrong pin' }, { status: 401 });
  }

  const expected = getExpectedPin();
  if (!constantTimeEqual(pin, expected)) {
    const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
    attempts.set(ip, {
      count: nextCount,
      resetAt: record && record.resetAt > now ? record.resetAt : now + RATE_WINDOW_MS,
    });
    return NextResponse.json({ error: 'wrong pin' }, { status: 401 });
  }

  attempts.delete(ip);
  const token = await createPinSessionToken();
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req, false));
  return res;
}
