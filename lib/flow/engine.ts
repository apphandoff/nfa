import { slugifyName } from '@/lib/slug';
import {
  CARD_HORIZONTAL_PITCH,
  CARD_MIN_HEIGHT,
  CARD_VERTICAL_PITCH,
  CARD_WIDTH,
  DEFAULT_ACCOUNTS,
  getCardOutputs,
  isFlowCardStage,
  isFlowSubStepStatus,
  isFlowToolId,
  isOutputFormatId,
  isTaskTypeId,
  sanitizeAccountName,
  type FlowArtifact,
  type FlowCard,
  type FlowCardStage,
  type FlowCardStatus,
  type FlowCardVisualKind,
  type FlowEdge,
  type FlowProject,
  type FlowSubStep,
  type FlowSubStepStatus,
  type FlowToolId,
  type FlowUnifiedStatus,
  type OutputFormatId,
  type TaskTypeId,
} from '@/lib/flow/types';

export interface OrderedFlowItem {
  card: FlowCard;
  depth: number;
  index: number;
}

/**
 * Infers one of the 5 canonical output formats from a filename or artifact name.
 */
export function inferOutputFormat(name: string): OutputFormatId {
  const lower = name.trim().toLowerCase();
  if (/\.(mp4|mov|webm|mkv)$/.test(lower) || /\bvideos?\b/.test(lower)) {
    return 'mp4';
  }
  if (/\.(mp3|wav|aac|flac|m4a)$/.test(lower) || /\baudio\b/.test(lower)) {
    return 'mp3';
  }
  if (/\.(png|jpe?g|webp|gif|svg|fig)$/.test(lower) || /\bimages?\b/.test(lower)) {
    return 'image';
  }
  if (/\.(zip|tar|gz|skill|rar|7z)$/.test(lower)) {
    return 'zip';
  }
  return 'any-text';
}

/**
 * Returns all transitive upstream ancestor card IDs feeding into `cardId`.
 */
export function getAncestorIds(
  cardId: string,
  edges: readonly FlowEdge[]
): Set<string> {
  const ancestors = new Set<string>();
  const stack = [cardId];

  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const edge of edges) {
      if (edge.target === cur && !ancestors.has(edge.source) && edge.source !== cardId) {
        ancestors.add(edge.source);
        stack.push(edge.source);
      }
    }
  }

  return ancestors;
}

/**
 * Returns all transitive downstream descendant card IDs reachable from `cardId`.
 */
export function getDescendantIds(
  cardId: string,
  edges: readonly FlowEdge[]
): Set<string> {
  const descendants = new Set<string>();
  const stack = [cardId];

  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const edge of edges) {
      if (edge.source === cur && !descendants.has(edge.target) && edge.target !== cardId) {
        descendants.add(edge.target);
        stack.push(edge.target);
      }
    }
  }

  return descendants;
}

/**
 * Strict sequential completion guard:
 * A card can be completed ONLY when every card before it is complete.
 */
export function canCompleteCard(
  cardId: string,
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[]
): boolean {
  const byId = new Map(cards.map((c) => [c.id, c]));
  if (!byId.has(cardId)) return false;

  const ancestors = getAncestorIds(cardId, edges);
  for (const ancId of ancestors) {
    const anc = byId.get(ancId);
    if (anc && anc.status !== 'completed') {
      return false;
    }
  }
  return true;
}

/**
 * Applies a status change while preserving the strict ordering invariant:
 * - Marking `completed` is rejected (returns null) if any upstream card is incomplete.
 * - Marking `incomplete` also resets any completed downstream descendants to `incomplete`
 *   so no card downstream can remain complete while an earlier card is incomplete.
 */
export function applyCardStatus(
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[],
  cardId: string,
  nextStatus: FlowCardStatus
): FlowCard[] | null {
  const target = cards.find((c) => c.id === cardId);
  if (!target) return null;

  if (nextStatus === 'completed') {
    if (!canCompleteCard(cardId, cards, edges)) {
      return null;
    }
    if (target.status === 'completed') return [...cards];
    return cards.map((c) =>
      c.id === cardId ? { ...c, status: 'completed', stage: undefined } : c
    );
  }

  // Marking incomplete cascades to downstream completed cards
  const descendants = getDescendantIds(cardId, edges);
  return cards.map((c) => {
    if (c.id === cardId || (descendants.has(c.id) && c.status === 'completed')) {
      return { ...c, status: 'incomplete', stage: undefined };
    }
    return c;
  });
}

/**
 * Returns incomplete upstream ancestors blocking `cardId` from being completed.
 * Parallel branches never appear here because only transitive ancestors block a card.
 */
export function getBlockingAncestors(
  cardId: string,
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[]
): FlowCard[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const ancestors = getAncestorIds(cardId, edges);
  const blockers: FlowCard[] = [];
  for (const ancId of ancestors) {
    const anc = byId.get(ancId);
    if (anc && anc.status !== 'completed') {
      blockers.push(anc);
    }
  }
  return blockers;
}

/**
 * Maps internal card fields (`status` + `stage`) to the canonical 4-state status
 * shared across UI, API, and MCP (`draft`, `in_progress`, `in_review`, `completed`).
 */
export function getUnifiedCardStatus(
  card: Pick<FlowCard, 'status' | 'stage'>,
  canComplete = false
): FlowUnifiedStatus {
  if (card.status === 'completed') return 'completed';
  if (card.stage === 'in-review') return 'in_review';
  if (card.stage === 'in-progress') return 'in_progress';
  if (card.stage === 'draft') return 'draft';
  return canComplete ? 'in_progress' : 'draft';
}

export function normalizeUnifiedStatusInput(raw: string): FlowUnifiedStatus | null {
  const normalized = raw.trim().toLowerCase().replace(/-/g, '_');
  if (normalized === 'completed' || normalized === 'done') return 'completed';
  if (normalized === 'in_review') return 'in_review';
  if (normalized === 'in_progress' || normalized === 'running') return 'in_progress';
  if (normalized === 'draft' || normalized === 'incomplete' || normalized === 'pending') {
    return 'draft';
  }
  return null;
}

