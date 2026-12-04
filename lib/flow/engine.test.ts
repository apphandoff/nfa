import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendCardSubStep,
  applyCardStatus,
  canCompleteCard,
  canConnectEdge,
  computeNewCardPosition,
  createStarterFlows,
  cycleCardSubStep,
  formatShortTaskLabel,
  getCollapsedStepsPreview,
  getCurrentStepIndex,
  hasCardOverlap,
  layoutFlowCards,
  migrateFlowProject,
  orderFlowChain,
  resolveCardVisualStatus,
  shouldCardWidenOnExpand,
} from './engine';
import type { FlowCard, FlowEdge } from './types';

test('starter flow contains the exact 6 cards with literal [style] and zero overlaps', () => {
  const flows = createStarterFlows();
  assert.equal(flows.length, 1);
  const flow = flows[0];
  assert.equal(flow.cards.length, 6);
  assert.equal(flow.edges.length, 5);
  assert.equal(hasCardOverlap(flow.cards), false);

  assert.equal(flow.cards[0].tool, 'claude-cowork');
  assert.equal(flow.cards[0].status, 'completed');
  assert.deepEqual(flow.cards[0].type, ['markdown', 'python']);
  assert.equal(flow.cards[0].account, 'handoff');
  assert.deepEqual(flow.cards[0].output, { name: 'spec.zip', format: 'zip' });

  assert.equal(flow.cards[1].input?.name, '[style]-spec.zip');
  assert.equal(flow.cards[1].output?.name, '[style].skill');

  assert.equal(flow.cards[3].tool, 'brain');
  assert.equal(flow.cards[3].status, 'incomplete');
  assert.equal(
    flow.cards[3].actionable_step,
    'ask claude for prompt for antigravity to do analysis'
  );
  assert.equal(flow.cards[3].account, undefined);
});

test('strict sequential completion forbids completing out of order', () => {
  const flow = createStarterFlows()[0];
  // Cards 1, 2, 3 are completed; card 4 is first incomplete; cards 5 & 6 are downstream
  assert.equal(canCompleteCard('c-4', flow.cards, flow.edges), true);
  assert.equal(canCompleteCard('c-5', flow.cards, flow.edges), false);
  assert.equal(canCompleteCard('c-6', flow.cards, flow.edges), false);

  // Attempting to complete card 5 while card 4 is incomplete returns null
  assert.equal(applyCardStatus(flow.cards, flow.edges, 'c-5', 'completed'), null);

  // Completing card 4 succeeds and unlocks card 5
  const after4 = applyCardStatus(flow.cards, flow.edges, 'c-4', 'completed');
  assert.ok(after4);
  assert.equal(after4.find((c) => c.id === 'c-4')?.status, 'completed');
  assert.equal(canCompleteCard('c-5', after4, flow.edges), true);
  assert.equal(canCompleteCard('c-6', after4, flow.edges), false);
});

test('un-completing an earlier card cascades downstream completed cards to incomplete and moves plane back', () => {
  const flow = createStarterFlows()[0];
  const beforeOrder = orderFlowChain(flow.cards, flow.edges);
  assert.equal(getCurrentStepIndex(beforeOrder), 3); // 0-based index of card 4

  // Complete card 4 -> current step moves forward to index 4 (card 5)
  const after4 = applyCardStatus(flow.cards, flow.edges, 'c-4', 'completed')!;
  const orderAfter4 = orderFlowChain(after4, flow.edges);
  assert.equal(getCurrentStepIndex(orderAfter4), 4);

  // Un-complete card 2 -> cards 2, 3, 4 all become incomplete; plane moves back to index 1 (card 2)
  const afterUndo2 = applyCardStatus(after4, flow.edges, 'c-2', 'incomplete')!;
  assert.equal(afterUndo2.find((c) => c.id === 'c-1')?.status, 'completed');
  assert.equal(afterUndo2.find((c) => c.id === 'c-2')?.status, 'incomplete');
  assert.equal(afterUndo2.find((c) => c.id === 'c-3')?.status, 'incomplete');
  assert.equal(afterUndo2.find((c) => c.id === 'c-4')?.status, 'incomplete');
  const orderAfterUndo2 = orderFlowChain(afterUndo2, flow.edges);
  assert.equal(getCurrentStepIndex(orderAfterUndo2), 1);
});

