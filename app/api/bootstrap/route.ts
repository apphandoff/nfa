import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest } from '@/lib/auth/pin';
import { fetchBootDataFromSupabase } from '@/lib/supabase/server-cache';

export async function GET(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const fresh = req.nextUrl.searchParams.get('fresh') === '1';
  const data = await fetchBootDataFromSupabase({ bypassCache: fresh });

  return NextResponse.json({
    tasks: data.tasks,
    canvases: data.canvases,
    settings: data.settings,
  });
}
