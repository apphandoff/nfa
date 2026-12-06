import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest, verifySameOrigin } from '@/lib/auth/pin';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { invalidateBootCache } from '@/lib/supabase/server-cache';
import {
  clampTasksWidth,
  DEFAULT_USER_SETTINGS,
  type UserSettingsData,
} from '@/lib/types';

function isMissingRelation(err: { code?: string } | null): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205';
}

export async function GET(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ settings: DEFAULT_USER_SETTINGS, localOnly: true });
  }

  const { data, error } = await supabase
    .from('app_state')
    .select('value')
    .eq('key', 'settings')
    .maybeSingle();

  if (error && isMissingRelation(error)) {
    return NextResponse.json({ settings: DEFAULT_USER_SETTINGS, localOnly: true });
  }

  const remote = (data?.value as Partial<UserSettingsData> | null) ?? {};
  return NextResponse.json({
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...remote,
      tasksWidth: clampTasksWidth(remote.tasksWidth ?? DEFAULT_USER_SETTINGS.tasksWidth),
    },
  });
}

export async function PUT(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: true, localOnly: true });
  }

  const theme =
    body.theme === 'auto' || body.theme === 'space' || body.theme === 'paper'
      ? body.theme
      : DEFAULT_USER_SETTINGS.theme;
  const lastView =
    body.lastView === 'tasks' || body.lastView === 'agenda'
      ? body.lastView
      : DEFAULT_USER_SETTINGS.lastView;
  const lastCanvasId =
    typeof body.lastCanvasId === 'string' ? body.lastCanvasId : null;
  const sidebarCollapsed = Boolean(body.sidebarCollapsed);
  const tasksWidth = clampTasksWidth(body.tasksWidth);

  const payload: UserSettingsData = {
    theme,
    lastView,
    lastCanvasId,
    sidebarCollapsed,
    tasksWidth,
  };

  const { error } = await supabase.from('app_state').upsert(
    {
      key: 'settings',
      value: payload,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );

  if (error && isMissingRelation(error)) {
    return NextResponse.json({ ok: true, localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to save settings' }, { status: 500 });
  }

  invalidateBootCache();
  return NextResponse.json({ ok: true });
}
