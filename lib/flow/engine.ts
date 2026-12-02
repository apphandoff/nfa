import { slugifyName } from '@/lib/slug';
import type {
  FlowEdge,
  FlowNode,
  FlowNodeKind,
  FlowProject,
} from '@/lib/flow/types';

export type NodeReadinessState = 'blocked' | 'ready' | 'handed_off' | 'done';

export interface NodeReadiness {
  state: NodeReadinessState;
  /** Output nodes that feed into this node and are NOT yet marked green/done */
  blockedByOutputs: FlowNode[];
  /** Non-output upstream prerequisites not yet done (soft dependency) */
  waitingUpstream: FlowNode[];
  /** True if all upstream Output gates are satisfied */
  gatesClear: boolean;
}

export interface FlowProgressSummary {
  total: number;
  done: number;
  handedOff: number;
  blocked: number;
  ready: number;
  percent: number;
  isComplete: boolean;
}

/**
 * Pure dependency-gating engine for `[flow]`:
 * - If a node is already `done`, it is green (`done`).
 * - Otherwise, if ANY incoming edge comes from an `output` node (or is marked
 *   `isOutputGate`) whose status !== 'done', this node is strictly `blocked`
 *   ("that agent can't work unless this one has created those outputs").
 * - If the node itself is an `output` node whose upstream producing agent/manual
 *   step is still `idle`, it stays `ready` (user can still mark it received if
 *   they grabbed the artifact manually) while tracking `waitingUpstream`.
 * - If not blocked and status === 'handed_off', returns `handed_off`.
 * - Otherwise returns `ready`.
 */
export function getNodeReadiness(
  nodeId: string,
  nodes: readonly FlowNode[],
  edges: readonly FlowEdge[]
): NodeReadiness {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const target = byId.get(nodeId);
  if (!target) {
    return {
      state: 'ready',
      blockedByOutputs: [],
      waitingUpstream: [],
      gatesClear: true,
    };
  }

  const incomingEdges = edges.filter((e) => e.target === nodeId);
  const blockedByOutputs: FlowNode[] = [];
  const waitingUpstream: FlowNode[] = [];

  for (const edge of incomingEdges) {
    const src = byId.get(edge.source);
    if (!src) continue;

    if (src.status !== 'done') {
      if (src.kind === 'output' || edge.isOutputGate) {
        blockedByOutputs.push(src);
      } else {
        waitingUpstream.push(src);
      }
    }
  }

  const gatesClear = blockedByOutputs.length === 0;

  if (target.status === 'done') {
    return {
      state: 'done',
      blockedByOutputs,
      waitingUpstream,
      gatesClear,
    };
  }

  if (!gatesClear) {
    return {
      state: 'blocked',
      blockedByOutputs,
      waitingUpstream,
      gatesClear: false,
    };
  }

  if (target.status === 'handed_off') {
    return {
      state: 'handed_off',
      blockedByOutputs: [],
      waitingUpstream,
      gatesClear: true,
    };
  }

  return {
    state: 'ready',
    blockedByOutputs: [],
    waitingUpstream,
    gatesClear: true,
  };
}

/**
 * Checks whether connecting `sourceId -> targetId` would create a cycle or duplicate edge.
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

  // DFS from targetId to see if sourceId is reachable (cycle prevention)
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
 * Returns nodes that are currently actionable (ready or handed off, not blocked, not done).
 */
export function getNextActionNodes(
  nodes: readonly FlowNode[],
  edges: readonly FlowEdge[]
): FlowNode[] {
  return nodes.filter((node) => {
    const r = getNodeReadiness(node.id, nodes, edges);
    return r.state === 'ready' || r.state === 'handed_off';
  });
}

/**
 * Computes progress summary across a flow.
 */
export function getFlowProgress(
  nodes: readonly FlowNode[],
  edges: readonly FlowEdge[]
): FlowProgressSummary {
  const total = nodes.length;
  let done = 0;
  let handedOff = 0;
  let blocked = 0;
  let ready = 0;

  for (const node of nodes) {
    const r = getNodeReadiness(node.id, nodes, edges);
    if (r.state === 'done') done++;
    else if (r.state === 'handed_off') handedOff++;
    else if (r.state === 'blocked') blocked++;
    else ready++;
  }

  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return {
    total,
    done,
    handedOff,
    blocked,
    ready,
    percent,
    isComplete: total > 0 && done === total,
  };
}

/**
 * Computes a clean, non-overlapping coordinate when spawning a child step
 * or parallel branch from an existing node.
 */
