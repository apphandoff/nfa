import { NextResponse, type NextRequest } from 'next/server';
import { verifySameOrigin } from '@/lib/auth/owner';
import {
  createPinSessionToken,
  getExpectedPinLength,
  hasValidPinSession,
  isPinConfigured,
  PIN_SESSION_COOKIE,
  PIN_SESSION_MAX_AGE,
  savePinToDatabase,
  verifyConfiguredPin,
} from '@/lib/auth/pin';
import { checkDatabaseHealth } from '@/lib/db/health';
import { hasAppPin, hasFullServerSupabaseConfig } from '@/lib/env';

function attachPinCookie(res: NextResponse, token: string) {
  res.cookies.set(PIN_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PIN_SESSION_MAX_AGE,
  });
}

export async function GET(req: NextRequest) {
  const configured = hasFullServerSupabaseConfig();
  const envPinManaged = hasAppPin();
  const [hasPin, unlocked, health] = await Promise.all([
    isPinConfigured(),
    hasValidPinSession(req),
    checkDatabaseHealth(),
  ]);

  return NextResponse.json(
    {
      configured,
      dbReady: health.ready,
      hasPin,
      unlocked,
      pinLength: getExpectedPinLength(),
      envPinManaged,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  let body: { action?: unknown; pin?: unknown };
  try {
    body = (await req.json()) as { action?: unknown; pin?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const action =
    body.action === 'setup' || body.action === 'change' ? body.action : 'verify';
  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

  if (!/^\d{4}$|^\d{6}$/.test(pin)) {
    return NextResponse.json(
      { error: 'Enter a 4-digit PIN.' },
      { status: 400 }
    );
  }

  if (action === 'setup' || action === 'change') {
    if (hasAppPin()) {
      return NextResponse.json(
        { error: 'PIN is managed by APP_PIN in your .env file.' },
        { status: 409 }
      );
    }
    if (action === 'change' && !(await hasValidPinSession(req))) {
      return NextResponse.json({ error: 'Unlock required.' }, { status: 401 });
    }
    const saved = await savePinToDatabase(pin);
    if (!saved.ok) {
      return NextResponse.json({ error: saved.error }, { status: 500 });
    }
    const token = await createPinSessionToken();
    const res = NextResponse.json({ ok: true });
    if (token) attachPinCookie(res, token);
    return res;
  }

  const configured = await isPinConfigured();
  if (!configured) {
    return NextResponse.json(
      { error: 'Add APP_PIN in .env to unlock nfa.', needsSetup: true },
      { status: 409 }
    );
  }

  const valid = await verifyConfiguredPin(pin);
  if (!valid) {
    return NextResponse.json({ error: 'Incorrect PIN.' }, { status: 401 });
  }

  const token = await createPinSessionToken();
  if (!token) {
    return NextResponse.json(
      { error: 'Could not create PIN session.' },
      { status: 500 }
    );
  }

  const res = NextResponse.json({ ok: true });
  attachPinCookie(res, token);
  return res;
}
