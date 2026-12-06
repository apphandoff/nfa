import { NextResponse, type NextRequest } from 'next/server';
import { getAuthenticatedOwner, verifySameOrigin } from '@/lib/auth/owner';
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
  const auth = await getAuthenticatedOwner(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ flows: null, accounts: null, localOnly: true });
  }

  const [flowsRes, accountsRes, metaRes] = await Promise.all([
    supabase
      .from('flows')
      .select('id, name, slug, cards, edges, viewport, version, created_at, updated_at, deleted_at')
      .is('deleted_at', null)
      .order('position', { ascending: true }),
    supabase
      .from('flow_accounts')
      .select('name')
      .order('name', { ascending: true }),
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
          version: typeof row.version === 'number' ? row.version : 1,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })
      )
      .filter((f): f is FlowProject => f !== null);

    const meta = (metaRes.data?.data as { accounts?: string[]; activeFlowId?: string } | null) ?? {};
    const tableAccounts =
      !accountsRes.error && Array.isArray(accountsRes.data)
        ? accountsRes.data
            .map((r) => (typeof r.name === 'string' ? r.name : ''))
            .filter(Boolean)
        : [];
    const accounts = collectAccounts(
      flows,
      [...tableAccounts, ...(Array.isArray(meta.accounts) ? meta.accounts : [])]
    );

    return NextResponse.json(
      {
        flows: flows.length > 0 ? flows : null,
        accounts,
        activeFlowId: meta.activeFlowId ?? null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (flowsRes.error && isMissingRelation(flowsRes.error)) {
    return NextResponse.json({ flows: null, accounts: null, localOnly: true });
  }

  return NextResponse.json({ error: 'failed to load flows' }, { status: 500 });
}

export async function PUT(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }
  const auth = await getAuthenticatedOwner(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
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

  const rows = flows.map((flow, idx) => ({
    id: flow.id,
    name: flow.name,
    slug: flow.slug,
    cards: flow.cards.map(toMinimalCardJson),
    edges: flow.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    viewport: flow.viewport,
    position: (idx + 1) * 1000,
    deleted_at: null,
    updated_at: flow.updatedAt,
  }));

  const upsertRes = await supabase.from('flows').upsert(rows, { onConflict: 'id' });

  if (!upsertRes.error) {
    // Soft-delete flows removed in the UI so accidental deletions remain recoverable
    const existing = await supabase
      .from('flows')
      .select('id')
      .is('deleted_at', null);
    const keep = new Set(flows.map((f) => f.id));
    const toSoftDelete = (existing.data ?? [])
      .map((r) => r.id as string)
      .filter((id) => !keep.has(id));
    if (toSoftDelete.length > 0) {
      await supabase
        .from('flows')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', toSoftDelete);
    }

    if (accounts.length > 0) {
      await supabase
        .from('flow_accounts')
        .upsert(
          accounts.map((name) => ({ name })),
          { onConflict: 'name' }
        );
    }

    await supabase.from('personal_settings').upsert({
      key: 'flows_meta',
      data: { accounts, activeFlowId },
    });

    return NextResponse.json({ ok: true });
  }

  if (isMissingRelation(upsertRes.error)) {
    return NextResponse.json({ ok: true, localOnly: true });
  }

  return NextResponse.json({ error: 'failed to save flows' }, { status: 500 });
}
