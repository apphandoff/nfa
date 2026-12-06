import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPinSigningSecret,
  extractCookieValue,
  hashPinForStorage,
  PIN_SESSION_COOKIE,
  signPinSessionToken,
  verifyPinSessionToken,
  verifyPinValue,
  verifyStoredPinHash,
} from './pin-core';
import {
  computePkceS256Challenge,
  isValidRedirectUri,
  signOAuthToken,
  verifyOAuthToken,
  verifyPkceS256,
} from './oauth';

test('verifyPinValue matches exact PIN in constant time and rejects wrong/empty inputs', async () => {
  assert.equal(await verifyPinValue('4829', '4829'), true);
  assert.equal(await verifyPinValue(' 4829 ', '4829'), true);
  assert.equal(await verifyPinValue('4820', '4829'), false);
  assert.equal(await verifyPinValue('482', '4829'), false);
  assert.equal(await verifyPinValue('', '4829'), false);
  assert.equal(await verifyPinValue('4829', ''), false);
});

test('hashPinForStorage and verifyStoredPinHash use random salted PBKDF2-SHA256', async () => {
  const hashA = await hashPinForStorage('4829');
  const hashB = await hashPinForStorage('4829');
  assert.ok(hashA.startsWith('pbkdf2$'));
  assert.notEqual(hashA, hashB); // distinct random salts
  assert.equal(await verifyStoredPinHash('4829', hashA), true);
  assert.equal(await verifyStoredPinHash('4829', hashB), true);
  assert.equal(await verifyStoredPinHash('4820', hashA), false);
  assert.equal(await verifyStoredPinHash('', hashA), false);
  assert.equal(await verifyStoredPinHash('4829', 'invalid-format'), false);
});

test('signPinSessionToken and verifyPinSessionToken validate active tokens and reject tampered/expired/wrong-secret tokens', async () => {
  const secret = buildPinSigningSecret('test-server-secret-a');
  const otherSecret = buildPinSigningSecret('test-server-secret-b');
  const now = 1_750_000_000;

  const token = await signPinSessionToken(secret, now);
  assert.equal(await verifyPinSessionToken(token, secret, now + 60), true);
  assert.equal(await verifyPinSessionToken(token, otherSecret, now + 60), false);
  assert.equal(
    await verifyPinSessionToken(`${token.slice(0, -1)}0`, secret, now + 60),
    false
  );
  // Expired after 31 days
  assert.equal(
    await verifyPinSessionToken(token, secret, now + 60 * 60 * 24 * 31),
    false
  );
});

test('extractCookieValue parses nfa_pin_session cleanly from raw Cookie header', () => {
  const header = `foo=bar; ${PIN_SESSION_COOKIE}=v2.1.2.abc; other=1`;
  assert.equal(extractCookieValue(header, PIN_SESSION_COOKIE), 'v2.1.2.abc');
  assert.equal(extractCookieValue('foo=bar', PIN_SESSION_COOKIE), undefined);
});

test('OAuth 2.1 PKCE S256, redirect URI validation, and signed tokens work cleanly', async () => {
  assert.equal(isValidRedirectUri('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(isValidRedirectUri('http://localhost:53123/callback'), true);
  assert.equal(isValidRedirectUri('http://127.0.0.1:8080/cb'), true);
  assert.equal(isValidRedirectUri('http://evil.example.com/cb'), false);
  assert.equal(isValidRedirectUri('javascript:alert(1)'), false);

  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const challenge = await computePkceS256Challenge(verifier);
  assert.equal(await verifyPkceS256(verifier, challenge), true);
  assert.equal(await verifyPkceS256('wrong-verifier', challenge), false);

  const now = 1_750_000_000;
  const accessToken = await signOAuthToken(
    { kind: 'access', sub: 'owner', clientId: 'nfa_client_1', scope: 'mcp' },
    { secret: 'unit-test-secret', nowSec: now, ttlSec: 3600 }
  );
  const refreshToken = await signOAuthToken(
    { kind: 'refresh', sub: 'owner', clientId: 'nfa_client_1', scope: 'mcp' },
    { secret: 'unit-test-secret', nowSec: now, ttlSec: 86400 }
  );

  const verifiedAccess = await verifyOAuthToken(accessToken, 'access', {
    secret: 'unit-test-secret',
    nowSec: now + 120,
  });
  assert.equal(verifiedAccess?.clientId, 'nfa_client_1');
  assert.equal(verifiedAccess?.scope, 'mcp');

  // Wrong token kind rejected
  assert.equal(
    await verifyOAuthToken(refreshToken, 'access', {
      secret: 'unit-test-secret',
      nowSec: now + 120,
    }),
    null
  );
  // Expired access token rejected
  assert.equal(
    await verifyOAuthToken(accessToken, 'access', {
      secret: 'unit-test-secret',
      nowSec: now + 4000,
    }),
    null
  );
  // Wrong signing secret rejected
  assert.equal(
    await verifyOAuthToken(accessToken, 'access', {
      secret: 'different-secret',
      nowSec: now + 120,
    }),
    null
  );
});
