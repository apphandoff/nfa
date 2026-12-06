import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFlowDryRun,
  appendCardSubStep,
  applyCardStatus,
  applyUnifiedCardStatuses,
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

test('open-source starter flow has zero personal accounts, includes hand & output cards, and zero overlaps', () => {
  const flows = createStarterFlows();
  assert.equal(flows.length, 1);
  const flow = flows[0];
  assert.equal(flow.cards.length, 4);
  assert.equal(flow.edges.length, 3);
  assert.equal(hasCardOverlap(flow.cards), false);

  for (const card of flow.cards) {
    assert.equal(card.account, undefined);
  }
  assert.equal(flow.cards[0].tool, 'brain');
  assert.equal(flow.cards[1].tool, 'claude-code');
  assert.equal(flow.cards[2].tool, 'hand');
  assert.equal(flow.cards[3].tool, 'output');
  assert.equal(flow.cards[3].outputs?.length, 2);
});

test('strict upstream completion forbids completing out of order while parallel branches never block each other', () => {
  const cards: FlowCard[] = [
    { id: 'root', tool: 'brain', task: 'write spec', status: 'completed', x: 0, y: 0 },
    { id: 'a1', tool: 'claude-code', task: 'build api', status: 'incomplete', x: 400, y: 0 },
    { id: 'b1', tool: 'claude-chat', task: 'write docs', status: 'incomplete', x: 400, y: 300 },
    { id: 'merge', tool: 'hand', task: 'ship release', status: 'incomplete', x: 800, y: 150 },
  ];
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'root', target: 'a1' },
    { id: 'e2', source: 'root', target: 'b1' },
    { id: 'e3', source: 'a1', target: 'merge' },
    { id: 'e4', source: 'b1', target: 'merge' },
  ];

  // Both parallel branches are ready simultaneously
  assert.equal(canCompleteCard('a1', cards, edges), true);
  assert.equal(canCompleteCard('b1', cards, edges), true);
  // Merge is blocked until BOTH a1 and b1 complete
  assert.equal(canCompleteCard('merge', cards, edges), false);

  // Completing b1 does not require a1
  const afterB1 = applyCardStatus(cards, edges, 'b1', 'completed');
  assert.ok(afterB1);
  assert.equal(afterB1.find((c) => c.id === 'b1')?.status, 'completed');
  assert.equal(canCompleteCard('merge', afterB1, edges), false);

  // Shared unified status transition rejects out-of-order merge with blocking ID
  const blockedAttempt = applyUnifiedCardStatuses(afterB1, edges, [
    { card_id: 'merge', status: 'completed' },
  ]);
  assert.equal(blockedAttempt.ok, false);
  if (!blockedAttempt.ok) {
    assert.deepEqual(blockedAttempt.blockingCardIds, ['a1']);
  }

  // Completing a1 AND merge together in one atomic batch succeeds
  const batchSuccess = applyUnifiedCardStatuses(afterB1, edges, [
    { card_id: 'a1', status: 'completed' },
    { card_id: 'merge', status: 'completed' },
  ]);
  assert.equal(batchSuccess.ok, true);
  if (batchSuccess.ok) {
    assert.equal(
      batchSuccess.cards.find((c) => c.id === 'merge')?.status,
      'completed'
    );
  }
});

