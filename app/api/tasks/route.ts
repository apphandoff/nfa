import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest, verifySameOrigin } from '@/lib/auth/pin';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { invalidateBootCache } from '@/lib/supabase/server-cache';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STATUSES = new Set(['now', 'next', 'later', 'waiting']);
const VALID_MODES = new Set(['working', 'thinking']);

function isMissingTableOrColumn(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === '42703' ||
    err.code === 'PGRST205' ||
    err.code === 'PGRST204'
  );
}

export async function GET(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ tasks: [], localOnly: true });
  }

  const { searchParams } = req.nextUrl;
  const singleId = searchParams.get('id');

  if (singleId) {
    if (!UUID_RE.test(singleId)) {
      return NextResponse.json({ error: 'invalid id' }, { status: 400 });
    }
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, status, position, mode, completed_at, created_at, updated_at')
      .eq('id', singleId)
      .maybeSingle();

    if (error && isMissingTableOrColumn(error)) {
      const fallback = await supabase
        .from('tasks')
        .select('id, title, status, position, completed_at, created_at, updated_at')
        .eq('id', singleId)
        .maybeSingle();
      return NextResponse.json({
        task: fallback.data ? { ...fallback.data, mode: null } : null,
      });
    }
    if (error) {
      return NextResponse.json({ error: 'failed to fetch task' }, { status: 500 });
    }
    return NextResponse.json({ task: data ?? null });
  }

  const doneOffset = Math.max(0, Number.parseInt(searchParams.get('doneOffset') ?? '0', 10) || 0);
  const doneLimit = Math.min(50, Math.max(1, Number.parseInt(searchParams.get('doneLimit') ?? '20', 10) || 20));

  const { data, error } = await supabase
    .from('tasks')
    .select('id, title, status, position, mode, completed_at, created_at, updated_at')
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false })
    .range(doneOffset, doneOffset + doneLimit - 1);

  if (error && isMissingTableOrColumn(error)) {
    const fallback = await supabase
      .from('tasks')
      .select('id, title, status, position, completed_at, created_at, updated_at')
      .not('completed_at', 'is', null)
      .order('completed_at', { ascending: false })
      .range(doneOffset, doneOffset + doneLimit - 1);
    return NextResponse.json({
      tasks: (fallback.data ?? []).map((t) => ({ ...t, mode: null })),
    });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to fetch done tasks' }, { status: 500 });
  }

  return NextResponse.json({ tasks: data ?? [] });
}

export async function POST(req: NextRequest) {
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

  const id = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : null;
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 500) : '';
  const status = typeof body.status === 'string' && VALID_STATUSES.has(body.status) ? body.status : null;
  const position = typeof body.position === 'number' && Number.isFinite(body.position) ? body.position : null;
  const mode =
    body.mode === null || body.mode === undefined
      ? null
      : typeof body.mode === 'string' && VALID_MODES.has(body.mode)
        ? body.mode
        : undefined;

  if (!id || !title || !status || position === null || mode === undefined) {
    return NextResponse.json({ error: 'invalid task payload' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: true, localOnly: true });
  }

  const completed_at =
    typeof body.completed_at === 'string' ? body.completed_at : null;

  const { error } = await supabase.from('tasks').insert({
    id,
    title,
    status,
    position,
    mode,
    completed_at,
  });

  if (error && isMissingTableOrColumn(error)) {
    // Graceful fallback if `mode` column hasn't been migrated yet
    const retry = await supabase.from('tasks').insert({
      id,
      title,
      status,
      position,
      completed_at,
    });
    if (retry.error && isMissingTableOrColumn(retry.error)) {
      return NextResponse.json({ ok: true, localOnly: true });
    }
    if (retry.error) {
      return NextResponse.json({ ok: true, localOnly: true });
    }
    return NextResponse.json({ ok: true });
  }

  if (error) {
    // If user_id is still NOT NULL in an unmigrated 0001 DB, degrade cleanly to localOnly
    if (error.code === '23502') {
      return NextResponse.json({ ok: true, localOnly: true });
    }
    return NextResponse.json({ error: 'failed to create task' }, { status: 500 });
  }

  invalidateBootCache();
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: NextRequest) {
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

  // Batch position update
  if (Array.isArray(body.batch)) {
    const rows = body.batch.filter(
      (r): r is { id: string; position: number; status: string } =>
        Boolean(
          r &&
            typeof r === 'object' &&
            typeof (r as { id?: unknown }).id === 'string' &&
            UUID_RE.test((r as { id: string }).id) &&
            typeof (r as { position?: unknown }).position === 'number' &&
            Number.isFinite((r as { position: number }).position) &&
            typeof (r as { status?: unknown }).status === 'string' &&
            VALID_STATUSES.has((r as { status: string }).status)
        )
    );

    const results = await Promise.all(
      rows.map((r) =>
        supabase
          .from('tasks')
          .update({ position: r.position, status: r.status })
          .eq('id', r.id)
      )
    );
    const failed = results.find((r) => r.error && !isMissingTableOrColumn(r.error));
    if (failed) {
      return NextResponse.json({ error: 'failed to reorder tasks' }, { status: 500 });
    }
    invalidateBootCache();
    return NextResponse.json({ ok: true });
  }

  const id = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : null;
  if (!id) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if ('title' in body) {
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return NextResponse.json({ error: 'invalid title' }, { status: 400 });
    }
    patch.title = body.title.trim().slice(0, 500);
  }
  if ('status' in body) {
    if (typeof body.status !== 'string' || !VALID_STATUSES.has(body.status)) {
      return NextResponse.json({ error: 'invalid status' }, { status: 400 });
    }
    patch.status = body.status;
  }
  if ('position' in body) {
    if (typeof body.position !== 'number' || !Number.isFinite(body.position)) {
      return NextResponse.json({ error: 'invalid position' }, { status: 400 });
    }
    patch.position = body.position;
  }
  if ('completed_at' in body) {
    if (body.completed_at !== null && typeof body.completed_at !== 'string') {
      return NextResponse.json({ error: 'invalid completed_at' }, { status: 400 });
    }
    patch.completed_at = body.completed_at;
  }
  if ('mode' in body) {
    if (
      body.mode !== null &&
      (typeof body.mode !== 'string' || !VALID_MODES.has(body.mode))
    ) {
      return NextResponse.json({ error: 'invalid mode' }, { status: 400 });
    }
    patch.mode = body.mode;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: true });
  }

  const { error } = await supabase.from('tasks').update(patch).eq('id', id);
  if (error && isMissingTableOrColumn(error)) {
    if ('mode' in patch) {
      const rest = { ...patch };
      delete rest.mode;
      if (Object.keys(rest).length > 0) {
        await supabase.from('tasks').update(rest).eq('id', id);
      }
    }
    return NextResponse.json({ ok: true, localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to update task' }, { status: 500 });
  }

  invalidateBootCache();
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get('id');
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: true, localOnly: true });
  }

  const { error } = await supabase.from('tasks').delete().eq('id', id);
  if (error && isMissingTableOrColumn(error)) {
    return NextResponse.json({ ok: true, localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to delete task' }, { status: 500 });
  }

  invalidateBootCache();
  return NextResponse.json({ ok: true });
}
