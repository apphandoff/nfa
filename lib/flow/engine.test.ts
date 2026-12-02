import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canConnectEdge,
  computeChildPosition,
  createStarterFlows,
  getFlowProgress,
  getNewlyUnlockedNodeIds,
  getNodeReadiness,
} from './engine';
import type { FlowEdge, FlowNode } from './types';

test('output nodes strictly block downstream agents until marked green/done', () => {
  const nodes: FlowNode[] = [
    {
      id: 'agent-1',
      kind: 'agent',
      title: 'extract style spec',
      x: 0,
      y: 0,
      status: 'handed_off',
      model: 'claude-code',
      workKind: 'markdown',
    },
    {
      id: 'out-1',
      kind: 'output',
      title: 'style-breakdown.md',
      x: 300,
      y: 0,
      status: 'idle',
      artifacts: ['style-breakdown.md'],
    },
    {
      id: 'agent-2',
      kind: 'agent',
      title: 'build final skill',
      x: 600,
      y: 0,
      status: 'idle',
      model: 'gemini-antigravity',
      workKind: 'skill',
    },
  ];
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'agent-1', target: 'out-1' },
    { id: 'e2', source: 'out-1', target: 'agent-2', isOutputGate: true },
  ];

  const blocked = getNodeReadiness('agent-2', nodes, edges);
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.gatesClear, false);
  assert.equal(blocked.blockedByOutputs.length, 1);
  assert.equal(blocked.blockedByOutputs[0].id, 'out-1');

  // Marking out-1 green should predict agent-2 unlocking
  const unlockedIds = getNewlyUnlockedNodeIds('out-1', nodes, edges);
  assert.deepEqual(unlockedIds, ['agent-2']);

  // Once out-1 is done, agent-2 becomes ready
  const nextNodes = nodes.map((n) =>
    n.id === 'out-1' ? { ...n, status: 'done' as const } : n
  );
  const ready = getNodeReadiness('agent-2', nextNodes, edges);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.gatesClear, true);
  assert.equal(ready.blockedByOutputs.length, 0);
});

test('multi-output fan-in stays blocked until ALL upstream outputs are done', () => {
  const nodes: FlowNode[] = [
    { id: 'o1', kind: 'output', title: 'spec.md', x: 0, y: 0, status: 'done' },
    { id: 'o2', kind: 'output', title: 'motion.json', x: 0, y: 200, status: 'idle' },
    { id: 'target', kind: 'agent', title: 'merge rules', x: 300, y: 100, status: 'idle' },
  ];
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'o1', target: 'target', isOutputGate: true },
    { id: 'e2', source: 'o2', target: 'target', isOutputGate: true },
  ];

  const r1 = getNodeReadiness('target', nodes, edges);
  assert.equal(r1.state, 'blocked');
  assert.equal(r1.blockedByOutputs.length, 1);
  assert.equal(r1.blockedByOutputs[0].id, 'o2');

  const unlockedOnO2 = getNewlyUnlockedNodeIds('o2', nodes, edges);
  assert.deepEqual(unlockedOnO2, ['target']);
});

test('canConnectEdge blocks self-loops, duplicates, and cycles', () => {
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'a', target: 'b' },
    { id: 'e2', source: 'b', target: 'c' },
  ];

  assert.equal(canConnectEdge('a', 'a', edges), false);
  assert.equal(canConnectEdge('a', 'b', edges), false);
  assert.equal(canConnectEdge('c', 'a', edges), false);
  assert.equal(canConnectEdge('a', 'c', edges), true);
  assert.equal(canConnectEdge('c', 'd', edges), true);
});

test('computeChildPosition fans multiple branches without overlap', () => {
  const root: FlowNode = {
    id: 'root',
    kind: 'decision',
    title: 'branch',
    x: 100,
    y: 200,
    status: 'idle',
  };

  const p1 = computeChildPosition(root, [root], [], 'agent');
  const child1: FlowNode = {
    id: 'c1',
    kind: 'agent',
    title: 'branch 1',
    x: p1.x,
    y: p1.y,
    status: 'idle',
  };
  const p2 = computeChildPosition(
    root,
    [root, child1],
    [{ id: 'e1', source: 'root', target: 'c1' }],
    'agent'
  );

  assert.ok(p1.x > root.x);
  assert.notEqual(p1.y, p2.y);
});

test('starter flows compute accurate progress metrics', () => {
  const flows = createStarterFlows();
  assert.ok(flows.length >= 2);
  const progress = getFlowProgress(flows[0].nodes, flows[0].edges);
  assert.equal(progress.total, flows[0].nodes.length);
  assert.ok(progress.blocked >= 2);
  assert.equal(progress.isComplete, false);
});
