import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest, verifySameOrigin } from '@/lib/auth/pin';
import {
  isDocumentRecord,
  toBoardRecordRow,
  unwrapSnapshot,
} from '@/lib/canvas/records-adapter';
import {
  DEFAULT_TLDRAW_SCHEMA,
  type TLRecord,
  type TLSchemaSerialized,
} from '@/lib/canvas/tldraw-types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  getCachedBoardSnapshot,
  invalidateBoardCache,
  setCachedBoardSnapshot,
} from '@/lib/supabase/server-cache';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingRelation(err: { code?: string } | null): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703';
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid board id' }, { status: 400 });
  }

  const fresh = req.nextUrl.searchParams.get('fresh') === '1';
  if (!fresh) {
    const cached = getCachedBoardSnapshot(id);
    if (cached) {
      return NextResponse.json({
        snapshot: cached.snapshot,
        updated_at: cached.updatedAt,
      });
    }
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ snapshot: null, updated_at: null, localOnly: true });
  }

  const [boardRes, recordsRes] = await Promise.all([
    supabase
      .from('boards')
      .select('id, schema, updated_at')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('board_records')
      .select('record_id, data')
      .eq('board_id', id),
  ]);

  if (isMissingRelation(boardRes.error) || isMissingRelation(recordsRes.error)) {
    return NextResponse.json({ snapshot: null, updated_at: null, localOnly: true });
  }

  if (boardRes.error || recordsRes.error) {
    return NextResponse.json({ error: 'failed to load board records' }, { status: 500 });
  }

  if (!boardRes.data) {
    return NextResponse.json({ snapshot: null, updated_at: null });
  }

  const store: Record<string, TLRecord> = {};
  for (const row of recordsRes.data ?? []) {
    const rec = row.data as unknown;
    if (isDocumentRecord(rec)) {
      store[rec.id] = rec;
    }
  }

  const schema =
    boardRes.data.schema && typeof boardRes.data.schema === 'object'
      ? (boardRes.data.schema as TLSchemaSerialized)
      : DEFAULT_TLDRAW_SCHEMA;

  const snapshot =
    Object.keys(store).length > 0 ? { store, schema } : null;
  const updatedAt = (boardRes.data.updated_at as string | null) ?? null;

  setCachedBoardSnapshot(id, snapshot, updatedAt);

  return NextResponse.json({
    snapshot,
    updated_at: updatedAt,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }
  if (!(await isAuthenticatedRequest(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid board id' }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({
      ok: true,
      localOnly: true,
      updated_at: new Date().toISOString(),
    });
  }

  const nowIso = new Date().toISOString();

  // Case 1: Full snapshot sync (e.g., offline recovery or duplicate)
  if ('snapshot' in body && body.snapshot) {
    const snap = unwrapSnapshot(body.snapshot);
    if (!snap) {
      return NextResponse.json({ error: 'invalid snapshot' }, { status: 400 });
    }

    const docs = Object.values(snap.store).filter(isDocumentRecord);
    const keepIds = new Set(docs.map((r) => r.id));

    // Fetch existing record_ids to prune removed ones cleanly
    const existingRes = await supabase
      .from('board_records')
      .select('record_id')
      .eq('board_id', id);

    if (isMissingRelation(existingRes.error)) {
      return NextResponse.json({ ok: true, localOnly: true, updated_at: nowIso });
    }

    const staleIds = (existingRes.data ?? [])
      .map((r) => r.record_id as string)
      .filter((rid) => !keepIds.has(rid));

    if (staleIds.length > 0) {
      await supabase
        .from('board_records')
        .delete()
        .eq('board_id', id)
        .in('record_id', staleIds);
    }

    if (docs.length > 0) {
      const rows = docs.map((rec) => toBoardRecordRow(id, rec));
      const { error: upsertErr } = await supabase
        .from('board_records')
        .upsert(rows, { onConflict: 'board_id,record_id' });
      if (upsertErr && isMissingRelation(upsertErr)) {
        return NextResponse.json({ ok: true, localOnly: true, updated_at: nowIso });
      }
      if (upsertErr) {
        return NextResponse.json({ error: 'failed to save snapshot' }, { status: 500 });
      }
    }

    await supabase
      .from('boards')
      .update({ schema: snap.schema, updated_at: nowIso })
      .eq('id', id);

    setCachedBoardSnapshot(id, snap, nowIso);
    return NextResponse.json({ ok: true, updated_at: nowIso });
  }

  // Case 2: Incremental record diff (`added`, `updated`, `removed`, `schema`)
  const added = Array.isArray(body.added) ? body.added.filter(isDocumentRecord) : [];
  const updated = Array.isArray(body.updated)
    ? body.updated.filter(isDocumentRecord)
    : [];
  const removed = Array.isArray(body.removed)
    ? body.removed.filter((rid): rid is string => typeof rid === 'string' && rid.length > 0)
    : [];

  const toUpsert = [...added, ...updated].map((rec) => toBoardRecordRow(id, rec));

  if (toUpsert.length > 0) {
    const { error } = await supabase
      .from('board_records')
      .upsert(toUpsert, { onConflict: 'board_id,record_id' });
    if (error && isMissingRelation(error)) {
      return NextResponse.json({ ok: true, localOnly: true, updated_at: nowIso });
    }
    if (error) {
      return NextResponse.json({ error: 'failed to upsert records' }, { status: 500 });
    }
  }

  if (removed.length > 0) {
    const { error } = await supabase
      .from('board_records')
      .delete()
      .eq('board_id', id)
      .in('record_id', removed);
    if (error && !isMissingRelation(error)) {
      return NextResponse.json({ error: 'failed to remove records' }, { status: 500 });
    }
  }

  const boardPatch: Record<string, unknown> = { updated_at: nowIso };
  if (body.schema && typeof body.schema === 'object') {
    boardPatch.schema = body.schema;
  }
  await supabase.from('boards').update(boardPatch).eq('id', id);

  invalidateBoardCache(id);
  return NextResponse.json({ ok: true, updated_at: nowIso });
}
