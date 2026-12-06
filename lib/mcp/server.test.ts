import test from 'node:test';
import assert from 'node:assert/strict';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { buildMcpWwwAuthenticate, isOwnerEmailMatch } from '@/lib/auth/owner';
import { MemoryMcpRepository } from '@/lib/mcp/repository';
import {
  createNfaMcpServer,
  MCP_SKILLS_PROTOCOL_VERSION,
  NFA_MCP_INSTRUCTIONS,
} from '@/lib/mcp/server';
import { sha256Hex, utf8ByteLength } from '@/lib/skills/frontmatter';

const TEST_ORIGIN = 'https://nfa.example.test';

async function rpcCall(
  repo: MemoryMcpRepository,
  body: Record<string, unknown>,
  protocolVersion = MCP_SKILLS_PROTOCOL_VERSION
): Promise<Record<string, unknown>> {
  const server = createNfaMcpServer(repo, TEST_ORIGIN);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const req = new Request(`${TEST_ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': protocolVersion,
      },
      body: JSON.stringify(body),
    });
    const res = await transport.handleRequest(req, { parsedBody: body });
    assert.equal(res.status, 200);
    return (await res.json()) as Record<string, unknown>;
  } finally {
    await transport.close();
    await server.close();
  }
}

async function callTool(
  repo: MemoryMcpRepository,
  name: string,
  args: Record<string, unknown> = {}
) {
  const response = await rpcCall(repo, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const result = response.result as {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
  };
  const parsed = JSON.parse(result.content[0].text) as Record<string, unknown>;
  return { isError: Boolean(result.isError), data: parsed };
}

test('initialize supports both 2025-11-25 and 2026-07-28 and advertises resources + skills extension', async () => {
  const repo = new MemoryMcpRepository();
  assert.ok(NFA_MCP_INSTRUCTIONS.length < 4000);

  for (const version of ['2025-11-25', '2026-07-28']) {
    const res = await rpcCall(
      repo,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: version,
          capabilities: {},
          clientInfo: { name: 'test-client', version: '1.0.0' },
        },
      },
      version
    );
    const result = res.result as {
      protocolVersion: string;
      instructions: string;
      capabilities: {
        resources?: Record<string, unknown>;
        extensions?: Record<string, { directoryRead?: boolean }>;
      };
    };
    assert.equal(result.protocolVersion, version);
    assert.ok(result.capabilities.resources);
    assert.equal(
      result.capabilities.extensions?.['io.modelcontextprotocol/skills']?.directoryRead,
      true
    );
    assert.ok(result.instructions.includes('flow-taste'));
  }
});

test('skills/list, skills/get, resources/read serve exact SHA-256 digests and live flow-taste updates', async () => {
  const repo = new MemoryMcpRepository();

  const listRes = await rpcCall(repo, {
    jsonrpc: '2.0',
    id: 2,
    method: 'skills/list',
    params: {},
  });
  const skills = (listRes.result as { skills: Array<{ name: string; files: Array<{ sha256: string; size: number; uri: string }> }> }).skills;
  assert.deepEqual(
    skills.map((s) => s.name),
    ['nfa-flows', 'flow-taste']
  );

  // Read resource bytes and verify manifest sha256 & byte size match exact served bytes
  const readTasteBefore = await rpcCall(repo, {
    jsonrpc: '2.0',
    id: 3,
    method: 'resources/read',
    params: { uri: 'skill://flow-taste/SKILL.md' },
  });
  const textBefore = (
    readTasteBefore.result as { contents: Array<{ text: string }> }
  ).contents[0].text;
  const tasteManifestBefore = skills.find((s) => s.name === 'flow-taste')!;
  assert.equal(
    tasteManifestBefore.files[0].sha256,
    `sha256:${sha256Hex(textBefore)}`
  );
  assert.equal(tasteManifestBefore.files[0].size, utf8ByteLength(textBefore));

  // Update taste via MCP tool and verify skills/get + resources/read reflect new bytes & digest immediately
  const updateRes = await callTool(repo, 'update_taste', {
    expected_version: 1,
    summary: 'Prefer short verbs',
    edits: [
      {
        section: 'Wording',
        mode: 'append',
        content: '- Lead every card with an imperative verb.',
      },
    ],
  });
  assert.equal(updateRes.isError, false);
  assert.equal(updateRes.data.version, 2);

  const getAfter = await rpcCall(repo, {
    jsonrpc: '2.0',
    id: 4,
    method: 'skills/get',
    params: { name: 'flow-taste' },
  });
  const manifestAfter = (
    getAfter.result as { skill: { files: Array<{ sha256: string; size: number }> } }
  ).skill;
  assert.notEqual(
    manifestAfter.files[0].sha256,
    tasteManifestBefore.files[0].sha256
  );

  const readTasteAfter = await rpcCall(repo, {
    jsonrpc: '2.0',
    id: 5,
    method: 'resources/read',
    params: { uri: 'skill://flow-taste/SKILL.md' },
  });
  const textAfter = (
    readTasteAfter.result as { contents: Array<{ text: string }> }
  ).contents[0].text;
  assert.ok(textAfter.includes('Lead every card with an imperative verb.'));
  assert.equal(manifestAfter.files[0].sha256, `sha256:${sha256Hex(textAfter)}`);
  assert.equal(manifestAfter.files[0].size, utf8ByteLength(textAfter));

  // Reject changing flow-taste name in frontmatter
  const badName = await callTool(repo, 'update_taste', {
    expected_version: 2,
    summary: 'Bad rename',
    full_text: '---\nname: hijacked\ndescription: nope\n---\n# nope',
  });
  assert.equal(badName.isError, true);

  // Restore taste to v1
  const restored = await callTool(repo, 'restore_taste', { version: 1 });
  assert.equal(restored.isError, false);
  assert.equal(restored.data.version, 3);
});

test('all 21 MCP tools work end-to-end and enforce cycles, unknown accounts, version conflicts, and upstream completion', async () => {
  const repo = new MemoryMcpRepository();

  // Verify exact tool count = 21 and readOnlyHint/destructiveHint annotations
  const toolsList = await rpcCall(repo, {
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/list',
    params: {},
  });
  const tools = (
    toolsList.result as {
      tools: Array<{
        name: string;
        annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
      }>;
    }
  ).tools;
  assert.equal(tools.length, 21);
  assert.equal(
    tools.find((t) => t.name === 'list_flows')?.annotations?.readOnlyHint,
    true
  );
  assert.equal(
    tools.find((t) => t.name === 'delete_flow')?.annotations?.destructiveHint,
    true
  );

  // 1. get_guide
  const guide = await callTool(repo, 'get_guide', { topic: 'flows' });
  assert.equal(guide.isError, false);
  assert.equal(guide.data.name, 'nfa-flows');

  // 2. create_account & list_accounts
  await callTool(repo, 'create_account', { name: 'work' });
  await callTool(repo, 'create_account', { name: 'unused' });
  const accs = await callTool(repo, 'list_accounts');
  assert.deepEqual(accs.data.accounts, ['unused', 'work']);

  // Unknown account rejected
  const badAccount = await callTool(repo, 'create_flow', {
    name: 'Bad Account Flow',
    request_id: 'req-bad-acc',
    cards: [{ ref: 'a', tool: 'claude-code', task: 'code', account: 'ghost' }],
  });
  assert.equal(badAccount.isError, true);
  assert.equal(badAccount.data.error, 'unknown_account');

  // 3. create_flow dry_run catches warnings, then real create_flow + idempotent replay
  const dryRun = await callTool(repo, 'create_flow', {
    name: 'Launch Pipeline',
    dry_run: true,
    request_id: 'req-launch-1',
    cards: [
      { ref: 'plan', tool: 'brain', task: 'write spec', output: { name: 'spec.md' } },
      { ref: 'b1', tool: 'claude-code', task: 'build api', account: 'work', after: ['plan'] },
      { ref: 'b2', tool: 'claude-code', task: 'build ui', account: 'work', after: ['plan'] },
      { ref: 'ship', tool: 'hand', task: 'deploy build', after: ['b1', 'b2'] },
    ],
  });
  assert.equal(dryRun.isError, false);
  assert.equal(dryRun.data.dry_run, true);
  assert.ok((dryRun.data.warnings as unknown[]).length >= 2);

  const created = await callTool(repo, 'create_flow', {
    name: 'Launch Pipeline',
    request_id: 'req-launch-1',
    cards: [
      { ref: 'plan', tool: 'brain', task: 'write spec', output: { name: 'spec.md' } },
      { ref: 'b1', tool: 'claude-code', task: 'build api', account: 'work', output: { name: 'api.ts' }, after: ['plan'] },
      { ref: 'b1out', tool: 'output', task: 'api artifacts', outputs: [{ name: 'api.ts' }, { name: 'schema.sql' }], after: ['b1'] },
      { ref: 'b2', tool: 'claude-chat', task: 'write launch post', output: { name: 'post.md' }, after: ['plan'] },
      { ref: 'b2out', tool: 'output', task: 'copy artifacts', outputs: [{ name: 'post.md' }], after: ['b2'] },
      { ref: 'ship', tool: 'hand', task: 'publish release', after: ['b1out', 'b2out'] },
    ],
  });
  assert.equal(created.isError, false);
  assert.equal(created.data.url, `${TEST_ORIGIN}/flow/launch-pipeline`);
  const flowId = created.data.flow_id as string;
  const refMap = created.data.ref_map as Record<string, string>;

  // Idempotent replay returns same flow_id
  const replay = await callTool(repo, 'create_flow', {
    name: 'Launch Pipeline',
    request_id: 'req-launch-1',
    cards: [{ ref: 'x', tool: 'brain', task: 'ignored' }],
  });
  assert.equal(replay.data.flow_id, flowId);
  assert.equal(replay.data.idempotent_replay, true);

  // delete_account refuses when in use, succeeds when unused
  const delInUse = await callTool(repo, 'delete_account', { name: 'work' });
  assert.equal(delInUse.isError, true);
  assert.equal(delInUse.data.error, 'account_in_use');
  const delUnused = await callTool(repo, 'delete_account', { name: 'unused' });
  assert.equal(delUnused.isError, false);

  // 4. list_flows, get_flow, get_card, search_cards, get_status
  const listed = await callTool(repo, 'list_flows');
  assert.equal((listed.data.flows as unknown[]).length, 1);

  const flowFull = await callTool(repo, 'get_flow', { flow_id: flowId, detail: 'full' });
  assert.equal((flowFull.data.cards as unknown[]).length, 6);

  const singleCard = await callTool(repo, 'get_card', {
    flow_id: flowId,
    card_id: refMap.b1out,
  });
  assert.equal(
    ((singleCard.data.card as { outputs?: unknown[] }).outputs ?? []).length,
    2
  );

  const searched = await callTool(repo, 'search_cards', {
    tool: 'claude-code',
    account: 'work',
  });
  assert.equal(searched.data.count, 1);

  const status1 = await callTool(repo, 'get_status', { flow_id: flowId });
  assert.equal((status1.data.ready as unknown[]).length, 1);
  assert.equal((status1.data.blocked as unknown[]).length, 5);

  // 5. set_status enforces upstream order & parallel independence
  const badComplete = await callTool(repo, 'set_status', {
    flow_id: flowId,
    expected_version: 1,
    changes: [{ card_id: refMap.b1, status: 'done' }],
  });
  assert.equal(badComplete.isError, true);
  assert.equal(badComplete.data.error, 'status_blocked');

  // Complete plan -> b1 and b2 both unblock independently
  const completePlan = await callTool(repo, 'set_status', {
    flow_id: flowId,
    expected_version: 1,
    changes: [
      { card_id: refMap.plan, status: 'done' },
      { card_id: refMap.b2, status: 'done' },
    ],
  });
  assert.equal(completePlan.isError, false);
  assert.equal(completePlan.data.version, 2);

  // Optimistic locking rejects stale expected_version=1
  const staleUpdate = await callTool(repo, 'update_cards', {
    flow_id: flowId,
    expected_version: 1,
    updates: [{ card_id: refMap.ship, task: 'stale' }],
  });
  assert.equal(staleUpdate.isError, true);
  assert.equal(staleUpdate.data.error, 'version_conflict');

  // 6. update_cards, add_cards, connect_cards (cycle rejected), delete_cards (reconnect), undo_change
  const updated = await callTool(repo, 'update_cards', {
    flow_id: flowId,
    expected_version: 2,
    updates: [{ card_id: refMap.ship, actionable_step: 'verify production URL' }],
  });
  assert.equal(updated.isError, false);

  const added = await callTool(repo, 'add_cards', {
    flow_id: flowId,
    expected_version: 3,
    cards: [{ ref: 'qa', tool: 'gemini', task: 'run smoke check', after: [refMap.ship] }],
  });
  assert.equal(added.isError, false);
  const qaId = (added.data.ref_map as Record<string, string>).qa;

  // Cycle rejected on connect_cards
  const cycleRes = await callTool(repo, 'connect_cards', {
    flow_id: flowId,
    expected_version: 4,
    add: [{ source: qaId, target: refMap.plan }],
  });
  assert.equal(cycleRes.isError, true);
  assert.equal(cycleRes.data.error, 'cycle_detected');

  // Valid connect_cards remove + re-add
  const connRes = await callTool(repo, 'connect_cards', {
    flow_id: flowId,
    expected_version: 4,
    remove: [{ source: refMap.ship, target: qaId }],
    add: [{ source: refMap.ship, target: qaId }],
  });
  assert.equal(connRes.isError, false);

  // delete_cards with reconnect bridges ship's parents -> qa
  const delCard = await callTool(repo, 'delete_cards', {
    flow_id: flowId,
    expected_version: 5,
    card_ids: [refMap.ship],
    reconnect: true,
  });
  assert.equal(delCard.isError, false);
  assert.equal(delCard.data.remaining_card_count, 6);

  // undo_change restores deleted ship card
  const undone = await callTool(repo, 'undo_change', { flow_id: flowId });
  assert.equal(undone.isError, false);
  assert.equal(undone.data.card_count, 7);

  // 7. rename_flow, duplicate_flow, delete_flow (soft delete)
  const renamed = await callTool(repo, 'rename_flow', {
    flow_id: flowId,
    name: 'Shipped Launch',
  });
  assert.equal(renamed.isError, false);
  assert.equal(renamed.data.url, `${TEST_ORIGIN}/flow/shipped-launch`);

  const dup = await callTool(repo, 'duplicate_flow', {
    flow_id: flowId,
    name: 'Launch Copy',
    reset_status: true,
  });
  assert.equal(dup.isError, false);
  const dupStatus = await callTool(repo, 'get_status', {
    flow_id: dup.data.flow_id as string,
  });
  assert.equal((dupStatus.data.done as unknown[]).length, 0);

  const softDel = await callTool(repo, 'delete_flow', { flow_id: flowId });
  assert.equal(softDel.isError, false);
  assert.equal(softDel.data.soft_deleted, true);

  const afterDelList = await callTool(repo, 'list_flows');
  assert.equal((afterDelList.data.flows as unknown[]).length, 1);
});

test('owner auth helpers enforce case-insensitive OWNER_EMAIL and RFC 9728 WWW-Authenticate header', () => {
  assert.equal(isOwnerEmailMatch('Owner@Example.com', 'owner@example.com'), true);
  assert.equal(isOwnerEmailMatch('intruder@example.com', 'owner@example.com'), false);
  assert.equal(isOwnerEmailMatch('', 'owner@example.com'), false);
  assert.equal(
    buildMcpWwwAuthenticate('https://app.example.com'),
    'Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource"'
  );
});
