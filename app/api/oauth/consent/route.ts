import { NextResponse, type NextRequest } from 'next/server';
import {
  createOAuthAuthorizationCode,
  getOAuthClient,
  isValidRedirectUri,
} from '@/lib/auth/oauth';
import { verifySameOrigin } from '@/lib/auth/owner';
import { hasValidPinSession, isPinConfigured } from '@/lib/auth/pin';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const clientId = sp.get('client_id')?.trim() ?? '';
  const redirectUri = sp.get('redirect_uri')?.trim() ?? '';
  const codeChallenge = sp.get('code_challenge')?.trim() ?? '';
  const codeChallengeMethod = sp.get('code_challenge_method')?.trim() || 'S256';
  const scope = sp.get('scope')?.trim() || 'mcp';

  if (!clientId || !redirectUri || !codeChallenge) {
    return NextResponse.json(
      { error: 'Missing required OAuth parameters (client_id, redirect_uri, code_challenge).' },
      { status: 400 }
    );
  }

  if (codeChallengeMethod !== 'S256') {
    return NextResponse.json(
      { error: 'Only PKCE S256 code_challenge_method is supported.' },
      { status: 400 }
    );
  }

  const client = await getOAuthClient(clientId);
  if (!client) {
    return NextResponse.json(
      { error: 'Unknown OAuth client. Reconnect from your MCP client to register automatically.' },
      { status: 400 }
    );
  }

  if (!isValidRedirectUri(redirectUri) || !client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json(
      { error: 'Redirect URI is not registered for this client.' },
      { status: 400 }
    );
  }

  const [unlocked, pinReady] = await Promise.all([
    hasValidPinSession(req),
    isPinConfigured(),
  ]);

  return NextResponse.json(
    {
      unlocked,
      pinReady,
      client: {
        id: client.client_id,
        name: client.client_name,
      },
      redirectUri,
      scope,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  const unlocked = await hasValidPinSession(req);
  if (!unlocked) {
    return NextResponse.json(
      { error: 'Unlock with your PIN first.' },
      { status: 401 }
    );
  }

  let body: {
    action?: unknown;
    clientId?: unknown;
    redirectUri?: unknown;
    codeChallenge?: unknown;
    codeChallengeMethod?: unknown;
    state?: unknown;
    scope?: unknown;
    resource?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const action = body.action === 'approve' || body.action === 'deny' ? body.action : null;
  const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
  const redirectUri = typeof body.redirectUri === 'string' ? body.redirectUri.trim() : '';
  const codeChallenge =
    typeof body.codeChallenge === 'string' ? body.codeChallenge.trim() : '';
  const codeChallengeMethod =
    typeof body.codeChallengeMethod === 'string'
      ? body.codeChallengeMethod.trim()
      : 'S256';
  const state = typeof body.state === 'string' ? body.state : '';
  const scope = typeof body.scope === 'string' && body.scope.trim() ? body.scope.trim() : 'mcp';
  const resource = typeof body.resource === 'string' && body.resource.trim() ? body.resource.trim() : null;

  if (!action || !clientId || !redirectUri || !codeChallenge) {
    return NextResponse.json(
      { error: 'Missing required consent parameters.' },
      { status: 400 }
    );
  }

  const client = await getOAuthClient(clientId);
  if (!client || !isValidRedirectUri(redirectUri) || !client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json(
      { error: 'Client or redirect URI is not registered.' },
      { status: 400 }
    );
  }

  const callbackUrl = new URL(redirectUri);
  if (state) callbackUrl.searchParams.set('state', state);

  if (action === 'deny') {
    callbackUrl.searchParams.set('error', 'access_denied');
    return NextResponse.json({ ok: true, redirectTo: callbackUrl.toString() });
  }

  const issued = await createOAuthAuthorizationCode({
    clientId,
    redirectUri,
    codeChallenge,
    codeChallengeMethod,
    scope,
    resource,
  });

  if (!issued.ok) {
    return NextResponse.json({ error: issued.error }, { status: 500 });
  }

  callbackUrl.searchParams.set('code', issued.code);
  return NextResponse.json({ ok: true, redirectTo: callbackUrl.toString() });
}
