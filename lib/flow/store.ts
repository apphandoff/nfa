'use client';

import { create } from 'zustand';
import {
  canConnectEdge,
  computeChildPosition,
  createBlankFlowProject,
  createStarterFlows,
  getNewlyUnlockedNodeIds,
} from '@/lib/flow/engine';
import type {
  AgentModelId,
  BrainKindId,
  FlowEdge,
  FlowNode,
  FlowNodeKind,
  FlowNodeStatus,
  FlowProject,
  FlowViewport,
  ManualKindId,
  WorkKindId,
} from '@/lib/flow/types';
import type { RippleTone } from '@/lib/flow/fx-shader';
import { slugifyName } from '@/lib/slug';
import { idbGet, idbSet } from '@/lib/sync/idb';

const LS_FLOWS_KEY = 'nfa:v2:flows';
const LS_ACTIVE_FLOW_KEY = 'nfa:v2:activeFlowId';
const IDB_FLOWS_KEY = 'flows:all';

export interface FlowFxRequest {
  id: number;
  kind: 'ripple' | 'confetti';
  x: number;
  y: number;
  tone?: RippleTone;
}

interface FlowHistorySnapshot {
  flowId: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

interface FlowStore {
  flows: FlowProject[];
  activeFlowId: string;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  hydrated: boolean;
  /** Recently unlocked node IDs (glow emerald for ~1.8s when an upstream Output turns green) */
  recentlyUnlockedIds: string[];
  /** Ephemeral FX queue consumed by FlowFxLayer */
  fxQueue: FlowFxRequest[];
  undoStack: FlowHistorySnapshot[];
  redoStack: FlowHistorySnapshot[];

  hydrateFlows: (preferredSlug?: string | null) => void;
  setActiveFlow: (id: string) => void;
  setActiveFlowBySlug: (slug: string) => FlowProject | null;
  createFlow: (name: string) => FlowProject;
  renameFlow: (id: string, name: string) => void;
  duplicateFlow: (id: string) => FlowProject | null;
  deleteFlow: (id: string) => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;

  setViewport: (viewport: FlowViewport) => void;
  addNode: (
    kind: FlowNodeKind,
    opts?: {
      x?: number;
      y?: number;
      title?: string;
      model?: AgentModelId;
      workKind?: WorkKindId;
      manualKind?: ManualKindId;
      brainKind?: BrainKindId;
      artifacts?: string[];
      connectFromId?: string;
      edgeLabel?: string;
    }
  ) => FlowNode | null;
  updateNode: (nodeId: string, patch: Partial<FlowNode>) => void;
  moveNode: (nodeId: string, x: number, y: number, recordHistory?: boolean) => void;
  deleteNode: (nodeId: string) => void;

  connectNodes: (
    sourceId: string,
    targetId: string,
    label?: string
  ) => FlowEdge | null;
  updateEdge: (edgeId: string, patch: Partial<FlowEdge>) => void;
  deleteEdge: (edgeId: string) => void;

  setNodeStatus: (
    nodeId: string,
    status: FlowNodeStatus,
    fxPoint?: { x: number; y: number }
  ) => { unlockedIds: string[]; flowCompleted: boolean };
  triggerFx: (fx: Omit<FlowFxRequest, 'id'>) => void;
  consumeFx: (upToId: number) => void;

  undo: () => void;
  redo: () => void;
}

let fxSeq = 1;
let persistTimer: number | null = null;
let unlockTimer: number | null = null;

function readFlowsLocal(): FlowProject[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LS_FLOWS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed as FlowProject[];
  } catch {
    return null;
  }
}

function readActiveFlowIdLocal(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(LS_ACTIVE_FLOW_KEY);
  } catch {
    return null;
  }
}