test('branching assigns depth indent in progress list order and prevents cycles', () => {
  const cards: FlowCard[] = [
    { id: 'a', tool: 'claude-cowork', task: 'step one', status: 'completed', x: 0, y: 100 },
    { id: 'b', tool: 'claude-code', task: 'main continuation', status: 'incomplete', x: 450, y: 100 },
    { id: 'c', tool: 'brain', task: 'emergency branch', status: 'incomplete', x: 450, y: 400 },
  ];
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'a', target: 'b' },
    { id: 'e2', source: 'a', target: 'c' },
  ];

  const ordered = orderFlowChain(cards, edges);
  assert.deepEqual(
    ordered.map((it) => ({ id: it.card.id, depth: it.depth })),
    [
      { id: 'a', depth: 0 },
      { id: 'b', depth: 0 },
      { id: 'c', depth: 1 },
    ]
  );

  // Cycles & duplicates blocked
  assert.equal(canConnectEdge('b', 'a', edges), false);
  assert.equal(canConnectEdge('a', 'b', edges), false);
  assert.equal(canConnectEdge('b', 'c', edges), true);
});

test('legacy flow with output gates and decisions migrates without losing data or overlapping', () => {
  const legacy = {
    id: 'flow-legacy',
    name: 'legacy pipe',
    slug: 'legacy-pipe',
    nodes: [
      {
        id: 'n1',
        kind: 'agent',
        title: 'extract curves',
        model: 'gemini-antigravity',
        workKind: 'python',
        status: 'done',
        x: 100,
        y: 100,
      },
      {
        id: 'o1',
        kind: 'output',
        title: 'curve dump',
        artifacts: ['curves.zip'],
        status: 'done',
        x: 110,
        y: 110,
      },
      {
        id: 'd1',
        kind: 'decision',
        title: 'ship or iterate?',
        decisionPrompt: 'check render pacing',
        status: 'idle',
        x: 120,
        y: 120,
      },
    ],
    edges: [
      { id: 'e1', source: 'n1', target: 'o1' },
      { id: 'e2', source: 'o1', target: 'd1', label: 'clean' },
    ],
  };

  const migrated = migrateFlowProject(legacy);
  assert.ok(migrated);
  // Output node o1 folded cleanly onto n1, edge bridged n1 -> d1
  assert.equal(migrated.cards.length, 2);
  assert.equal(migrated.edges.length, 1);
  assert.equal(migrated.edges[0].source, 'n1');
  assert.equal(migrated.edges[0].target, 'd1');

  const first = migrated.cards.find((c) => c.id === 'n1')!;
  assert.equal(first.tool, 'antigravity');
  assert.equal(first.status, 'completed');
  assert.deepEqual(first.type, ['python']);
  assert.deepEqual(first.output, { name: 'curves.zip', format: 'zip' });

  const second = migrated.cards.find((c) => c.id === 'd1')!;
  assert.equal(second.tool, 'brain');
  assert.equal(second.actionable_step, 'check render pacing');
  assert.equal(hasCardOverlap(migrated.cards), false);
});

test('computeNewCardPosition and layoutFlowCards never produce overlaps', () => {
  const flow = createStarterFlows()[0];
  const nextPos = computeNewCardPosition(flow.cards);
  const expanded: FlowCard[] = [
    ...flow.cards,
    { id: 'c-7', tool: 'brain', task: 'ship', status: 'incomplete', x: nextPos.x, y: nextPos.y },
  ];
  assert.equal(hasCardOverlap(expanded), false);

  const piled = expanded.map((c) => ({ ...c, x: 50, y: 50 }));
  const fixed = layoutFlowCards(piled, flow.edges);
  assert.equal(hasCardOverlap(fixed), false);
});

test('formatShortTaskLabel creates concise readable progress rows', () => {
  assert.equal(formatShortTaskLabel('draft whole spec for skill creation', 28), 'draft whole spec for skill…');
  assert.equal(formatShortTaskLabel('   ', 28), 'untitled step');
});

