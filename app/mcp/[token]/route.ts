import { NextResponse, type NextRequest } from 'next/server';
import { handleAuthenticatedMcpRequest } from '@/lib/mcp/http-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ token: string }>;
}

/**
 * Private capability-URL MCP endpoint (`/mcp/<secret-token>`).
 * Connects directly in Claude Web, Claude Desktop, and Claude Code without
 * OAuth while keeping your flows locked behind a 192-bit rotatable secret.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  return handleAuthenticatedMcpRequest(req, token);
}

export async function GET(req: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  return handleAuthenticatedMcpRequest(req, token);
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  return handleAuthenticatedMcpRequest(req, token);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}