export interface UnifiedStatusChange {
  card_id: string;
  status: FlowUnifiedStatus;
}

export type ApplyUnifiedStatusResult =
  | { ok: true; cards: FlowCard[] }
  | { ok: false; error: string; cardId: string; blockingCardIds?: string[] };

/**
 * Shared atomic status transition engine used by BOTH the canvas UI and MCP server.
 * - Enforces that a card can be completed only when every upstream ancestor is completed.
 * - Parallel branches never block each other.
 * - When setting multiple cards in one call, evaluates completions in topological order
 *   so completing a parent and child together in one atomic request succeeds cleanly.
 * - Moving a completed card back to draft / in_progress / in_review resets any completed
 *   downstream descendants to incomplete so the invariant never breaks.
 */
export function applyUnifiedCardStatuses(
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[],
  changes: readonly UnifiedStatusChange[]
): ApplyUnifiedStatusResult {
  let working: FlowCard[] = cards.map((c) => ({ ...c }));
  const cardIds = new Set(working.map((c) => c.id));

  for (const ch of changes) {
    if (!cardIds.has(ch.card_id)) {
      return {
        ok: false,
        cardId: ch.card_id,
        error: `Card "${ch.card_id}" does not exist in this flow. Call get_flow first to see valid card IDs.`,
      };
    }
  }

  // Apply non-completed transitions first, then completed transitions in topological order
  const nonComplete = changes.filter((c) => c.status !== 'completed');
  const toComplete = changes.filter((c) => c.status === 'completed');

  for (const ch of nonComplete) {
    const target = working.find((c) => c.id === ch.card_id)!;
    const stage: FlowCardStage =
      ch.status === 'in_review'
        ? 'in-review'
        : ch.status === 'in_progress'
          ? 'in-progress'
          : 'draft';

    if (target.status === 'completed') {
      const cascaded = applyCardStatus(working, edges, ch.card_id, 'incomplete');
      if (!cascaded) {
        return {
          ok: false,
          cardId: ch.card_id,
          error: `Could not reset card "${ch.card_id}".`,
        };
      }
      working = cascaded;
    }

    working = working.map((c) =>
      c.id === ch.card_id ? { ...c, status: 'incomplete', stage } : c
    );
  }

  if (toComplete.length > 0) {
    // Topological ordering of requested completions
    const order = orderFlowChain(working, edges);
    const rankMap = new Map(order.map((item, idx) => [item.card.id, idx]));
    const sortedCompletions = [...toComplete].sort(
      (a, b) => (rankMap.get(a.card_id) ?? 0) - (rankMap.get(b.card_id) ?? 0)
    );

    for (const ch of sortedCompletions) {
      const blockers = getBlockingAncestors(ch.card_id, working, edges);
      if (blockers.length > 0) {
        const blockerDesc = blockers
          .map((b) => `"${b.task || b.id}" (${b.id})`)
          .join(', ');
        return {
          ok: false,
          cardId: ch.card_id,
          blockingCardIds: blockers.map((b) => b.id),
          error: `Cannot complete card "${ch.card_id}" while upstream card(s) are incomplete: ${blockerDesc}. Complete upstream cards first or use in_review.`,
        };
      }
      const next = applyCardStatus(working, edges, ch.card_id, 'completed');
      if (!next) {
        return {
          ok: false,
          cardId: ch.card_id,
          error: `Cannot complete card "${ch.card_id}" because upstream prerequisites are incomplete.`,
        };
      }
      working = next;
    }
  }

  return { ok: true, cards: working };
}

export interface FlowDryRunWarning {
  code: 'merge_input_not_output' | 'missing_output' | 'parallel_siblings_same_tool';
  cardIds: string[];
  message: string;
}

/**
 * Analyzes a proposed flow graph for structural warnings during `create_flow(..., dry_run: true)`:
 * 1. Merge inputs whose upstream card is not an `output` card
 * 2. Work cards (non-output) that declare no output
 * 3. Parallel sibling cards sharing the same parent, tool, and account (suggests one card with steps)
 */
export function analyzeFlowDryRun(
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[]
): FlowDryRunWarning[] {
  const warnings: FlowDryRunWarning[] = [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();

  for (const c of cards) {
    incoming.set(c.id, []);
    outgoing.set(c.id, []);
  }
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    incoming.get(e.target)!.push(e.source);
    outgoing.get(e.source)!.push(e.target);
  }

  // 1. Merge inputs that are not output cards
  for (const card of cards) {
    const parents = incoming.get(card.id) ?? [];
    if (parents.length >= 2) {
      const nonOutputParents = parents
        .map((pid) => byId.get(pid)!)
        .filter((p) => p && p.tool !== 'output');
      for (const p of nonOutputParents) {
        warnings.push({
          code: 'merge_input_not_output',
          cardIds: [p.id, card.id],
          message: `Branch card "${p.task || p.id}" feeds merge "${card.task || card.id}" directly without an output card. End each branch in an output card before merging.`,
        });
      }
    }
  }

  // 2. Work cards with no output
  for (const card of cards) {
    if (card.tool === 'output') continue;
    const outs = getCardOutputs(card);
    if (outs.length === 0) {
      warnings.push({
        code: 'missing_output',
        cardIds: [card.id],
        message: `Work card "${card.task || card.id}" has no output. Name what this card produces.`,
      });
    }
  }

  // 3. Parallel sibling cards that should probably be one card with sub-steps
  for (const [parentId, children] of outgoing.entries()) {
    if (children.length < 2) continue;
    const groups = new Map<string, FlowCard[]>();
    for (const cid of children) {
      const child = byId.get(cid);
      if (!child || child.tool === 'output') continue;
      // Only flag siblings that have no distinct sub-branching of their own
      const childOut = outgoing.get(cid) ?? [];
      if (childOut.length > 1) continue;
      const key = `${child.tool}::${child.account ?? ''}`;
      const list = groups.get(key) ?? [];
      list.push(child);
      groups.set(key, list);
    }

    for (const [, group] of groups.entries()) {
      if (group.length >= 2) {
        warnings.push({
          code: 'parallel_siblings_same_tool',
          cardIds: group.map((c) => c.id),
          message: `Parallel cards after "${byId.get(parentId)?.task || parentId}" (${group.map((c) => `"${c.task || c.id}"`).join(', ')}) use the same tool (${group[0].tool})${group[0].account ? ` and account (${group[0].account})` : ''}. Consider combining them into one card with sub-steps.`,
        });
      }
    }
  }

  return warnings;
}