export function computeChildPosition(
  source: FlowNode,
  existingNodes: readonly FlowNode[],
  existingEdges: readonly FlowEdge[],
  kind: FlowNodeKind
): { x: number; y: number } {
  const siblings = existingEdges.filter((e) => e.source === source.id);
  const dx = kind === 'output' ? 330 : 350;
  const baseX = source.x + dx;

  // Fan branches symmetrically vertically around source.y
  const verticalStep = 190;
  const siblingIndex = siblings.length;
  const offsetIndex =
    siblingIndex === 0
      ? 0
      : siblingIndex % 2 === 1
        ? Math.ceil(siblingIndex / 2)
        : -Math.ceil(siblingIndex / 2);

  let candidateY = source.y + offsetIndex * verticalStep;

  // Nudge down if another node sits too close to candidate
  for (let guard = 0; guard < 10; guard++) {
    const collides = existingNodes.some(
      (n) => Math.abs(n.x - baseX) < 180 && Math.abs(n.y - candidateY) < 120
    );
    if (!collides) break;
    candidateY += verticalStep;
  }

  return { x: Math.round(baseX), y: Math.round(candidateY) };
}

/**
 * Returns IDs of downstream nodes that were previously blocked by `outputNodeId`
 * and will immediately unlock when `outputNodeId` becomes `done`.
 */
export function getNewlyUnlockedNodeIds(
  outputNodeId: string,
  nodes: readonly FlowNode[],
  edges: readonly FlowEdge[]
): string[] {
  const beforeBlocked = new Set<string>();
  for (const node of nodes) {
    const r = getNodeReadiness(node.id, nodes, edges);
    if (
      r.state === 'blocked' &&
      r.blockedByOutputs.some((b) => b.id === outputNodeId)
    ) {
      beforeBlocked.add(node.id);
    }
  }

  if (beforeBlocked.size === 0) return [];

  const simulatedNodes = nodes.map((n) =>
    n.id === outputNodeId ? { ...n, status: 'done' as const } : n
  );

  const unlocked: string[] = [];
  for (const id of beforeBlocked) {
    const after = getNodeReadiness(id, simulatedNodes, edges);
    if (after.gatesClear) {
      unlocked.push(id);
    }
  }

  return unlocked;
}

/**
 * Default starter project grounded directly in the user's real multi-agent creative
 * workflow (Claude Code + Gemini Antigravity + Output artifact gates + Brain review +
 * Decision branch + GitHub/Vercel ship).
 */
