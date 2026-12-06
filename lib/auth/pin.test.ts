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
import { CURRENT_SCHEMA_VERSION, REQUIRED_TABLES } from '@/lib/db/setup-sql';
import {
  deriveDefaultMcpToken,
  extractBearerToken,
  generateRandomMcpToken,
  verifyMcpTokenConstantTime,
} from './mcp-token';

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
  assert.notEqual(hashA, hashB);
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

test('database schema stays minimal with exactly 4 tables', () => {
  assert.equal(CURRENT_SCHEMA_VERSION, 5);
  assert.deepEqual([...REQUIRED_TABLES], ['flows', 'tasks', 'boards', 'app_state']);
});

test('private MCP capability tokens are high-entropy, constant-time verified, and reject invalid tokens', () => {
  const derivedA = deriveDefaultMcpToken('secret-key-a');
  const derivedA2 = deriveDefaultMcpToken('secret-key-a');
  const derivedB = deriveDefaultMcpToken('secret-key-b');
  const randomA = generateRandomMcpToken();
  const randomB = generateRandomMcpToken();

  assert.ok(derivedA.startsWith('nfa_'));
  assert.equal(derivedA.length, 36);
  assert.equal(derivedA, derivedA2);
  assert.notEqual(derivedA, derivedB);
  assert.notEqual(randomA, randomB);
  assert.equal(verifyMcpTokenConstantTime(derivedA, derivedA), true);
  assert.equal(verifyMcpTokenConstantTime(derivedB, derivedA), false);
  assert.equal(verifyMcpTokenConstantTime('', derivedA), false);
  assert.equal(verifyMcpTokenConstantTime(null, derivedA), false);

  const bearerReq = new Request('http://localhost:3000/mcp', {
    headers: { Authorization: `Bearer ${derivedA}` },
  });
  assert.equal(extractBearerToken(bearerReq), derivedA);
  assert.equal(extractBearerToken(new Request('http://localhost:3000/mcp')), null);
});