function persistFlows(flows: FlowProject[], activeFlowId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_FLOWS_KEY, JSON.stringify(flows));
    window.localStorage.setItem(LS_ACTIVE_FLOW_KEY, activeFlowId);
  } catch {
    // Quota exceeded — IndexedDB still stores it
  }
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    void idbSet(IDB_FLOWS_KEY, flows);
  }, 180);
}

function defaultTitleForKind(kind: FlowNodeKind): string {
  switch (kind) {
    case 'agent':
      return 'new agent handoff';
    case 'output':
      return 'expected outputs';
    case 'brain':
      return 'pause & think';
    case 'manual':
      return 'manual step';
    case 'decision':
      return 'branch decision?';
  }
}

const INITIAL_STARTERS = createStarterFlows();

export const useFlowStore = create<FlowStore>((set, get) => {
  function pushUndo(flow: FlowProject) {
    const snap: FlowHistorySnapshot = {
      flowId: flow.id,
      nodes: flow.nodes.map((n) => ({
        ...n,
        artifacts: n.artifacts ? [...n.artifacts] : undefined,
      })),
      edges: flow.edges.map((e) => ({ ...e })),
    };
    const nextStack = [...get().undoStack, snap].slice(-30);
    set({ undoStack: nextStack, redoStack: [] });
  }

  function mutateActiveFlow(
    mutator: (flow: FlowProject) => FlowProject,
    options?: { recordHistory?: boolean }
  ) {
    const state = get();
    const current = state.flows.find((f) => f.id === state.activeFlowId);
    if (!current) return null;
    if (options?.recordHistory) {
      pushUndo(current);
    }
    const updated = {
      ...mutator(current),
      updatedAt: new Date().toISOString(),
    };
    const nextFlows = state.flows.map((f) =>
      f.id === current.id ? updated : f
    );
    set({ flows: nextFlows });
    persistFlows(nextFlows, state.activeFlowId);
    return updated;
  }

  return {
    flows: INITIAL_STARTERS,
    activeFlowId: INITIAL_STARTERS[0].id,
    selectedNodeId: null,
    selectedEdgeId: null,
    hydrated: false,
    recentlyUnlockedIds: [],
    fxQueue: [],
    undoStack: [],
    redoStack: [],

    hydrateFlows: (preferredSlug) => {
      if (get().hydrated) {
        if (preferredSlug) {
          get().setActiveFlowBySlug(preferredSlug);
        }
        return;
      }

      const local = readFlowsLocal();
      const savedActiveId = readActiveFlowIdLocal();

      const apply = (list: FlowProject[]) => {
        const bySlug = preferredSlug
          ? list.find((f) => f.slug === preferredSlug)
          : undefined;
        const bySaved = savedActiveId
          ? list.find((f) => f.id === savedActiveId)
          : undefined;
        const chosen = bySlug ?? bySaved ?? list[0];
        set({
          flows: list,
          activeFlowId: chosen.id,
          hydrated: true,
        });
      };

      if (local && local.length > 0) {
        apply(local);
        return;
      }

      // Apply starters synchronously, then check IDB in case localStorage was cleared
      apply(INITIAL_STARTERS);
      void idbGet<FlowProject[]>(IDB_FLOWS_KEY).then((fromIdb) => {
        if (Array.isArray(fromIdb) && fromIdb.length > 0) {
          apply(fromIdb);
        }
      });
    },

    setActiveFlow: (id) => {
      const target = get().flows.find((f) => f.id === id);
      if (!target) return;
      set({
        activeFlowId: target.id,
        selectedNodeId: null,
        selectedEdgeId: null,
      });
      persistFlows(get().flows, target.id);
    },

    setActiveFlowBySlug: (slug) => {
      const target = get().flows.find((f) => f.slug === slug);
      if (!target) return null;
      set({
        activeFlowId: target.id,
        selectedNodeId: null,
        selectedEdgeId: null,
      });
      persistFlows(get().flows, target.id);
      return target;
    },

    createFlow: (name) => {
      const existing = get().flows;
      const created = createBlankFlowProject(name, existing);
      const nextFlows = [...existing, created];
      set({
        flows: nextFlows,
        activeFlowId: created.id,
        selectedNodeId: created.nodes[0]?.id ?? null,
        selectedEdgeId: null,
      });
      persistFlows(nextFlows, created.id);
      return created;
    },

    renameFlow: (id, rawName) => {
      const trimmed = rawName.trim().slice(0, 64) || 'untitled flow';
      const existing = get().flows;
      const baseSlug = slugifyName(trimmed);
      let slug = baseSlug;
      let counter = 2;
      while (existing.some((f) => f.id !== id && f.slug === slug)) {
        slug = `${baseSlug}-${counter++}`;
      }
      const nextFlows = existing.map((f) =>
        f.id === id
          ? { ...f, name: trimmed, slug, updatedAt: new Date().toISOString() }
          : f
      );
      set({ flows: nextFlows });
      persistFlows(nextFlows, get().activeFlowId);
    },

    duplicateFlow: (id) => {
      const existing = get().flows;
      const source = existing.find((f) => f.id === id);
      if (!source) return null;
      const copyName = `${source.name} copy`.slice(0, 64);
      const baseSlug = slugifyName(copyName);
      let slug = baseSlug;
      let counter = 2;
      while (existing.some((f) => f.slug === slug)) {
        slug = `${baseSlug}-${counter++}`;
      }
      const now = new Date().toISOString();
      const cloned: FlowProject = {
        ...JSON.parse(JSON.stringify(source)),
        id: `flow-${crypto.randomUUID().slice(0, 8)}`,
        name: copyName,
        slug,
        createdAt: now,
        updatedAt: now,
      };
      const nextFlows = [...existing, cloned];
      set({
        flows: nextFlows,
        activeFlowId: cloned.id,
        selectedNodeId: null,
        selectedEdgeId: null,
      });
      persistFlows(nextFlows, cloned.id);
      return cloned;
    },

    deleteFlow: (id) => {
      const remaining = get().flows.filter((f) => f.id !== id);
      if (remaining.length === 0) {
        const fresh = createBlankFlowProject('new flow', []);
        set({
          flows: [fresh],
          activeFlowId: fresh.id,
          selectedNodeId: fresh.nodes[0]?.id ?? null,
          selectedEdgeId: null,
        });
        persistFlows([fresh], fresh.id);
        return;
      }
      const nextActive =
        get().activeFlowId === id ? remaining[0].id : get().activeFlowId;
      set({
        flows: remaining,
        activeFlowId: nextActive,
        selectedNodeId: null,
        selectedEdgeId: null,
      });
      persistFlows(remaining, nextActive);
    },

    selectNode: (selectedNodeId) =>
      set({ selectedNodeId, selectedEdgeId: null }),

    selectEdge: (selectedEdgeId) =>
      set({ selectedEdgeId, selectedNodeId: null }),

    setViewport: (viewport) => {
      mutateActiveFlow((flow) => ({ ...flow, viewport }), {
        recordHistory: false,
      });
    },

    addNode: (kind, opts) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return null;

      let x = opts?.x ?? 220;
      let y = opts?.y ?? 200;

      const sourceNode = opts?.connectFromId
        ? flow.nodes.find((n) => n.id === opts.connectFromId)
        : undefined;

      if (sourceNode && (opts?.x === undefined || opts?.y === undefined)) {
        const pos = computeChildPosition(
          sourceNode,
          flow.nodes,
          flow.edges,
          kind
        );
        x = opts?.x ?? pos.x;
        y = opts?.y ?? pos.y;
      } else if (opts?.x === undefined && flow.nodes.length > 0) {
        // Place neatly to the right of the rightmost node
        const rightmost = flow.nodes.reduce((best, n) =>
          n.x > best.x ? n : best
        );
        x = Math.round(rightmost.x + 320);
        y = Math.round(rightmost.y);
      }

      const id = `n-${crypto.randomUUID().slice(0, 8)}`;
      const node: FlowNode = {
        id,
        kind,
        title: opts?.title ?? defaultTitleForKind(kind),
        x,
        y,
        status: 'idle',
        ...(kind === 'agent'
          ? {
              model: opts?.model ?? 'claude-code',
              workKind: opts?.workKind ?? 'website',
              subtitle: 'handoff ready',
            }
          : {}),
        ...(kind === 'output'
          ? {
              artifacts: opts?.artifacts ?? ['output.md'],
              subtitle: 'gates downstream agents',
            }
          : {}),
        ...(kind === 'brain'
          ? {
              brainKind: opts?.brainKind ?? 'review-outputs',
              subtitle: 'human checkpoint',
            }
          : {}),
        ...(kind === 'manual'
          ? {
              manualKind: opts?.manualKind ?? 'github',
              subtitle: 'manual action',
            }
          : {}),
        ...(kind === 'decision'
          ? {
              decisionPrompt: 'choose the next branch',
              subtitle: 'branch gate',
            }
          : {}),
      };

      mutateActiveFlow(
        (cur) => {
          const nextEdges = [...cur.edges];
          if (sourceNode) {
            nextEdges.push({
              id: `e-${crypto.randomUUID().slice(0, 8)}`,
              source: sourceNode.id,
              target: node.id,
              label: opts?.edgeLabel,
              isOutputGate: sourceNode.kind === 'output' ? true : undefined,
            });
          }
          return {
            ...cur,
            nodes: [...cur.nodes, node],
            edges: nextEdges,
          };
        },
        { recordHistory: true }
      );

      set({ selectedNodeId: node.id, selectedEdgeId: null });
      return node;
    },

    updateNode: (nodeId, patch) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          nodes: cur.nodes.map((n) =>
            n.id === nodeId ? { ...n, ...patch } : n
          ),
        }),
        { recordHistory: false }
      );
    },

    moveNode: (nodeId, x, y, recordHistory = false) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          nodes: cur.nodes.map((n) =>
            n.id === nodeId ? { ...n, x: Math.round(x), y: Math.round(y) } : n
          ),
        }),
        { recordHistory }
      );
    },

    deleteNode: (nodeId) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          nodes: cur.nodes.filter((n) => n.id !== nodeId),
          edges: cur.edges.filter(
            (e) => e.source !== nodeId && e.target !== nodeId
          ),
        }),
        { recordHistory: true }
      );
      if (get().selectedNodeId === nodeId) {
        set({ selectedNodeId: null });
      }
    },

    connectNodes: (sourceId, targetId, label) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return null;
      if (!canConnectEdge(sourceId, targetId, flow.edges)) return null;
      const sourceNode = flow.nodes.find((n) => n.id === sourceId);
      if (!sourceNode) return null;

      const edge: FlowEdge = {
        id: `e-${crypto.randomUUID().slice(0, 8)}`,
        source: sourceId,
        target: targetId,
        label,
        isOutputGate: sourceNode.kind === 'output' ? true : undefined,
      };

      mutateActiveFlow(
        (cur) => ({
          ...cur,
          edges: [...cur.edges, edge],
        }),
        { recordHistory: true }
      );

      return edge;
    },

    updateEdge: (edgeId, patch) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          edges: cur.edges.map((e) =>
            e.id === edgeId ? { ...e, ...patch } : e
          ),
        }),
        { recordHistory: false }
      );
    },

    deleteEdge: (edgeId) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          edges: cur.edges.filter((e) => e.id !== edgeId),
        }),
        { recordHistory: true }
      );
      if (get().selectedEdgeId === edgeId) {
        set({ selectedEdgeId: null });
      }
    },

    setNodeStatus: (nodeId, status, fxPoint) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return { unlockedIds: [], flowCompleted: false };
      const node = flow.nodes.find((n) => n.id === nodeId);
      if (!node || node.status === status) {
        return { unlockedIds: [], flowCompleted: false };
      }

      const unlockedIds =
        status === 'done'
          ? getNewlyUnlockedNodeIds(nodeId, flow.nodes, flow.edges)
          : [];

      const updated = mutateActiveFlow(
        (cur) => ({
          ...cur,
          nodes: cur.nodes.map((n) =>
            n.id === nodeId ? { ...n, status } : n
          ),
        }),
        { recordHistory: true }
      );

      const flowCompleted = Boolean(
        updated &&
          updated.nodes.length > 0 &&
          updated.nodes.every((n) => n.status === 'done')
      );

      if (unlockedIds.length > 0) {
        set({ recentlyUnlockedIds: unlockedIds });
        if (typeof window !== 'undefined') {
          if (unlockTimer !== null) window.clearTimeout(unlockTimer);
          unlockTimer = window.setTimeout(() => {
            set({ recentlyUnlockedIds: [] });
            unlockTimer = null;
          }, 2200);
        }
      }

      if (fxPoint) {
        if (status === 'handed_off') {
          get().triggerFx({
            kind: 'ripple',
            x: fxPoint.x,
            y: fxPoint.y,
            tone: 'handoff',
          });
        } else if (status === 'done') {
          get().triggerFx({
            kind: 'ripple',
            x: fxPoint.x,
            y: fxPoint.y,
            tone: unlockedIds.length > 0 ? 'unlock' : 'complete',
          });
          if (flowCompleted || unlockedIds.length > 0 || node.kind === 'output') {
            get().triggerFx({
              kind: 'confetti',
              x: fxPoint.x,
              y: fxPoint.y,
            });
          }
        }
      }

      return { unlockedIds, flowCompleted };
    },

    triggerFx: (fx) => {
      const next: FlowFxRequest = { ...fx, id: fxSeq++ };
      set((state) => ({ fxQueue: [...state.fxQueue, next].slice(-12) }));
    },

    consumeFx: (upToId) => {
      set((state) => ({
        fxQueue: state.fxQueue.filter((item) => item.id > upToId),
      }));
    },

    undo: () => {
      const state = get();
      const snap = state.undoStack[state.undoStack.length - 1];
      if (!snap || snap.flowId !== state.activeFlowId) return;
      const current = state.flows.find((f) => f.id === state.activeFlowId);
      if (!current) return;

      const redoSnap: FlowHistorySnapshot = {
        flowId: current.id,
        nodes: current.nodes,
        edges: current.edges,
      };
      const nextFlows = state.flows.map((f) =>
        f.id === current.id
          ? {
              ...f,
              nodes: snap.nodes,
              edges: snap.edges,
              updatedAt: new Date().toISOString(),
            }
          : f
      );

      set({
        flows: nextFlows,
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, redoSnap].slice(-30),
      });
      persistFlows(nextFlows, state.activeFlowId);
    },

    redo: () => {
      const state = get();
      const snap = state.redoStack[state.redoStack.length - 1];
      if (!snap || snap.flowId !== state.activeFlowId) return;
      const current = state.flows.find((f) => f.id === state.activeFlowId);
      if (!current) return;

      const undoSnap: FlowHistorySnapshot = {
        flowId: current.id,
        nodes: current.nodes,
        edges: current.edges,
      };
      const nextFlows = state.flows.map((f) =>
        f.id === current.id
          ? {
              ...f,
              nodes: snap.nodes,
              edges: snap.edges,
              updatedAt: new Date().toISOString(),
            }
          : f
      );

      set({
        flows: nextFlows,
        redoStack: state.redoStack.slice(0, -1),
        undoStack: [...state.undoStack, undoSnap].slice(-30),
      });
      persistFlows(nextFlows, state.activeFlowId);
    },
  };
});
