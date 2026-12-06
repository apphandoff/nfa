import { NextResponse, type NextRequest } from 'next/server';
import {
  ACCESS_TOKEN_TTL_SEC,
  consumeOAuthAuthorizationCode,
  signOAuthToken,
  verifyOAuthToken,
} from '@/lib/auth/oauth';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

async function parseTokenParams(req: NextRequest): Promise<Record<string, string>> {
  const contentType = req.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  }

  const raw = await req.text();
  const params = new URLSearchParams(raw);
  const out: Record<string, string> = {};
  params.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

export async function POST(req: NextRequest) {
  const params = await parseTokenParams(req);
  const grantType = params.grant_type ?? '';

  if (grantType === 'authorization_code') {
    const code = params.code ?? '';
    const clientId = params.client_id ?? '';
    const redirectUri = params.redirect_uri ?? '';
    const codeVerifier = params.code_verifier ?? '';

    if (!code || !clientId || !redirectUri || !codeVerifier) {
      return NextResponse.json(
        {
          error: 'invalid_request',
          error_description:
            'code, client_id, redirect_uri, and code_verifier are required.',
        },
        { status: 400, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }

    const redeemed = await consumeOAuthAuthorizationCode({
      code,
      clientId,
      redirectUri,
      codeVerifier,
    });

    if (!redeemed.ok) {
      return NextResponse.json(
        { error: redeemed.errorCode, error_description: redeemed.error },
        { status: 400, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }

    const [accessToken, refreshToken] = await Promise.all([
      signOAuthToken({
        kind: 'access',
        sub: 'owner',
        clientId,
        scope: redeemed.record.scope || 'mcp',
        resource: redeemed.record.resource ?? undefined,
      }),
      signOAuthToken({
        kind: 'refresh',
        sub: 'owner',
        clientId,
        scope: redeemed.record.scope || 'mcp',
        resource: redeemed.record.resource ?? undefined,
      }),
    ]);

    return NextResponse.json(
      {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SEC,
        refresh_token: refreshToken,
        scope: redeemed.record.scope || 'mcp',
      },
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }

  if (grantType === 'refresh_token') {
    const refreshTokenRaw = params.refresh_token ?? '';
    const verified = await verifyOAuthToken(refreshTokenRaw, 'refresh');
    if (!verified) {
      return NextResponse.json(
        {
          error: 'invalid_grant',
          error_description: 'Refresh token is invalid or expired.',
        },
        { status: 400, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }

    const [accessToken, nextRefresh] = await Promise.all([
      signOAuthToken({
        kind: 'access',
        sub: verified.sub,
        clientId: verified.clientId,
        scope: verified.scope,
        resource: verified.resource,
      }),
      signOAuthToken({
        kind: 'refresh',
        sub: verified.sub,
        clientId: verified.clientId,
        scope: verified.scope,
        resource: verified.resource,
      }),
    ]);

    return NextResponse.json(
      {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SEC,
        refresh_token: nextRefresh,
        scope: verified.scope,
      },
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      error: 'unsupported_grant_type',
      error_description: 'Supported grant types: authorization_code, refresh_token.',
    },
    { status: 400, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
  );
}
