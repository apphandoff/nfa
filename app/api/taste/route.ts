import { NextResponse, type NextRequest } from 'next/server';
import { getAuthenticatedOwner, verifySameOrigin } from '@/lib/auth/owner';
import {
  readFlowTaste,
  resetFlowTasteToDefault,
  restoreFlowTasteVersion,
  saveFlowTaste,
} from '@/lib/skills/taste';

function isDevPreviewRequest(req: NextRequest): boolean {
  return (
    process.env.NODE_ENV === 'development' &&
    req.nextUrl.searchParams.get('preview') === 'seeded'
  );
}

export async function GET(req: NextRequest) {
  const isPreview = isDevPreviewRequest(req);
  if (!isPreview) {
    const auth = await getAuthenticatedOwner(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }
  }

  const data = await readFlowTaste({ useDevMemory: isPreview });
  return NextResponse.json(
    {
      ...data.record,
      history: data.history,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PUT(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }
  const isPreview = isDevPreviewRequest(req);
  if (!isPreview) {
    const auth = await getAuthenticatedOwner(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }
  }

  let body: { content?: unknown; summary?: unknown; expectedVersion?: unknown };
  try {
    body = (await req.json()) as {
      content?: unknown;
      summary?: unknown;
      expectedVersion?: unknown;
    };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  if (typeof body.content !== 'string') {
    return NextResponse.json({ error: 'Missing markdown content.' }, { status: 400 });
  }

  const result = await saveFlowTaste({
    fullText: body.content,
    summary: typeof body.summary === 'string' ? body.summary : 'Edited in settings',
    expectedVersion:
      typeof body.expectedVersion === 'number' ? body.expectedVersion : undefined,
    useDevMemory: isPreview,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const latest = await readFlowTaste({ useDevMemory: isPreview });
  return NextResponse.json({
    ...latest.record,
    history: latest.history,
  });
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'invalid origin' }, { status: 403 });
  }
  const isPreview = isDevPreviewRequest(req);
  if (!isPreview) {
    const auth = await getAuthenticatedOwner(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }
  }

  let body: { action?: unknown; version?: unknown };
  try {
    body = (await req.json()) as { action?: unknown; version?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const result =
    body.action === 'reset'
      ? await resetFlowTasteToDefault({ useDevMemory: isPreview })
      : body.action === 'restore' && typeof body.version === 'number'
        ? await restoreFlowTasteVersion(body.version, { useDevMemory: isPreview })
        : { ok: false as const, status: 400, error: 'Unsupported action.' };

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const latest = await readFlowTaste({ useDevMemory: isPreview });
  return NextResponse.json({
    ...latest.record,
    history: latest.history,
  });
}
