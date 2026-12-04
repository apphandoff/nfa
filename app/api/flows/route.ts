import { NextResponse, type NextRequest } from 'next/server';
import { isAuthenticatedRequest, verifySameOrigin } from '@/lib/auth/pin';
import {
  collectAccounts,
  migrateFlowProject,
  toMinimalCardJson,
} from '@/lib/flow/engine';
import type { FlowProject } from '@/lib/flow/types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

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
    return NextResponse.json({ flows: null, accounts: null, localOnly: true });
  }

  // Try dedicated `public.flows` table first
  const [flowsRes, metaRes] = await Promise.all([
    supabase
      .from('flows')
      .select('id, name, slug, cards, edges, viewport, created_at, updated_at')
      .order('position', { ascending: true }),
    supabase
      .from('personal_settings')
      .select('data')
      .eq('key', 'flows_meta')
      .maybeSingle(),
  ]);

  if (!flowsRes.error && Array.isArray(flowsRes.data)) {
    const flows: FlowProject[] = flowsRes.data
      .map((row) =>
        migrateFlowProject({
          id: row.id,
          name: row.name,
          slug: row.slug,
          cards: row.cards,
          edges: row.edges,
          viewport: row.viewport,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })
      )
      .filter((f): f is FlowProject => f !== null);

    const meta = (metaRes.data?.data as { accounts?: string[]; activeFlowId?: string } | null) ?? {};
    const accounts = collectAccounts(flows, Array.isArray(meta.accounts) ? meta.accounts : []);

    return NextResponse.json({
      flows: flows.length > 0 ? flows : null,
      accounts,
      activeFlowId: meta.activeFlowId ?? null,
    });
  }

  // Fallback to `personal_settings` key = 'flows' if 0003_flows.sql isn't applied yet
  if (flowsRes.error && isMissingRelation(flowsRes.error)) {
    const fallback = await supabase
      .from('personal_settings')
      .select('data')
      .eq('key', 'flows')
      .maybeSingle();

    if (fallback.error && isMissingRelation(fallback.error)) {
      return NextResponse.json({ flows: null, accounts: null, localOnly: true });
    }

    const raw = (fallback.data?.data as {
      flows?: unknown[];
      accounts?: string[];
      activeFlowId?: string;
    } | null) ?? null;

    if (!raw || !Array.isArray(raw.flows)) {
      return NextResponse.json({ flows: null, accounts: null });
    }

    const flows = raw.flows
      .map((item) => migrateFlowProject(item))
      .filter((f): f is FlowProject => f !== null);

    return NextResponse.json({
      flows: flows.length > 0 ? flows : null,
      accounts: collectAccounts(flows, Array.isArray(raw.accounts) ? raw.accounts : []),
      activeFlowId: raw.activeFlowId ?? null,
    });
  }

  return NextResponse.json({ error: 'failed to load flows' }, { status: 500 });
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

  if (!Array.isArray(body.flows)) {
    return NextResponse.json({ error: 'invalid flows payload' }, { status: 400 });
  }

  const flows = body.flows
    .map((item) => migrateFlowProject(item))
    .filter((f): f is FlowProject => f !== null);

  const accounts = collectAccounts(
    flows,
    Array.isArray(body.accounts)
      ? body.accounts.filter((a): a is string => typeof a === 'string')
      : []
  );
  const activeFlowId =
    typeof body.activeFlowId === 'string' ? body.activeFlowId : flows[0]?.id ?? null;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: true, localOnly: true });
  }

  // Upsert rows into `public.flows` storing minimal card JSON
  const rows = flows.map((flow, idx) => ({
    id: flow.id,
    name: flow.name,
    slug: flow.slug,
    cards: flow.cards.map(toMinimalCardJson),
    edges: flow.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    viewport: flow.viewport,
    position: (idx + 1) * 1000,
    updated_at: flow.updatedAt,
  }));

  const upsertRes = await supabase.from('flows').upsert(rows, { onConflict: 'id' });

  if (!upsertRes.error) {
    // Delete removed flows cleanly
    const existing = await supabase.from('flows').select('id');
    const keep = new Set(flows.map((f) => f.id));
    const toDelete = (existing.data ?? [])
      .map((r) => r.id as string)
      .filter((id) => !keep.has(id));
    if (toDelete.length > 0) {
      await supabase.from('flows').delete().in('id', toDelete);
    }

    await supabase.from('personal_settings').upsert({
      key: 'flows_meta',
      data: { accounts, activeFlowId },
    });

    return NextResponse.json({ ok: true });
  }

  // Graceful fallback to `personal_settings` when `flows` table hasn't been migrated yet
  if (isMissingRelation(upsertRes.error)) {
    const fallbackRes = await supabase.from('personal_settings').upsert({
      key: 'flows',
      data: {
        flows: flows.map((f) => ({
          ...f,
          cards: f.cards.map(toMinimalCardJson),
        })),
        accounts,
        activeFlowId,
      },
    });
    if (fallbackRes.error && isMissingRelation(fallbackRes.error)) {
      return NextResponse.json({ ok: true, localOnly: true });
    }
    if (fallbackRes.error) {
      return NextResponse.json({ error: 'failed to save flows' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'failed to save flows' }, { status: 500 });
}