export function createStarterFlows(): FlowProject[] {
  const now = new Date().toISOString();

  const editxFlow: FlowProject = {
    id: 'flow-editx-pipeline',
    name: 'editx pipeline',
    slug: 'editx-pipeline',
    description:
      'reverse-engineer reference videos with parallel agents, gate on artifacts, then ship the skill.',
    viewport: { x: 28, y: 74, zoom: 0.78 },
    createdAt: now,
    updatedAt: now,
    nodes: [
      {
        id: 'n-orchestrate',
        kind: 'manual',
        title: 'drop keyframes + transcript',
        subtitle: 'orchestration',
        notes: 'collect 10 style reference clips + transcript.txt into /resources',
        x: 40,
        y: 230,
        status: 'done',
        manualKind: 'orchestration',
      },
      {
        id: 'n-claude-spec',
        kind: 'agent',
        title: 'run /editx-spec skill',
        subtitle: 'structured style breakdown',
        notes: 'feed keyframes + transcript.txt -> produce style-breakdown.md & creative-direction.md',
        x: 380,
        y: 80,
        status: 'handed_off',
        model: 'claude-code',
        workKind: 'using-skills',
      },
      {
        id: 'n-gemini-motion',
        kind: 'agent',
        title: 'reverse motion curves',
        subtitle: 'python + figma frames',
        notes: 'run /editx-motion & /editx-figma across the 10 reference reels',
        x: 380,
        y: 370,
        status: 'idle',
        model: 'gemini-antigravity',
        workKind: 'python',
      },
      {
        id: 'n-out-spec',
        kind: 'output',
        title: 'style spec pack',
        subtitle: 'required before rule synthesis',
        x: 730,
        y: 80,
        status: 'idle',
        artifacts: ['style-breakdown.md', 'creative-direction.md'],
      },
      {
        id: 'n-out-motion',
        kind: 'output',
        title: 'motion + figma dumps',
        subtitle: 'python curve data & frames',
        x: 730,
        y: 370,
        status: 'idle',
        artifacts: ['style-analysis.fig', '/motion-raw'],
      },
      {
        id: 'n-brain-review',
        kind: 'brain',
        title: 'taste check & vibe audit',
        subtitle: 'review outputs before merging',
        notes: 'check if pacing curves & figma hierarchy actually feel crisp before generating final skill',
        x: 1080,
        y: 220,
        status: 'idle',
        brainKind: 'review-outputs',
      },
      {
        id: 'n-claude-rules',
        kind: 'agent',
        title: 'synthesize /style-editx skill',
        subtitle: 'compile fingerprint + rules',
        notes: 'waits until both spec pack & motion dumps are green + brain check passes',
        x: 1430,
        y: 220,
        status: 'idle',
        model: 'claude-cowork',
        workKind: 'skill',
      },
      {
        id: 'n-decision-ship',
        kind: 'decision',
        title: 'test render quality?',
        subtitle: 'pick next branch',
        decisionPrompt: 'does the test edit match reference feel?',
        x: 1780,
        y: 220,
        status: 'idle',
      },
      {
        id: 'n-ship-github',
        kind: 'manual',
        title: 'push skill & release',
        subtitle: 'github + x breakdown',
        notes: 'commit skill pack to repo and drop breakdown clip on X',
        x: 2130,
        y: 110,
        status: 'idle',
        manualKind: 'github',
      },
      {
        id: 'n-branch-tweak',
        kind: 'agent',
        title: 'tune web showcase',
        subtitle: 'landing preview',
        notes: 'build interactive before/after demo page in ai studio',
        x: 2130,
        y: 340,
        status: 'idle',
        model: 'gemini-aistudio',
        workKind: 'website',
      },
    ],
    edges: [
      { id: 'e-1', source: 'n-orchestrate', target: 'n-claude-spec' },
      { id: 'e-2', source: 'n-orchestrate', target: 'n-gemini-motion' },
      { id: 'e-3', source: 'n-claude-spec', target: 'n-out-spec' },
      { id: 'e-4', source: 'n-gemini-motion', target: 'n-out-motion' },
      {
        id: 'e-5',
        source: 'n-out-spec',
        target: 'n-brain-review',
        isOutputGate: true,
      },
      {
        id: 'e-6',
        source: 'n-out-motion',
        target: 'n-brain-review',
        isOutputGate: true,
      },
      {
        id: 'e-7',
        source: 'n-out-spec',
        target: 'n-claude-rules',
        isOutputGate: true,
      },
      {
        id: 'e-8',
        source: 'n-out-motion',
        target: 'n-claude-rules',
        isOutputGate: true,
      },
      { id: 'e-9', source: 'n-brain-review', target: 'n-claude-rules' },
      { id: 'e-10', source: 'n-claude-rules', target: 'n-decision-ship' },
      {
        id: 'e-11',
        source: 'n-decision-ship',
        target: 'n-ship-github',
        label: 'clean → ship',
      },
      {
        id: 'e-12',
        source: 'n-decision-ship',
        target: 'n-branch-tweak',
        label: 'demo site',
      },
    ],
  };

  const agencySiteFlow: FlowProject = {
    id: 'flow-agency-site',
    name: 'agencies site launch',
    slug: 'agencies-site-launch',
    description: 'research -> figma -> ai studio build -> codex polish -> vercel + x drop.',
    viewport: { x: 36, y: 80, zoom: 0.82 },
    createdAt: now,
    updatedAt: now,
    nodes: [
      {
        id: 'a-grok',
        kind: 'agent',
        title: 'scrape agency pain points',
        subtitle: 'x threads & positioning',
        x: 60,
        y: 190,
        status: 'done',
        model: 'grok-bots',
        workKind: 'research',
      },
      {
        id: 'a-out-copy',
        kind: 'output',
        title: 'positioning brief',
        x: 410,
        y: 190,
        status: 'done',
        artifacts: ['positioning.md', 'tier-offer.md'],
      },
      {
        id: 'a-figma',
        kind: 'manual',
        title: 'layout hero & tiers',
        subtitle: 'figma exploration',
        x: 760,
        y: 190,
        status: 'idle',
        manualKind: 'figma',
      },
      {
        id: 'a-codex',
        kind: 'agent',
        title: 'build & wire checkout',
        subtitle: 'next.js + animations',
        x: 1110,
        y: 190,
        status: 'idle',
        model: 'openai-codex',
        workKind: 'website',
      },
      {
        id: 'a-vercel',
        kind: 'manual',
        title: 'deploy & ship to x',
        subtitle: 'vercel production',
        x: 1460,
        y: 190,
        status: 'idle',
        manualKind: 'vercel',
      },
    ],
    edges: [
      { id: 'ae-1', source: 'a-grok', target: 'a-out-copy' },
      { id: 'ae-2', source: 'a-out-copy', target: 'a-figma', isOutputGate: true },
      { id: 'ae-3', source: 'a-figma', target: 'a-codex' },
      { id: 'ae-4', source: 'a-codex', target: 'a-vercel' },
    ],
  };

  return [editxFlow, agencySiteFlow];
}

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
    description: 'agent handoff chain',
    viewport: { x: 80, y: 80, zoom: 0.95 },
    createdAt: now,
    updatedAt: now,
    nodes: [
      {
        id: `n-${crypto.randomUUID().slice(0, 8)}`,
        kind: 'brain',
        title: 'frame the goal',
        subtitle: 'brainstorm & split tasks',
        notes: 'decide what to hand off to agents and what artifacts you need back',
        x: 120,
        y: 210,
        status: 'idle',
        brainKind: 'brainstorm',
      },
    ],
    edges: [],
  };
}
