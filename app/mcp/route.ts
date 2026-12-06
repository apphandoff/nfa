import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { NextResponse, type NextRequest } from 'next/server';
import { getOriginFromRequest } from '@/lib/auth/owner';
import { hasFullServerSupabaseConfig } from '@/lib/env';
import { SupabaseMcpRepository } from '@/lib/mcp/repository';
import { createNfaMcpServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Authorization',
  'Access-Control-Expose-Headers': 'MCP-Protocol-Version, Mcp-Session-Id',
};

function isSkillMethod(parsedBody: unknown): boolean {
  if (!parsedBody || typeof parsedBody !== 'object') return false;
  const method = (parsedBody as { method?: unknown }).method;
  return (
    method === 'skills/list' ||
    method === 'skills/get' ||
    method === 'resources/list' ||
    method === 'resources/read'
  );
}

/**
 * Direct-connect Streamable HTTP MCP endpoint for single-user self-hosted nfa.
 * No OAuth handshake or PIN prompt — paste `https://<your-domain>/mcp` straight
 * into Claude or Claude Code and connect immediately.
 */
async function handleMcpRequest(req: NextRequest): Promise<Response> {
  const origin = getOriginFromRequest(req);

  if (!hasFullServerSupabaseConfig()) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message:
            'Supabase is not configured yet. Add SUPABASE_PROJECT_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in .env.',
        },
        id: null,
      },
      { status: 503, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }

  let parsedBody: unknown = undefined;
  if (req.method === 'POST') {
    try {
      parsedBody = await req.json();
    } catch {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: { code: -32700, message: 'Parse error: invalid JSON body.' },
          id: null,
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }
  }

  const repo = new SupabaseMcpRepository();
  const mcpServer = createNfaMcpServer(repo, origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await mcpServer.connect(transport);

  let transportReq: Request = req;
  if (req.method === 'POST') {
    const accept = (req.headers.get('accept') ?? '').toLowerCase();
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      const headers = new Headers(req.headers);
      headers.set('accept', 'application/json, text/event-stream');
      transportReq = new Request(req.url, {
        method: req.method,
        headers,
      });
    }
  }

  try {
    const response = await transport.handleRequest(
      transportReq,
      parsedBody !== undefined ? { parsedBody } : undefined
    );

    const nextHeaders = new Headers(response.headers);
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
      nextHeaders.set(key, value);
    }
    nextHeaders.set(
      'Cache-Control',
      isSkillMethod(parsedBody) ? 'private, max-age=30' : 'no-store'
    );

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: nextHeaders,
    });
  } finally {
    await transport.close();
    await mcpServer.close();
  }
}

export async function POST(req: NextRequest) {
  return handleMcpRequest(req);
}

export async function GET(req: NextRequest) {
  return handleMcpRequest(req);
}

export async function DELETE(req: NextRequest) {
  return handleMcpRequest(req);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