test('card sub-steps default first step to active, auto-promote on completion, and cap collapsed preview at 3', () => {
  let steps = appendCardSubStep(undefined, 'Update your profile', 's1');
  steps = appendCardSubStep(steps, 'Create a new post', 's2');
  steps = appendCardSubStep(steps, 'Schedule a post', 's3');
  steps = appendCardSubStep(steps, 'Create your first link', 's4');
  steps = appendCardSubStep(steps, 'Check todays inspiration', 's5');

  assert.equal(steps[0].status, 'active');
  assert.equal(steps[1].status, 'pending');

  // Cycling active -> done auto-promotes next pending step to active
  steps = cycleCardSubStep(steps, 's1');
  assert.equal(steps[0].status, 'done');
  assert.equal(steps[1].status, 'active');

  const preview = getCollapsedStepsPreview(steps);
  assert.equal(preview.visible.length, 3);
  assert.equal(preview.hiddenCount, 2);

  assert.equal(shouldCardWidenOnExpand('short task'), false);
  assert.equal(
    shouldCardWidenOnExpand(
      'do frame by frame analysis of the mistakes and motion in the video compared to sources'
    ),
    true
  );

  // Migration preserves steps and new tools (gemini, codex, grok)
  const migrated = migrateFlowProject({
    id: 'f-test',
    name: 'test',
    cards: [
      { id: 'c1', tool: 'gemini', task: 'run audit', status: 'incomplete', steps, x: 80, y: 180 },
    ],
    edges: [],
  });
  assert.ok(migrated);
  assert.equal(migrated.cards[0].tool, 'gemini');
  assert.equal(migrated.cards[0].steps?.length, 5);
  assert.equal(migrated.cards[0].steps?.[0].status, 'done');
});

test('resolveCardVisualStatus derives completed, progress arc, in-review, active orange, ready, and draft rings', () => {
  const flow = createStarterFlows()[0];
  // Cards 1..3 are completed -> solid green check
  assert.deepEqual(
    resolveCardVisualStatus(flow.cards[0], true),
    { kind: 'completed', progress: 1 }
  );
  // Card 4 is active frontier (canComplete = true) -> dashed orange ring
  assert.deepEqual(
    resolveCardVisualStatus(flow.cards[3], true),
    { kind: 'in-progress', progress: 0.5 }
  );
  // Card 5 is gated downstream (canComplete = false) -> dashed grey ring
  assert.deepEqual(
    resolveCardVisualStatus(flow.cards[4], false),
    { kind: 'draft', progress: 0 }
  );
  // Card with explicit in-review stage -> blue 3/4 pie
  assert.deepEqual(
    resolveCardVisualStatus({ status: 'incomplete', stage: 'in-review' }, true),
    { kind: 'in-review', progress: 0.75 }
  );
  // Queued card with steps (0 done) -> solid grey ring (ready)
  assert.deepEqual(
    resolveCardVisualStatus(
      {
        status: 'incomplete',
        steps: [
          { id: 's1', text: 'first', status: 'active' },
          { id: 's2', text: 'second', status: 'pending' },
        ],
      },
      false
    ),
    { kind: 'ready', progress: 0 }
  );
  // Card with 1 of 4 sub-steps done -> green progress arc (0.25)
  assert.deepEqual(
    resolveCardVisualStatus(
      {
        status: 'incomplete',
        steps: [
          { id: 's1', text: 'a', status: 'done' },
          { id: 's2', text: 'b', status: 'active' },
          { id: 's3', text: 'c', status: 'pending' },
          { id: 's4', text: 'd', status: 'pending' },
        ],
      },
      true
    ),
    { kind: 'progress', progress: 0.25 }
  );

  // Completing a card clears any manual stage and promotes next card
  const stagedCards = flow.cards.map((c) =>
    c.id === 'c-4' ? { ...c, stage: 'in-review' as const } : c
  );
  const completed4 = applyCardStatus(stagedCards, flow.edges, 'c-4', 'completed')!;
  assert.equal(completed4.find((c) => c.id === 'c-4')?.stage, undefined);

  // Migration preserves valid stage on incomplete cards
  const migrated = migrateFlowProject({
    id: 'f-stage',
    name: 'stage test',
    cards: [
      { id: 'c1', tool: 'brain', task: 'review', status: 'incomplete', stage: 'in-review', x: 80, y: 180 },
    ],
    edges: [],
  });
  assert.equal(migrated?.cards[0].stage, 'in-review');
});