test('nested parallel branches and merges auto-layout cleanly left-to-right with zero overlaps and preserve manual positions', () => {
  const cards: FlowCard[] = [
    { id: 'start', tool: 'brain', task: 'define campaign brief', status: 'completed', x: 0, y: 0 },
    // Outer branch A splits into two inner branches A1 and A2
    { id: 'a-split', tool: 'claude-chat', task: 'plan copy & visuals', status: 'completed', x: 0, y: 0 },
    { id: 'a1', tool: 'claude-code', task: 'draft landing copy', status: 'incomplete', x: 0, y: 0 },
    { id: 'a1-out', tool: 'output', task: 'copy bundle', status: 'incomplete', outputs: [{ name: 'landing.md', format: 'any-text' }], x: 0, y: 0 },
    { id: 'a2', tool: 'aistudio', task: 'generate hero frames', status: 'incomplete', x: 0, y: 0 },
    { id: 'a2-out', tool: 'output', task: 'visual bundle', status: 'incomplete', outputs: [{ name: 'hero.png', format: 'image' }, { name: 'alt.png', format: 'image' }], x: 0, y: 0 },
    { id: 'a-merge', tool: 'claude-cowork', task: 'assemble campaign page', status: 'incomplete', x: 0, y: 0 },
    { id: 'a-out', tool: 'output', task: 'campaign page output', status: 'incomplete', outputs: [{ name: 'page.zip', format: 'zip' }], x: 0, y: 0 },
    // Outer branch B runs in parallel with outer branch A
    { id: 'b1', tool: 'gemini', task: 'audit competitor funnels', status: 'incomplete', x: 0, y: 0 },
    { id: 'b-out', tool: 'output', task: 'audit notes', status: 'incomplete', outputs: [{ name: 'audit.md', format: 'any-text' }], x: 0, y: 0 },
    // Final merge of A and B
    { id: 'final', tool: 'hand', task: 'publish launch package', status: 'incomplete', x: 0, y: 0 },
  ];

  const edges: FlowEdge[] = [
    { id: 'e1', source: 'start', target: 'a-split' },
    { id: 'e2', source: 'start', target: 'b1' },
    { id: 'e3', source: 'a-split', target: 'a1' },
    { id: 'e4', source: 'a-split', target: 'a2' },
    { id: 'e5', source: 'a1', target: 'a1-out' },
    { id: 'e6', source: 'a2', target: 'a2-out' },
    { id: 'e7', source: 'a1-out', target: 'a-merge' },
    { id: 'e8', source: 'a2-out', target: 'a-merge' },
    { id: 'e9', source: 'a-merge', target: 'a-out' },
    { id: 'e10', source: 'b1', target: 'b-out' },
    { id: 'e11', source: 'a-out', target: 'final' },
    { id: 'e12', source: 'b-out', target: 'final' },
  ];

  const laidOut = layoutFlowCards(cards, edges, { preserveManual: false });
  assert.equal(hasCardOverlap(laidOut), false);

  const byId = new Map(laidOut.map((c) => [c.id, c]));
  // Left-to-right monotonicity along every edge
  for (const edge of edges) {
    const src = byId.get(edge.source)!;
    const tgt = byId.get(edge.target)!;
    assert.ok(
      tgt.x > src.x,
      `Expected ${edge.target}.x (${tgt.x}) > ${edge.source}.x (${src.x})`
    );
  }
  // Inner branches occupy distinct vertical lanes
  assert.notEqual(byId.get('a1')!.y, byId.get('a2')!.y);
  // Outer branch B occupies a distinct lane from outer branch A
  assert.notEqual(byId.get('b1')!.y, byId.get('a-split')!.y);

  // Hand-moved positions stay fixed when preserveManual = true
  const movedCards = laidOut.map((c) =>
    c.id === 'b1' ? { ...c, x: 920, y: 740, manualPosition: true } : c
  );
  const reLaidOut = layoutFlowCards(movedCards, edges, { preserveManual: true });
  const movedB1 = reLaidOut.find((c) => c.id === 'b1')!;
  assert.equal(movedB1.x, 920);
  assert.equal(movedB1.y, 740);
  assert.equal(hasCardOverlap(reLaidOut), false);
});

test('analyzeFlowDryRun flags merge without output cards, work cards without output, and sibling collapse candidates', () => {
  const cards: FlowCard[] = [
    { id: 'root', tool: 'brain', task: 'start', status: 'incomplete', output: { name: 'brief.md', format: 'any-text' }, x: 0, y: 0 },
    { id: 's1', tool: 'claude-code', task: 'step 1', status: 'incomplete', account: 'work', x: 400, y: 0 },
    { id: 's2', tool: 'claude-code', task: 'step 2', status: 'incomplete', account: 'work', x: 400, y: 300 },
    { id: 'merge', tool: 'hand', task: 'combine', status: 'incomplete', x: 800, y: 150 },
  ];
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'root', target: 's1' },
    { id: 'e2', source: 'root', target: 's2' },
    { id: 'e3', source: 's1', target: 'merge' },
    { id: 'e4', source: 's2', target: 'merge' },
  ];

  const warnings = analyzeFlowDryRun(cards, edges);
  const codes = new Set(warnings.map((w) => w.code));
  assert.ok(codes.has('merge_input_not_output'));
  assert.ok(codes.has('missing_output'));
  assert.ok(codes.has('parallel_siblings_same_tool'));
});

