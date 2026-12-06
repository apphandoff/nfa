import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { NextResponse, type NextRequest } from 'next/server';
import { isMcpRequestAuthorized } from '@/lib/auth/mcp-token';
import { getOriginFromRequest } from '@/lib/auth/owner';
import { hasFullServerSupabaseConfig } from '@/lib/env';
import { SupabaseMcpRepository } from '@/lib/mcp/repository';
import { createNfaMcpServer } from '@/lib/mcp/server';

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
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
 * Authenticated Streamable HTTP MCP handler for single-user self-hosted nfa.
 *
 * Security model:
 * - Bare `/mcp` rejects unauthenticated requests with 401 (unless a valid
 *   `Authorization: Bearer <token>` header is sent).
 * - `/mcp/<secret-token>` authorizes via constant-time verification against
 *   the private 192-bit token stored/derived on the server, so Claude connects
 *   directly without fragile OAuth registration while keeping your deployment
 *   completely inaccessible to anyone who only knows your domain name.
 * - Intentionally omits `WWW-Authenticate` on 401 so clients do not attempt
 *   OAuth discovery.
 */
export async function handleAuthenticatedMcpRequest(
  req: NextRequest,
  pathToken?: string | null
): Promise<Response> {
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
      { status: 503, headers: BASE_HEADERS }
    );
  }

  const authorized = await isMcpRequestAuthorized(req, pathToken);
  if (!authorized) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message:
            'Unauthorized. Copy your private MCP URL from nfa Settings or pass Authorization: Bearer <token>.',
        },
        id: null,
      },
      { status: 401, headers: BASE_HEADERS }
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
        { status: 400, headers: BASE_HEADERS }
      );
    }
  }

  const origin = getOriginFromRequest(req);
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
    if (
      !accept.includes('application/json') ||
      !accept.includes('text/event-stream')
    ) {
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
    nextHeaders.set('X-Robots-Tag', 'noindex, nofollow');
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