export interface CardVisualStatus {
  kind: FlowCardVisualKind;
  progress: number;
}

/**
 * Derives the top-right corner circular status glyph for a card:
 * - `completed`: solid green circle with white checkmark
 * - `in-review`: royal-blue 3/4 pie indicator (explicit review stage)
 * - `progress`: grey ring with live green fractional arc (incomplete card with >=1 done sub-step)
 * - `in-progress`: segmented dashed orange ring (current active frontier card or explicit stage)
 * - `ready`: solid hollow grey ring (queued card that already has sub-steps defined)
 * - `draft`: segmented dashed grey ring (queued / waiting upstream card or explicit draft stage)
 */
export function resolveCardVisualStatus(
  card: Pick<FlowCard, 'status' | 'stage' | 'steps'>,
  canComplete: boolean
): CardVisualStatus {
  if (card.status === 'completed') {
    return { kind: 'completed', progress: 1 };
  }

  if (card.stage === 'in-review') {
    return { kind: 'in-review', progress: 0.75 };
  }

  const steps = card.steps ?? [];
  if (steps.length > 0) {
    const doneCount = steps.filter((s) => s.status === 'done').length;
    if (doneCount > 0) {
      return {
        kind: 'progress',
        progress: doneCount / steps.length,
      };
    }
  }

  if (card.stage === 'in-progress') {
    return { kind: 'in-progress', progress: 0.5 };
  }

  if (card.stage === 'draft') {
    return { kind: 'draft', progress: 0 };
  }

  if (canComplete) {
    return { kind: 'in-progress', progress: 0.5 };
  }

  if (steps.length > 0) {
    return { kind: 'ready', progress: 0 };
  }

  return { kind: 'draft', progress: 0 };
}

/**
 * Prevents self-loops, duplicate wires, and backward cycles so flows remain one-directional.
 */
export function canConnectEdge(
  sourceId: string,
  targetId: string,
  edges: readonly FlowEdge[]
): boolean {
  if (!sourceId || !targetId || sourceId === targetId) return false;
  if (edges.some((e) => e.source === sourceId && e.target === targetId)) {
    return false;
  }

  const visited = new Set<string>();
  const stack = [targetId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === sourceId) return false;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const edge of edges) {
      if (edge.source === cur && !visited.has(edge.target)) {
        stack.push(edge.target);
      }
    }
  }

  return true;
}

/**
 * Orders cards into chain order with branch depth for the progress list.
 * Primary straight continuation keeps the current depth; emergency branches indent by +1.
 */