test('un-completing an earlier card cascades downstream completed cards to incomplete', () => {
  const flow = createStarterFlows()[0];
  const after2 = applyCardStatus(flow.cards, flow.edges, 'c-2', 'completed')!;
  assert.equal(after2.find((c) => c.id === 'c-2')?.status, 'completed');

  const afterUndo1 = applyCardStatus(after2, flow.edges, 'c-1', 'incomplete')!;
  assert.equal(afterUndo1.find((c) => c.id === 'c-1')?.status, 'incomplete');
  assert.equal(afterUndo1.find((c) => c.id === 'c-2')?.status, 'incomplete');
  assert.equal(getCurrentStepIndex(orderFlowChain(afterUndo1, flow.edges)), 0);
});

test('branching assigns depth indent in progress list order and prevents cycles', () => {
  const cards: FlowCard[] = [
    { id: 'a', tool: 'claude-cowork', task: 'step one', status: 'completed', x: 0, y: 100 },
    { id: 'b', tool: 'claude-code', task: 'main continuation', status: 'incomplete', x: 450, y: 100 },
    { id: 'c', tool: 'brain', task: 'parallel branch', status: 'incomplete', x: 450, y: 400 },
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

  assert.equal(canConnectEdge('b', 'a', edges), false);
  assert.equal(canConnectEdge('a', 'b', edges), false);
  assert.equal(canConnectEdge('b', 'c', edges), true);
});

test('computeNewCardPosition, sub-steps, visual status, and migration work cleanly', () => {
  const flow = createStarterFlows()[0];
  const nextPos = computeNewCardPosition(flow.cards);
  const expanded: FlowCard[] = [
    ...flow.cards,
    { id: 'c-5', tool: 'claude-chat', task: 'review notes', status: 'incomplete', x: nextPos.x, y: nextPos.y },
  ];
  assert.equal(hasCardOverlap(expanded), false);

  assert.equal(formatShortTaskLabel('draft whole spec for skill creation', 28), 'draft whole spec for skill…');
  assert.equal(formatShortTaskLabel('   ', 28), 'untitled step');

  let steps = appendCardSubStep(undefined, 'Step 1', 's1');
  steps = appendCardSubStep(steps, 'Step 2', 's2');
  steps = appendCardSubStep(steps, 'Step 3', 's3');
  steps = appendCardSubStep(steps, 'Step 4', 's4');
  assert.equal(steps[0].status, 'active');
  steps = cycleCardSubStep(steps, 's1');
  assert.equal(steps[0].status, 'done');
  assert.equal(steps[1].status, 'active');
  assert.equal(getCollapsedStepsPreview(steps).hiddenCount, 1);

  assert.equal(shouldCardWidenOnExpand('short task'), false);
  assert.equal(
    shouldCardWidenOnExpand('do frame by frame analysis of every branch output and merge check'),
    true
  );

  assert.deepEqual(
    resolveCardVisualStatus({ status: 'incomplete', stage: 'in-review' }, true),
    { kind: 'in-review', progress: 0.75 }
  );

  const migrated = migrateFlowProject({
    id: 'f-new-tools',
    name: 'new tools test',
    cards: [
      { id: 'c1', tool: 'hand', task: 'download zip', status: 'incomplete', x: 80, y: 120 },
      {
        id: 'c2',
        tool: 'output',
        task: 'deliverables',
        account: 'should-strip',
        outputs: [
          { name: 'deck.pdf', format: 'any-text' },
          { name: 'preview.png', format: 'image' },
        ],
        status: 'incomplete',
        x: 500,
        y: 120,
      },
    ],
    edges: [{ id: 'e1', source: 'c1', target: 'c2' }],
  });
  assert.ok(migrated);
  assert.equal(migrated.cards[0].tool, 'hand');
  assert.equal(migrated.cards[1].tool, 'output');
  assert.equal(migrated.cards[1].account, undefined);
  assert.equal(migrated.cards[1].outputs?.length, 2);
});
