import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest, verifySameOrigin } from '@/lib/auth/pin';
import { isDocumentRecord, unwrapSnapshot } from '@/lib/canvas/records-adapter';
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

function parseRecordsMap(raw: unknown): Record<string, TLRecord> {
  const store: Record<string, TLRecord> = {};
  if (!raw || typeof raw !== 'object') return store;
  for (const val of Object.values(raw as Record<string, unknown>)) {
    if (isDocumentRecord(val)) {
      store[val.id] = val;
    }
  }
  return store;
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

  const { data, error } = await supabase
    .from('boards')
    .select('id, schema, records, updated_at')
    .eq('id', id)
    .maybeSingle();

  if (isMissingRelation(error)) {
    return NextResponse.json({ snapshot: null, updated_at: null, localOnly: true });
  }

  if (error) {
    return NextResponse.json({ error: 'failed to load board records' }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ snapshot: null, updated_at: null });
  }

  const store = parseRecordsMap(data.records);
  const schema =
    data.schema && typeof data.schema === 'object'
      ? (data.schema as TLSchemaSerialized)
      : DEFAULT_TLDRAW_SCHEMA;

  const snapshot = Object.keys(store).length > 0 ? { store, schema } : null;
  const updatedAt = (data.updated_at as string | null) ?? null;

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

  // Case 1: Full snapshot sync
  if ('snapshot' in body && body.snapshot) {
    const snap = unwrapSnapshot(body.snapshot);
    if (!snap) {
      return NextResponse.json({ error: 'invalid snapshot' }, { status: 400 });
    }

    const records: Record<string, TLRecord> = {};
    for (const rec of Object.values(snap.store)) {
      if (isDocumentRecord(rec)) {
        records[rec.id] = rec;
      }
    }

    const { error } = await supabase
      .from('boards')
      .update({ schema: snap.schema, records, updated_at: nowIso })
      .eq('id', id);

    if (error && isMissingRelation(error)) {
      return NextResponse.json({ ok: true, localOnly: true, updated_at: nowIso });
    }
    if (error) {
      return NextResponse.json({ error: 'failed to save snapshot' }, { status: 500 });
    }

    setCachedBoardSnapshot(id, snap, nowIso);
    return NextResponse.json({ ok: true, updated_at: nowIso });
  }

  // Case 2: Incremental diff merged into boards.records
  const added = Array.isArray(body.added) ? body.added.filter(isDocumentRecord) : [];
  const updated = Array.isArray(body.updated)
    ? body.updated.filter(isDocumentRecord)
    : [];
  const removed = Array.isArray(body.removed)
    ? body.removed.filter((rid): rid is string => typeof rid === 'string' && rid.length > 0)
    : [];

  const { data: currentRow, error: fetchErr } = await supabase
    .from('boards')
    .select('records, schema')
    .eq('id', id)
    .maybeSingle();

  if (isMissingRelation(fetchErr)) {
    return NextResponse.json({ ok: true, localOnly: true, updated_at: nowIso });
  }
  if (fetchErr) {
    return NextResponse.json({ error: 'failed to load board' }, { status: 500 });
  }

  const nextRecords = parseRecordsMap(currentRow?.records);
  for (const rec of [...added, ...updated]) {
    nextRecords[rec.id] = rec;
  }
  for (const rid of removed) {
    delete nextRecords[rid];
  }

  const boardPatch: Record<string, unknown> = {
    records: nextRecords,
    updated_at: nowIso,
  };
  if (body.schema && typeof body.schema === 'object') {
    boardPatch.schema = body.schema;
  }

  const { error: saveErr } = await supabase
    .from('boards')
    .update(boardPatch)
    .eq('id', id);

  if (saveErr && !isMissingRelation(saveErr)) {
    return NextResponse.json({ error: 'failed to save records' }, { status: 500 });
  }

  invalidateBoardCache(id);
  return NextResponse.json({ ok: true, updated_at: nowIso });
}
