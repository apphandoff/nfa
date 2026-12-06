import { NextResponse, type NextRequest } from 'next/server';
import { verifySameOrigin } from '@/lib/auth/owner';
import { hasValidPinSession } from '@/lib/auth/pin';
import { markOnboardingCompleted } from '@/lib/db/health';

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }

  const unlocked = await hasValidPinSession(req);
  if (!unlocked) {
    return NextResponse.json({ error: 'PIN unlock required.' }, { status: 401 });
  }

  await markOnboardingCompleted();
  return NextResponse.json({ ok: true });
}
