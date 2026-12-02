import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest, verifySameOrigin } from '@/lib/auth/pin';
import {
  createEmptyBoardSnapshot,
  isDocumentRecord,
  toBoardRecordRow,
  unwrapSnapshot,
} from '@/lib/canvas/records-adapter';
import { DEFAULT_TLDRAW_SCHEMA } from '@/lib/canvas/tldraw-types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { invalidateBoardCache, invalidateBootCache } from '@/lib/supabase/server-cache';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingRelation(err: { code?: string } | null): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703';
}

export async function GET(req: NextRequest) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ boards: [], localOnly: true });
  }

  const { data, error } = await supabase
    .from('boards')
    .select('id, name, position, created_at, updated_at')
    .order('position', { ascending: true });

  if (error && isMissingRelation(error)) {
    return NextResponse.json({ boards: [], localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to list boards' }, { status: 500 });
  }

  return NextResponse.json({ boards: data ?? [] });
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
  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 80)
      : 'untitled';
  const position =
    typeof body.position === 'number' && Number.isFinite(body.position)
      ? body.position
      : 1000;

  if (!id) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: true, localOnly: true });
  }

  const snapshot = unwrapSnapshot(body.snapshot) ?? createEmptyBoardSnapshot();
  const schema = snapshot.schema ?? DEFAULT_TLDRAW_SCHEMA;

  const { error } = await supabase.from('boards').insert({
    id,
    name,
    position,
    schema,
  });

  if (error && isMissingRelation(error)) {
    return NextResponse.json({ ok: true, localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to create board' }, { status: 500 });
  }

  // Insert initial tldraw document records into board_records
  const rows = Object.values(snapshot.store)
    .filter(isDocumentRecord)
    .map((rec) => toBoardRecordRow(id, rec));

  if (rows.length > 0) {
    await supabase
      .from('board_records')
      .upsert(rows, { onConflict: 'board_id,record_id' });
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

  if (Array.isArray(body.batch)) {
    const rows = body.batch.filter(
      (r): r is { id: string; position: number } =>
        Boolean(
          r &&
            typeof r === 'object' &&
            typeof (r as { id?: unknown }).id === 'string' &&
            UUID_RE.test((r as { id: string }).id) &&
            typeof (r as { position?: unknown }).position === 'number' &&
            Number.isFinite((r as { position: number }).position)
        )
    );

    const results = await Promise.all(
      rows.map((r) =>
        supabase.from('boards').update({ position: r.position }).eq('id', r.id)
      )
    );
    const failed = results.find((r) => r.error && !isMissingRelation(r.error));
    if (failed) {
      return NextResponse.json({ error: 'failed to reorder boards' }, { status: 500 });
    }
    invalidateBootCache();
    return NextResponse.json({ ok: true });
  }

  const id = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : null;
  if (!id) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if ('name' in body) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return NextResponse.json({ error: 'invalid name' }, { status: 400 });
    }
    patch.name = body.name.trim().slice(0, 80);
  }
  if ('position' in body) {
    if (typeof body.position !== 'number' || !Number.isFinite(body.position)) {
      return NextResponse.json({ error: 'invalid position' }, { status: 400 });
    }
    patch.position = body.position;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: true });
  }

  const { error } = await supabase.from('boards').update(patch).eq('id', id);
  if (error && isMissingRelation(error)) {
    return NextResponse.json({ ok: true, localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to update board' }, { status: 500 });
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

  const { error } = await supabase.from('boards').delete().eq('id', id);
  if (error && isMissingRelation(error)) {
    return NextResponse.json({ ok: true, localOnly: true });
  }
  if (error) {
    return NextResponse.json({ error: 'failed to delete board' }, { status: 500 });
  }

  invalidateBootCache();
  invalidateBoardCache(id);
  return NextResponse.json({ ok: true });
}
