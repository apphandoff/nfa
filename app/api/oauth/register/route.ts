import { NextResponse, type NextRequest } from 'next/server';
import { registerOAuthClient } from '@/lib/auth/oauth';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * RFC 7591 Dynamic Client Registration for MCP clients (Claude Web, Desktop, Claude Code).
 */
export async function POST(req: NextRequest) {
  let body: {
    client_name?: unknown;
    redirect_uris?: unknown;
  };
  try {
    body = (await req.json()) as {
      client_name?: unknown;
      redirect_uris?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: 'invalid_client_metadata', error_description: 'Invalid JSON body.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const redirectUris = Array.isArray(body.redirect_uris)
    ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
    : [];

  const result = await registerOAuthClient({
    clientName: typeof body.client_name === 'string' ? body.client_name : undefined,
    redirectUris,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: 'invalid_redirect_uri', error_description: result.error },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json(
    {
      client_id: result.client.client_id,
      client_name: result.client.client_name,
      redirect_uris: result.client.redirect_uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    { status: 201, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
  );
}