export function orderFlowChain(
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[]
): OrderedFlowItem[] {
  if (cards.length === 0) return [];

  const byId = new Map(cards.map((c) => [c.id, c]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  for (const card of cards) {
    inDegree.set(card.id, 0);
    outgoing.set(card.id, []);
  }

  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    outgoing.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  // Sort outgoing targets so straightest / topmost continuation stays primary
  for (const [sourceId, targets] of outgoing.entries()) {
    const src = byId.get(sourceId)!;
    targets.sort((aId, bId) => {
      const a = byId.get(aId)!;
      const b = byId.get(bId)!;
      const dyA = Math.abs(a.y - src.y);
      const dyB = Math.abs(b.y - src.y);
      if (Math.abs(dyA - dyB) > 24) return dyA - dyB;
      if (a.y !== b.y) return a.y - b.y;
      return a.x - b.x;
    });
  }

  const roots = cards
    .filter((c) => (inDegree.get(c.id) ?? 0) === 0)
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  const remainingIn = new Map(inDegree);
  const visited = new Set<string>();
  const ordered: OrderedFlowItem[] = [];

  const visit = (id: string, depth: number) => {
    if (visited.has(id)) return;
    const card = byId.get(id);
    if (!card) return;
    visited.add(id);
    ordered.push({ card, depth, index: ordered.length });

    const children = (outgoing.get(id) ?? []).filter((cid) => !visited.has(cid));
    const readyChildren: Array<{ childId: string; childDepth: number }> = [];
    children.forEach((childId, i) => {
      const nextRemaining = (remainingIn.get(childId) ?? 1) - 1;
      remainingIn.set(childId, nextRemaining);
      if (nextRemaining <= 0) {
        // Merge nodes pull back toward the parent branch depth rather than indenting deeper
        const isMerge = (inDegree.get(childId) ?? 0) > 1;
        const childDepth = isMerge
          ? Math.max(0, depth - 1)
          : i === 0
            ? depth
            : Math.min(depth + 1, 3);
        readyChildren.push({ childId, childDepth });
      }
    });

    for (const { childId, childDepth } of readyChildren) {
      visit(childId, childDepth);
    }
  };

  for (const root of roots) {
    visit(root.id, 0);
  }

  // Append any remaining cards (e.g. if a malformed cycle existed in external data)
  const remaining = cards
    .filter((c) => !visited.has(c.id))
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  for (const card of remaining) {
    visit(card.id, 0);
  }

  return ordered;
}

/**
 * Index of the current step in the ordered progress list:
 * first incomplete card, or last card if every card is complete.
 */
export function getCurrentStepIndex(items: readonly OrderedFlowItem[]): number {
  if (items.length === 0) return -1;
  const firstIncomplete = items.findIndex((it) => it.card.status !== 'completed');
  return firstIncomplete === -1 ? items.length - 1 : firstIncomplete;
}

/**
 * Compact, single-line short form of a card's task for the progress list.
 */
export function formatShortTaskLabel(task: string, maxChars = 34): string {
  const clean = task.trim().replace(/\s+/g, ' ');
  if (!clean) return 'untitled step';
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxChars * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trimEnd()}…`;
}

/**
 * Adds a new sub-step inside a card. If no step is currently active (orange ring),
 * the new step starts as `active`; otherwise it starts as `pending` (grey ring).
 */
export function appendCardSubStep(
  steps: readonly FlowSubStep[] | undefined,
  rawText: string,
  id?: string
): FlowSubStep[] {
  const text = rawText.trim();
  const current = steps ? [...steps] : [];
  if (!text) return current;
  const hasActive = current.some((s) => s.status === 'active');
  const nextStatus: FlowSubStepStatus = hasActive ? 'pending' : 'active';
  return [
    ...current,
    {
      id: id ?? `st-${crypto.randomUUID().slice(0, 8)}`,
      text,
      status: nextStatus,
    },
  ];
}

/**
 * Cycles a sub-step's status ring:
 * - active (dashed orange) -> done (green check) and auto-promotes next pending step to active
 * - pending (dashed grey) -> active (dashed orange)
 * - done (green check) -> pending (dashed grey)
 */
export function cycleCardSubStep(
  steps: readonly FlowSubStep[] | undefined,
  stepId: string
): FlowSubStep[] {
  if (!steps || steps.length === 0) return [];
  let promotedNext = false;
  const updated = steps.map((step) => {
    if (step.id !== stepId) return step;
    if (step.status === 'active') {
      promotedNext = true;
      return { ...step, status: 'done' as const };
    }
    if (step.status === 'pending') {
      return { ...step, status: 'active' as const };
    }
    return { ...step, status: 'pending' as const };
  });

  if (promotedNext && !updated.some((s) => s.status === 'active')) {
    const nextPendingIdx = updated.findIndex((s) => s.status === 'pending');
    if (nextPendingIdx !== -1) {
      updated[nextPendingIdx] = { ...updated[nextPendingIdx], status: 'active' };
    }
  }
  return updated;
}

/**
 * Outside collapsed card view shows at most the top 3 sub-steps.
 */
export function getCollapsedStepsPreview(
  steps: readonly FlowSubStep[] | undefined,
  limit = 3
): { visible: FlowSubStep[]; hiddenCount: number } {
  if (!steps || steps.length === 0) {
    return { visible: [], hiddenCount: 0 };
  }
  return {
    visible: steps.slice(0, limit),
    hiddenCount: Math.max(0, steps.length - limit),
  };
}

/**
 * Only widen the card on single-click expand when the task text is long enough
 * to benefit from extra room to show it all comfortably.
 */
export function shouldCardWidenOnExpand(task: string): boolean {
  const clean = task.trim();
  return clean.length > 56 || clean.includes('\n');
}

/**
 * Checks whether any two cards overlap their visual bounding boxes.
 */
export function hasCardOverlap(cards: readonly FlowCard[]): boolean {
  const padX = 24;
  const padY = 24;
  for (let i = 0; i < cards.length; i++) {
    const a = cards[i];
    const ah = a.actionable_step ? CARD_MIN_HEIGHT + 58 : CARD_MIN_HEIGHT;
    for (let j = i + 1; j < cards.length; j++) {
      const b = cards[j];
      const bh = b.actionable_step ? CARD_MIN_HEIGHT + 58 : CARD_MIN_HEIGHT;
      const overlapX = a.x < b.x + CARD_WIDTH + padX && a.x + CARD_WIDTH + padX > b.x;
      const overlapY = a.y < b.y + bh + padY && a.y + ah + padY > b.y;
      if (overlapX && overlapY) return true;
    }
  }
  return false;
}

/**
 * Computes a clean, guaranteed non-overlapping left-to-right DAG layout with
 * full support for parallel branches, nested branches, and merges.
 *
 * - Cards placed by hand (`manualPosition: true`) stay at their exact `(x, y)` when
 *   `preserveManual` is true (default).
 * - Automatic cards are assigned left-to-right topological columns and vertical
 *   branch lanes proportional to nested subtree width so nested branches never overlap.
 */
export function layoutFlowCards(
  cards: readonly FlowCard[],
  edges: readonly FlowEdge[],
  originOrOptions:
    | { x: number; y: number }
    | { preserveManual?: boolean; origin?: { x: number; y: number } } = {
    x: 80,
    y: 180,
  },
  options?: { preserveManual?: boolean }
): FlowCard[] {
  if (cards.length === 0) return [];
  const origin =
    'x' in originOrOptions
      ? originOrOptions
      : (originOrOptions.origin ?? { x: 80, y: 180 });
  const preserveManual =
    options?.preserveManual ??
    ('x' in originOrOptions ? undefined : originOrOptions.preserveManual) ??
    true;

  const byId = new Map(cards.map((c) => [c.id, c]));
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const c of cards) {
    incoming.set(c.id, []);
    outgoing.set(c.id, []);
    inDegree.set(c.id, 0);
  }
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    outgoing.get(e.source)!.push(e.target);
    incoming.get(e.target)!.push(e.source);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  // Kahn's topological sort + longest-path column rank so every edge flows left -> right
  const topo: string[] = [];
  const queue: string[] = cards
    .filter((c) => (inDegree.get(c.id) ?? 0) === 0)
    .map((c) => c.id);
  const remIn = new Map(inDegree);

  while (queue.length > 0) {
    const id = queue.shift()!;
    topo.push(id);
    for (const childId of outgoing.get(id) ?? []) {
      const nextDeg = (remIn.get(childId) ?? 1) - 1;
      remIn.set(childId, nextDeg);
      if (nextDeg === 0) queue.push(childId);
    }
  }
  for (const c of cards) {
    if (!topo.includes(c.id)) topo.push(c.id);
  }

  const rank = new Map<string, number>();
  for (const id of topo) {
    const parents = incoming.get(id) ?? [];
    if (parents.length === 0) {
      rank.set(id, 0);
    } else {
      const maxParentRank = Math.max(...parents.map((pid) => rank.get(pid) ?? 0));
      rank.set(id, maxParentRank + 1);
    }
  }

  // Compute vertical branch span bottom-up so nested forks reserve exact lanes before merges
  const spanMemo = new Map<string, number>();
  const computeBranchSpan = (id: string, visiting = new Set<string>()): number => {
    const cached = spanMemo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 1;
    visiting.add(id);

    const children = outgoing.get(id) ?? [];
    const nonMergeChildren = children.filter(
      (cid) => (incoming.get(cid)?.length ?? 0) <= 1
    );
    if (nonMergeChildren.length === 0) {
      spanMemo.set(id, 1);
      return 1;
    }
    const total = nonMergeChildren.reduce(
      (acc, cid) => acc + computeBranchSpan(cid, new Set(visiting)),
      0
    );
    const span = Math.max(1, total);
    spanMemo.set(id, span);
    return span;
  };

  for (const id of topo) {
    computeBranchSpan(id);
  }

  const lane = new Map<string, number>();
  const byCol = new Map<number, string[]>();
  for (const id of topo) {
    const col = rank.get(id) ?? 0;
    const list = byCol.get(col) ?? [];
    list.push(id);
    byCol.set(col, list);
  }

  let nextRootStart = 0;
  const roots = topo.filter((id) => (incoming.get(id)?.length ?? 0) === 0);
  for (const rootId of roots) {
    const span = spanMemo.get(rootId) ?? 1;
    lane.set(rootId, nextRootStart + (span - 1) / 2);
    nextRootStart += span;
  }

  const cols = Array.from(byCol.keys()).sort((a, b) => a - b);
  for (const col of cols) {
    const colIds = byCol.get(col) ?? [];

    for (const id of colIds) {
      if (lane.has(id)) continue;
      const parents = incoming.get(id) ?? [];
      if (parents.length >= 2) {
        const avg =
          parents.reduce((sum, pid) => sum + (lane.get(pid) ?? 0), 0) /
          parents.length;
        lane.set(id, avg);
      } else if (parents.length === 1) {
        lane.set(id, lane.get(parents[0]) ?? 0);
      } else {
        lane.set(id, nextRootStart);
        nextRootStart += 1;
      }
    }

    for (const id of colIds) {
      const parentLane = lane.get(id) ?? 0;
      const nonMergeChildren = (outgoing.get(id) ?? []).filter(
        (cid) => (incoming.get(cid)?.length ?? 0) <= 1
      );
      if (nonMergeChildren.length === 0) continue;

      if (nonMergeChildren.length === 1) {
        if (!lane.has(nonMergeChildren[0])) {
          lane.set(nonMergeChildren[0], parentLane);
        }
      } else {
        const totalSpan = nonMergeChildren.reduce(
          (acc, cid) => acc + (spanMemo.get(cid) ?? 1),
          0
        );
        let cursor = parentLane - (totalSpan - 1) / 2;
        for (const cid of nonMergeChildren) {
          const childSpan = spanMemo.get(cid) ?? 1;
          lane.set(cid, cursor + (childSpan - 1) / 2);
          cursor += childSpan;
        }
      }
    }
  }

  let minLane = Infinity;
  for (const val of lane.values()) {
    if (val < minLane) minLane = val;
  }
  if (!Number.isFinite(minLane)) minLane = 0;

  const placed = new Map<string, { x: number; y: number }>();
  const manualBoxes: Array<{ id: string; x: number; y: number; h: number }> = [];
  if (preserveManual) {
    for (const c of cards) {
      if (c.manualPosition) {
        const h = c.actionable_step ? CARD_MIN_HEIGHT + 58 : CARD_MIN_HEIGHT;
        placed.set(c.id, { x: c.x, y: c.y });
        manualBoxes.push({ id: c.id, x: c.x, y: c.y, h });
      }
    }
  }

  const collidesWithManual = (x: number, y: number, h: number): boolean => {
    const padX = 24;
    const padY = 24;
    for (const m of manualBoxes) {
      const ox = x < m.x + CARD_WIDTH + padX && x + CARD_WIDTH + padX > m.x;
      const oy = y < m.y + m.h + padY && y + h + padY > m.y;
      if (ox && oy) return true;
    }
    return false;
  };

  for (const col of cols) {
    const colIds = (byCol.get(col) ?? []).filter((id) => !placed.has(id));
    colIds.sort((a, b) => (lane.get(a) ?? 0) - (lane.get(b) ?? 0));

    let lastBottom = -Infinity;
    for (const id of colIds) {
      const card = byId.get(id)!;
      const cardH = card.actionable_step ? CARD_MIN_HEIGHT + 58 : CARD_MIN_HEIGHT;
      const x = Math.round(origin.x + col * CARD_HORIZONTAL_PITCH);
      let y = Math.round(origin.y + ((lane.get(id) ?? 0) - minLane) * CARD_VERTICAL_PITCH);

      if (y < lastBottom + 44) {
        y = Math.round(lastBottom + 44);
      }

      let guard = 0;
      while (collidesWithManual(x, y, cardH) && guard < 24) {
        y += CARD_VERTICAL_PITCH;
        guard += 1;
      }

      placed.set(id, { x, y });
      lastBottom = y + cardH;
    }
  }

  return cards.map((card) => {
    const pos = placed.get(card.id);
    if (!pos) return card;
    return { ...card, x: pos.x, y: pos.y };
  });
}

/**
 * Finds a clean, non-overlapping coordinate for a newly added card at the end of the chain.
 */
export function computeNewCardPosition(
  existingCards: readonly FlowCard[],
  fallbackCenter?: { x: number; y: number }
): { x: number; y: number } {
  if (existingCards.length === 0) {
    return {
      x: Math.round(fallbackCenter?.x ?? 120),
      y: Math.round(fallbackCenter?.y ?? 200),
    };
  }

  const rightmost = existingCards.reduce((best, card) =>
    card.x > best.x ? card : best
  );

  const x = Math.round(rightmost.x + CARD_HORIZONTAL_PITCH);
  let y = Math.round(rightmost.y);

  for (let guard = 0; guard < 12; guard++) {
    const collides = existingCards.some(
      (c) =>
        Math.abs(c.x - x) < CARD_WIDTH + 32 &&
        Math.abs(c.y - y) < CARD_MIN_HEIGHT + 40
    );
    if (!collides) break;
    y += CARD_VERTICAL_PITCH;
  }

  return { x, y };
}

/**
 * Collects unique one-word account names present across flows + defaults.
 */
export function collectAccounts(
  flows: readonly FlowProject[],
  savedAccounts: readonly string[] = []
): string[] {
  const seen = new Set<string>();
  const add = (raw?: string) => {
    if (!raw) return;
    const clean = sanitizeAccountName(raw);
    if (clean) seen.add(clean);
  };
  for (const a of DEFAULT_ACCOUNTS) add(a);
  for (const a of savedAccounts) add(a);
  for (const flow of flows) {
    for (const card of flow.cards) {
      add(card.account);
    }
  }
  return Array.from(seen);
}

/**
 * Clean open-source starter flow (zero hardcoded personal accounts or private details).
 */
export function createStarterFlows(): FlowProject[] {
  const now = new Date().toISOString();

  const rawCards: Omit<FlowCard, 'id' | 'x' | 'y'>[] = [
    {
      tool: 'brain',
      task: 'define goals and acceptance criteria',
      status: 'completed',
      type: ['markdown'],
      output: { name: 'brief.md', format: 'any-text' },
    },
    {
      tool: 'claude-code',
      task: 'build core prototype and tests',
      status: 'incomplete',
      type: ['python'],
      actionable_step: 'run the test suite and check edge cases',
      output: { name: 'prototype.zip', format: 'zip' },
    },
    {
      tool: 'hand',
      task: 'share build and collect review notes',
      status: 'incomplete',
      output: { name: 'notes.md', format: 'any-text' },
    },
    {
      tool: 'output',
      task: 'release bundle',
      status: 'incomplete',
      outputs: [
        { name: 'release.zip', format: 'zip' },
        { name: 'changelog.md', format: 'any-text' },
      ],
    },
  ];

  const cards: FlowCard[] = rawCards.map((card, i) => ({
    id: `c-${i + 1}`,
    ...card,
    x: 80 + i * CARD_HORIZONTAL_PITCH,
    y: 190,
  }));

  const edges: FlowEdge[] = [];
  for (let i = 0; i < cards.length - 1; i++) {
    edges.push({
      id: `e-${i + 1}`,
      source: cards[i].id,
      target: cards[i + 1].id,
    });
  }

  const starterFlow: FlowProject = {
    id: 'flow-starter',
    name: 'starter flow',
    slug: 'starter-flow',
    cards,
    edges,
    viewport: { x: 48, y: -24, zoom: 0.88 },
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  return [starterFlow];
}

/**
 * Blank flow starts empty — nothing is pre-placed.
 */
export function createBlankFlowProject(
  name: string,
  existing: readonly FlowProject[]
): FlowProject {
  const now = new Date().toISOString();
  const baseSlug = slugifyName(name);
  let slug = baseSlug;
  let counter = 2;
  while (existing.some((f) => f.slug === slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  return {
    id: `flow-${crypto.randomUUID().slice(0, 8)}`,
    name: name.trim() || 'untitled flow',
    slug,
    cards: [],
    edges: [],
    viewport: { x: 80, y: 80, zoom: 0.92 },
    createdAt: now,
    updatedAt: now,
  };
}

// =========================================================================
// LEGACY MIGRATION (ZERO DATA LOSS)
// =========================================================================

interface LegacyNodeLike {
  id?: string;
  kind?: string;
  title?: string;
  subtitle?: string;
  notes?: string;
  x?: number;
  y?: number;
  status?: string;
  model?: string;
  workKind?: string;
  artifacts?: string[];
  brainKind?: string;
  manualKind?: string;
  decisionPrompt?: string;
  // Already-new fields
  tool?: unknown;
  task?: unknown;
  type?: unknown;
  account?: unknown;
  input?: unknown;
  output?: unknown;
  outputs?: unknown;
  actionable_step?: unknown;
  steps?: unknown;
  stage?: unknown;
  manualPosition?: unknown;
}

interface LegacyEdgeLike {
  id?: string;
  source?: string;
  target?: string;
}

interface LegacyProjectLike {
  id?: string;
  name?: string;
  slug?: string;
  cards?: unknown[];
  nodes?: unknown[];
  edges?: LegacyEdgeLike[];
  viewport?: { x?: number; y?: number; zoom?: number };
  version?: unknown;
  deletedAt?: unknown;
  createdAt?: string;
  updatedAt?: string;
}

function mapLegacyTool(node: LegacyNodeLike): FlowToolId {
  if (isFlowToolId(node.tool)) return node.tool;
  if (node.kind === 'brain' || node.kind === 'manual' || node.kind === 'decision') {
    return 'brain';
  }
  switch (node.model) {
    case 'claude-cowork':
      return 'claude-cowork';
    case 'claude-code':
      return 'claude-code';
    case 'gemini-aistudio':
    case 'gemini-chat':
      return 'aistudio';
    case 'gemini-antigravity':
      return 'antigravity';
    default:
      return 'claude-code';
  }
}

function mapLegacyTaskTypes(node: LegacyNodeLike): TaskTypeId[] | undefined {
  if (Array.isArray(node.type)) {
    const valid = node.type.filter(isTaskTypeId);
    return valid.length > 0 ? valid : undefined;
  }
  switch (node.workKind) {
    case 'markdown':
      return ['markdown'];
    case 'python':
      return ['python'];
    case 'skill':
    case 'using-skills':
      return ['skill-creation'];
    case 'video':
      return ['video'];
    case 'website':
      return ['website'];
    case 'research':
      return ['research'];
    default:
      return undefined;
  }
}

function sanitizeArtifact(raw: unknown): FlowArtifact | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as { name?: unknown; format?: unknown };
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return undefined;
  const format = isOutputFormatId(obj.format)
    ? obj.format
    : inferOutputFormat(name);
  return { name, format };
}

/**
 * Migrates any flow project (current minimal JSON or legacy v1/v2 `nodes` format)
 * without losing any user data.
 *
 * Mapping for legacy non-card nodes:
 * - `output` nodes: if fed by a single producer without an `output`, fold artifact
 *   onto the producer card and bridge incoming -> outgoing edges cleanly; any extra
 *   artifacts or standalone output gates become a `brain` card carrying that `output`.
 * - `decision` nodes: become a `brain` card preserving `title`, `decisionPrompt` as
 *   `actionable_step`, and all outgoing branch edges (without labels).
 */
export function migrateFlowProject(raw: unknown): FlowProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const proj = raw as LegacyProjectLike;
  const now = new Date().toISOString();

  const id = typeof proj.id === 'string' && proj.id ? proj.id : `flow-${crypto.randomUUID().slice(0, 8)}`;
  const name = typeof proj.name === 'string' && proj.name.trim() ? proj.name.trim() : 'untitled flow';
  const slug = typeof proj.slug === 'string' && proj.slug ? proj.slug : slugifyName(name);
  const viewport = {
    x: typeof proj.viewport?.x === 'number' && Number.isFinite(proj.viewport.x) ? proj.viewport.x : 60,
    y: typeof proj.viewport?.y === 'number' && Number.isFinite(proj.viewport.y) ? proj.viewport.y : 80,
    zoom:
      typeof proj.viewport?.zoom === 'number' && Number.isFinite(proj.viewport.zoom)
        ? Math.min(1.5, Math.max(0.4, proj.viewport.zoom))
        : 0.85,
  };

  // Already in minimal `cards` schema
  if (Array.isArray(proj.cards)) {
    const cards: FlowCard[] = [];
    for (const item of proj.cards) {
      if (!item || typeof item !== 'object') continue;
      const c = item as LegacyNodeLike;
      const cid = typeof c.id === 'string' && c.id ? c.id : `c-${cards.length + 1}`;
      const tool = isFlowToolId(c.tool) ? c.tool : 'brain';
      const task = typeof c.task === 'string' ? c.task : '';
      const status: FlowCardStatus = c.status === 'completed' ? 'completed' : 'incomplete';
      const stage = status === 'incomplete' && isFlowCardStage(c.stage) ? c.stage : undefined;
      const type = Array.isArray(c.type) ? c.type.filter(isTaskTypeId) : undefined;
      const account =
        tool === 'output'
          ? undefined
          : typeof c.account === 'string'
            ? sanitizeAccountName(c.account)
            : undefined;
      const input = sanitizeArtifact(c.input);
      const output = sanitizeArtifact(c.output);
      const outputs = Array.isArray(c.outputs)
        ? c.outputs.map(sanitizeArtifact).filter((a): a is FlowArtifact => Boolean(a))
        : undefined;
      const actionable_step =
        typeof c.actionable_step === 'string' && c.actionable_step.trim()
          ? c.actionable_step.trim()
          : undefined;
      const steps: FlowSubStep[] | undefined = Array.isArray(c.steps)
        ? c.steps
            .filter(
              (s): s is { id?: unknown; text?: unknown; status?: unknown } =>
                Boolean(s && typeof s === 'object')
            )
            .map((s, idx) => ({
              id: typeof s.id === 'string' && s.id ? s.id : `st-${cid}-${idx + 1}`,
              text: typeof s.text === 'string' ? s.text.trim() : '',
              status: isFlowSubStepStatus(s.status) ? s.status : 'pending',
            }))
            .filter((s) => s.text.length > 0)
        : undefined;
      const manualPosition = c.manualPosition === true ? true : undefined;
      cards.push({
        id: cid,
        tool,
        task,
        status,
        ...(stage ? { stage } : {}),
        ...(type && type.length > 0 ? { type } : {}),
        ...(account ? { account } : {}),
        ...(input ? { input } : {}),
        ...(output ? { output } : {}),
        ...(outputs && outputs.length > 0 ? { outputs } : {}),
        ...(actionable_step ? { actionable_step } : {}),
        ...(steps && steps.length > 0 ? { steps } : {}),
        ...(manualPosition ? { manualPosition } : {}),
        x: typeof c.x === 'number' && Number.isFinite(c.x) ? c.x : 80 + cards.length * CARD_HORIZONTAL_PITCH,
        y: typeof c.y === 'number' && Number.isFinite(c.y) ? c.y : 190,
      });
    }

    const cardIds = new Set(cards.map((c) => c.id));
    const edges: FlowEdge[] = [];
    for (const rawEdge of proj.edges ?? []) {
      if (
        rawEdge &&
        typeof rawEdge.source === 'string' &&
        typeof rawEdge.target === 'string' &&
        cardIds.has(rawEdge.source) &&
        cardIds.has(rawEdge.target) &&
        canConnectEdge(rawEdge.source, rawEdge.target, edges)
      ) {
        edges.push({
          id: typeof rawEdge.id === 'string' && rawEdge.id ? rawEdge.id : `e-${edges.length + 1}`,
          source: rawEdge.source,
          target: rawEdge.target,
        });
      }
    }

    const laidOutCards = hasCardOverlap(cards)
      ? layoutFlowCards(cards, edges, undefined, { preserveManual: false })
      : cards;
    return {
      id,
      name,
      slug,
      cards: laidOutCards,
      edges,
      viewport,
      version: typeof proj.version === 'number' && Number.isFinite(proj.version) ? proj.version : 1,
      deletedAt: typeof proj.deletedAt === 'string' ? proj.deletedAt : null,
      createdAt: proj.createdAt ?? now,
      updatedAt: proj.updatedAt ?? now,
    };
  }

  // Legacy `nodes` array -> zero-loss migration
  if (!Array.isArray(proj.nodes)) return null;

  const legacyNodes = proj.nodes.filter(
    (n): n is LegacyNodeLike => Boolean(n && typeof n === 'object')
  );
  const rawEdges: FlowEdge[] = (proj.edges ?? [])
    .filter(
      (e): e is { id?: string; source: string; target: string } =>
        Boolean(e && typeof e.source === 'string' && typeof e.target === 'string')
    )
    .map((e, i) => ({
      id: typeof e.id === 'string' && e.id ? e.id : `e-m-${i + 1}`,
      source: e.source,
      target: e.target,
    }));

  const foldedOutputIds = new Set<string>();
  const cardMap = new Map<string, FlowCard>();

  // First pass: convert all non-output nodes
  for (const n of legacyNodes) {
    if (n.kind === 'output') continue;
    const cid = typeof n.id === 'string' && n.id ? n.id : `c-${cardMap.size + 1}`;
    const task = (typeof n.title === 'string' ? n.title.trim() : '') || 'untitled step';
    const status: FlowCardStatus = n.status === 'done' || n.status === 'completed' ? 'completed' : 'incomplete';
    const type = mapLegacyTaskTypes(n);
    const noteText = [n.decisionPrompt, n.notes]
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .join(' — ')
      .trim();

    cardMap.set(cid, {
      id: cid,
      tool: mapLegacyTool(n),
      task,
      status,
      ...(type ? { type } : {}),
      ...(noteText ? { actionable_step: noteText } : {}),
      x: typeof n.x === 'number' ? n.x : 80,
      y: typeof n.y === 'number' ? n.y : 190,
    });
  }

  // Second pass: fold single-producer legacy `output` nodes onto their producer card,
  // or keep standalone output nodes as brain cards so zero data is lost
  let workingEdges = [...rawEdges];

  for (const n of legacyNodes) {
    if (n.kind !== 'output' || !n.id) continue;
    const incoming = workingEdges.filter((e) => e.target === n.id);
    const outgoing = workingEdges.filter((e) => e.source === n.id);
    const artifacts = Array.isArray(n.artifacts)
      ? n.artifacts.map((a) => String(a).trim()).filter(Boolean)
      : [];
    const primaryArtifactName = artifacts[0] || n.title?.trim() || 'output';
    const artifactObj: FlowArtifact = {
      name: primaryArtifactName,
      format: inferOutputFormat(primaryArtifactName),
    };

    if (incoming.length === 1 && cardMap.has(incoming[0].source)) {
      const producer = cardMap.get(incoming[0].source)!;
      if (!producer.output) {
        producer.output = artifactObj;
        if (artifacts.length > 1) {
          const extras = artifacts.slice(1).join(', ');
          producer.actionable_step = producer.actionable_step
            ? `${producer.actionable_step} · ${extras}`
            : extras;
        }
        foldedOutputIds.add(n.id);
        // Re-bridge edges: producer -> each downstream target of the output gate
        const nextEdges: FlowEdge[] = workingEdges.filter(
          (e) => e.source !== n.id && e.target !== n.id
        );
        for (const outEdge of outgoing) {
          if (canConnectEdge(producer.id, outEdge.target, nextEdges)) {
            nextEdges.push({
              id: `e-bridge-${producer.id}-${outEdge.target}`,
              source: producer.id,
              target: outEdge.target,
            });
          }
        }
        workingEdges = nextEdges;
        continue;
      }
    }

    // Fallback: keep as a clean card carrying its output
    cardMap.set(n.id, {
      id: n.id,
      tool: 'brain',
      task: n.title?.trim() || primaryArtifactName,
      status: n.status === 'done' || n.status === 'completed' ? 'completed' : 'incomplete',
      output: artifactObj,
      ...(artifacts.length > 1 ? { actionable_step: artifacts.slice(1).join(', ') } : {}),
      x: typeof n.x === 'number' ? n.x : 80,
      y: typeof n.y === 'number' ? n.y : 190,
    });
  }

  const cards = Array.from(cardMap.values());
  const validIds = new Set(cards.map((c) => c.id));
  const cleanEdges: FlowEdge[] = [];
  for (const e of workingEdges) {
    if (
      validIds.has(e.source) &&
      validIds.has(e.target) &&
      canConnectEdge(e.source, e.target, cleanEdges)
    ) {
      cleanEdges.push({ id: e.id, source: e.source, target: e.target });
    }
  }

  // Always auto-layout migrated legacy flows so overlapping chaos is eliminated
  const laidOut = layoutFlowCards(cards, cleanEdges);

  return {
    id,
    name,
    slug,
    cards: laidOut,
    edges: cleanEdges,
    viewport: { x: 48, y: 80, zoom: 0.85 },
    createdAt: proj.createdAt ?? now,
    updatedAt: proj.updatedAt ?? now,
  };
}

/**
 * Strips internal UI-only noise and exports the exact minimal JSON card array for inspection/storage.
 */
export function toMinimalCardJson(card: FlowCard): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: card.id,
    tool: card.tool,
    task: card.task,
    status: card.status,
  };
  if (card.stage) out.stage = card.stage;
  if (card.type && card.type.length > 0) out.type = card.type;
  if (card.account && card.tool !== 'output') out.account = card.account;
  if (card.input) out.input = card.input;
  if (card.output) out.output = card.output;
  if (card.outputs && card.outputs.length > 0) out.outputs = card.outputs;
  if (card.actionable_step) out.actionable_step = card.actionable_step;
  if (card.steps && card.steps.length > 0) out.steps = card.steps;
  if (card.manualPosition) out.manualPosition = true;
  out.x = card.x;
  out.y = card.y;
  return out;
}
