import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { NextResponse, type NextRequest } from 'next/server';
import {
  buildMcpWwwAuthenticate,
  getAuthenticatedOwner,
  getOriginFromRequest,
} from '@/lib/auth/owner';
import { SupabaseMcpRepository } from '@/lib/mcp/repository';
import { createNfaMcpServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers':
    'WWW-Authenticate, MCP-Protocol-Version, Mcp-Session-Id',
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

async function handleMcpRequest(req: NextRequest): Promise<Response> {
  const origin = getOriginFromRequest(req);

  const auth = await getAuthenticatedOwner(req, { allowPinSession: false });
  if (!auth.ok) {
    const headers: Record<string, string> = {
      ...CORS_HEADERS,
      'Cache-Control': 'no-store',
    };
    if (auth.status === 401 || auth.status === 503) {
      headers['WWW-Authenticate'] = buildMcpWwwAuthenticate(origin);
    }
    return NextResponse.json(
      {
        error: auth.reason,
        message: auth.message,
      },
      {
        status: auth.status === 503 ? 401 : auth.status,
        headers,
      }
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

  try {
    const response = await transport.handleRequest(
      req,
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
