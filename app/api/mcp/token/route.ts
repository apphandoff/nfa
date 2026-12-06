import { NextResponse, type NextRequest } from 'next/server';
import { getActiveMcpTokenRecord, rotateMcpToken } from '@/lib/auth/mcp-token';
import { getAuthenticatedOwner, verifySameOrigin } from '@/lib/auth/owner';

export const dynamic = 'force-dynamic';

/**
 * Returns the owner's private `/mcp/<token>` path.
 * Strictly requires an unlocked APP_PIN session cookie.
 */
export async function GET(req: NextRequest) {
  const auth = await getAuthenticatedOwner(req);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message },
      { status: auth.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const record = await getActiveMcpTokenRecord();
  if (!record) {
    return NextResponse.json(
      { error: 'Supabase secret key is not configured.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      mcpPath: `/mcp/${record.token}`,
      rotatedAt: record.rotatedAt,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Rotates the private MCP token in `app_state`, immediately invalidating
 * the previous MCP URL. Requires APP_PIN session + same-origin verification.
 */
export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: 'Cross-site request blocked.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const auth = await getAuthenticatedOwner(req);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message },
      { status: auth.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const record = await rotateMcpToken();
    return NextResponse.json(
      {
        mcpPath: `/mcp/${record.token}`,
        rotatedAt: record.rotatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Failed to rotate MCP URL.',
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
