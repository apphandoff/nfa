import { NextResponse, type NextRequest } from 'next/server';
import { getAuthenticatedOwner } from '@/lib/auth/owner';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/env';

/**
 * Returns non-secret Supabase Realtime connection details ONLY to the authenticated owner
 * at runtime, avoiding any NEXT_PUBLIC_* build-time bundle exposure.
 */
export async function GET(req: NextRequest) {
  const auth = await getAuthenticatedOwner(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const url = getSupabaseUrl();
  const publishableKey = getSupabasePublishableKey();
  if (!url || !publishableKey) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  return NextResponse.json(
    { url, publishableKey },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
