'use client';

import { create } from 'zustand';
import {
  appendCardSubStep,
  applyCardStatus,
  canConnectEdge,
  collectAccounts,
  computeNewCardPosition,
  createBlankFlowProject,
  createStarterFlows,
  cycleCardSubStep,
  migrateFlowProject,
  toMinimalCardJson,
} from '@/lib/flow/engine';
import {
  DEFAULT_ACCOUNTS,
  sanitizeAccountName,
  type FlowArtifact,
  type FlowCard,
  type FlowCardStatus,
  type FlowEdge,
  type FlowProject,
  type FlowToolId,
  type FlowViewport,
  type TaskTypeId,
} from '@/lib/flow/types';
import { slugifyName } from '@/lib/slug';
import { useUiStore } from '@/lib/store/ui';
import { idbGet, idbSet } from '@/lib/sync/idb';

const LS_FLOWS_V3_KEY = 'nfa:v3:flows';
const LS_FLOWS_V2_LEGACY_KEY = 'nfa:v2:flows';
const LS_ACCOUNTS_KEY = 'nfa:v3:flowAccounts';
const LS_ACTIVE_FLOW_KEY = 'nfa:v3:activeFlowId';
const IDB_FLOWS_KEY = 'flows:v3:all';

interface FlowHistorySnapshot {
  flowId: string;
  cards: FlowCard[];
  edges: FlowEdge[];
}

interface FlowStore {
  flows: FlowProject[];
  accounts: string[];
  activeFlowId: string;
  selectedCardId: string | null;
  selectedEdgeId: string | null;
  hydrated: boolean;
  undoStack: FlowHistorySnapshot[];
  redoStack: FlowHistorySnapshot[];

  hydrateFlows: (preferredSlug?: string | null) => void;
  setActiveFlow: (id: string) => void;
  setActiveFlowBySlug: (slug: string) => FlowProject | null;
  createFlow: (name: string) => FlowProject;
  renameFlow: (id: string, name: string) => void;
  duplicateFlow: (id: string) => FlowProject | null;
  deleteFlow: (id: string) => void;
  selectCard: (id: string | null) => void;
  selectEdge: (id: string | null) => void;

  setViewport: (viewport: FlowViewport) => void;

  addCard: (opts?: {
    x?: number;
    y?: number;
    tool?: FlowToolId;
    task?: string;
    account?: string;
  }) => FlowCard | null;
  updateCard: (cardId: string, patch: Partial<Omit<FlowCard, 'id'>>) => void;
  moveCard: (cardId: string, x: number, y: number, recordHistory?: boolean) => void;
  commitCardMove: (cardId: string, prevX: number, prevY: number) => void;
  deleteCard: (cardId: string) => void;

  setCardStatus: (cardId: string, status: FlowCardStatus) => boolean;
  toggleCardType: (cardId: string, taskType: TaskTypeId) => void;
  setCardOutput: (cardId: string, output: FlowArtifact | undefined) => void;
  setCardOutputs: (cardId: string, outputs: FlowArtifact[]) => void;
  applyRemoteFlows: (
    flows: FlowProject[],
    accounts?: string[],
    activeFlowId?: string | null
  ) => void;

  addCardStep: (cardId: string, text: string) => void;
  updateCardStep: (cardId: string, stepId: string, text: string) => void;
  cycleCardStepStatus: (cardId: string, stepId: string) => void;
  deleteCardStep: (cardId: string, stepId: string) => void;

  connectCards: (sourceId: string, targetId: string) => FlowEdge | null;
  deleteEdge: (edgeId: string) => void;

  addAccount: (rawName: string) => string | null;

  undo: () => void;
  redo: () => void;
}

let idbPersistTimer: number | null = null;
let remoteSyncTimer: number | null = null;

function readLocalFlows(): FlowProject[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const v3Raw = window.localStorage.getItem(LS_FLOWS_V3_KEY);
    if (v3Raw) {
      const parsed = JSON.parse(v3Raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const migrated = parsed
          .map((item) => migrateFlowProject(item))
          .filter((f): f is FlowProject => f !== null);
        if (migrated.length > 0) return migrated;
      }
    }

    // One-time zero-loss migration if user had custom v2 flows in localStorage
    const v2Raw = window.localStorage.getItem(LS_FLOWS_V2_LEGACY_KEY);
    if (v2Raw) {
      const parsed = JSON.parse(v2Raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const migrated = parsed
          .map((item) => migrateFlowProject(item))
          .filter((f): f is FlowProject => f !== null);
        if (migrated.length > 0) {
          return migrated;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

function readLocalAccounts(): string[] {
  if (typeof window === 'undefined') return [...DEFAULT_ACCOUNTS];
  try {
    const raw = window.localStorage.getItem(LS_ACCOUNTS_KEY);
    if (!raw) return [...DEFAULT_ACCOUNTS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_ACCOUNTS];
    return parsed
      .map((a) => (typeof a === 'string' ? sanitizeAccountName(a) : ''))
      .filter(Boolean);
  } catch {
    return [...DEFAULT_ACCOUNTS];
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

function scheduleRemoteSave(
  flows: FlowProject[],
  accounts: string[],
  activeFlowId: string
) {
  if (typeof window === 'undefined') return;
  if (useUiStore.getState().previewMode) return;

  if (remoteSyncTimer !== null) window.clearTimeout(remoteSyncTimer);
  remoteSyncTimer = window.setTimeout(() => {
    remoteSyncTimer = null;
    void fetch('/api/flows', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        flows: flows.map((f) => ({
          ...f,
          cards: f.cards.map(toMinimalCardJson),
        })),
        accounts,
        activeFlowId,
      }),
    }).catch(() => {
      // Offline or unauthenticated preview — localStorage + IDB hold the source of truth
    });
  }, 550);
}

function persistAll(
  flows: FlowProject[],
  accounts: string[],
  activeFlowId: string,
  syncRemote = true
) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_FLOWS_V3_KEY, JSON.stringify(flows));
    window.localStorage.setItem(LS_ACCOUNTS_KEY, JSON.stringify(accounts));
    window.localStorage.setItem(LS_ACTIVE_FLOW_KEY, activeFlowId);
  } catch {
    // Quota exceeded — IndexedDB still persists it
  }

  if (idbPersistTimer !== null) window.clearTimeout(idbPersistTimer);
  idbPersistTimer = window.setTimeout(() => {
    idbPersistTimer = null;
    void idbSet(IDB_FLOWS_KEY, { flows, accounts, activeFlowId });
  }, 180);

  if (syncRemote) {
    scheduleRemoteSave(flows, accounts, activeFlowId);
  }
}

function cloneCards(cards: readonly FlowCard[]): FlowCard[] {
  return cards.map((c) => ({
    ...c,
    type: c.type ? [...c.type] : undefined,
    input: c.input ? { ...c.input } : undefined,
    output: c.output ? { ...c.output } : undefined,
    outputs: c.outputs ? c.outputs.map((o) => ({ ...o })) : undefined,
    steps: c.steps ? c.steps.map((s) => ({ ...s })) : undefined,
  }));
}

const INITIAL_STARTERS = createStarterFlows();

export const useFlowStore = create<FlowStore>((set, get) => {
  function pushUndo(flow: FlowProject, customCards?: FlowCard[]) {
    const snap: FlowHistorySnapshot = {
      flowId: flow.id,
      cards: customCards ? cloneCards(customCards) : cloneCards(flow.cards),
      edges: flow.edges.map((e) => ({ ...e })),
    };
    const nextStack = [...get().undoStack, snap].slice(-30);
    set({ undoStack: nextStack, redoStack: [] });
  }

  function mutateActiveFlow(
    mutator: (flow: FlowProject) => FlowProject,
    options?: { recordHistory?: boolean; syncRemote?: boolean }
  ): FlowProject | null {
    const state = get();
    const current = state.flows.find((f) => f.id === state.activeFlowId);
    if (!current) return null;
    if (options?.recordHistory) {
      pushUndo(current);
    }
    const updated: FlowProject = {
      ...mutator(current),
      updatedAt: new Date().toISOString(),
    };
    const nextFlows = state.flows.map((f) =>
      f.id === current.id ? updated : f
    );
    const nextAccounts = collectAccounts(nextFlows, state.accounts);
    set({ flows: nextFlows, accounts: nextAccounts });
    persistAll(
      nextFlows,
      nextAccounts,
      state.activeFlowId,
      options?.syncRemote ?? true
    );
    return updated;
  }

  return {
    flows: INITIAL_STARTERS,
    accounts: collectAccounts(INITIAL_STARTERS, DEFAULT_ACCOUNTS),
    activeFlowId: INITIAL_STARTERS[0].id,
    selectedCardId: null,
    selectedEdgeId: null,
    hydrated: false,
    undoStack: [],
    redoStack: [],

    hydrateFlows: (preferredSlug) => {
      if (get().hydrated) {
        if (preferredSlug) {
          get().setActiveFlowBySlug(preferredSlug);
        }
        return;
      }

      const localFlows = readLocalFlows();
      const localAccounts = readLocalAccounts();
      const savedActiveId = readActiveFlowIdLocal();

      const apply = (
        list: FlowProject[],
        accountsList: string[],
        activeHint?: string | null
      ) => {
        const bySlug = preferredSlug
          ? list.find((f) => f.slug === preferredSlug)
          : undefined;
        const byHint = activeHint
          ? list.find((f) => f.id === activeHint)
          : undefined;
        const chosen = bySlug ?? byHint ?? list[0];
        const mergedAccounts = collectAccounts(list, accountsList);
        set({
          flows: list,
          accounts: mergedAccounts,
          activeFlowId: chosen.id,
          hydrated: true,
        });
      };

      if (localFlows && localFlows.length > 0) {
        apply(localFlows, localAccounts, savedActiveId);
      } else {
        apply(INITIAL_STARTERS, localAccounts, savedActiveId);
        void idbGet<{
          flows?: FlowProject[];
          accounts?: string[];
          activeFlowId?: string;
        }>(IDB_FLOWS_KEY).then((fromIdb) => {
          if (fromIdb && Array.isArray(fromIdb.flows) && fromIdb.flows.length > 0) {
            const migrated = fromIdb.flows
              .map((item) => migrateFlowProject(item))
              .filter((f): f is FlowProject => f !== null);
            if (migrated.length > 0) {
              apply(
                migrated,
                fromIdb.accounts ?? localAccounts,
                fromIdb.activeFlowId ?? savedActiveId
              );
            }
          }
        });
      }

      // Background pull from Supabase when not in preview mode and no local v3 cache existed yet
      if (
        typeof window !== 'undefined' &&
        !useUiStore.getState().previewMode &&
        !localFlows
      ) {
        void fetch('/api/flows', { credentials: 'same-origin' })
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (
              body: {
                flows?: unknown[];
                accounts?: string[];
                activeFlowId?: string | null;
              } | null
            ) => {
              if (!body || !Array.isArray(body.flows) || body.flows.length === 0) {
                return;
              }
              const remote = body.flows
                .map((item) => migrateFlowProject(item))
                .filter((f): f is FlowProject => f !== null);
              if (remote.length > 0) {
                const accounts = collectAccounts(remote, body.accounts ?? localAccounts);
                apply(remote, accounts, body.activeFlowId ?? savedActiveId);
                persistAll(remote, accounts, get().activeFlowId, false);
              }
            }
          )
          .catch(() => {
            // Keep local state silently
          });
      }
    },

    setActiveFlow: (id) => {
      const target = get().flows.find((f) => f.id === id);
      if (!target) return;
      set({
        activeFlowId: target.id,
        selectedCardId: null,
        selectedEdgeId: null,
      });
      persistAll(get().flows, get().accounts, target.id);
    },

    setActiveFlowBySlug: (slug) => {
      const target = get().flows.find((f) => f.slug === slug);
      if (!target) return null;
      set({
        activeFlowId: target.id,
        selectedCardId: null,
        selectedEdgeId: null,
      });
      persistAll(get().flows, get().accounts, target.id, false);
      return target;
    },

    createFlow: (name) => {
      const existing = get().flows;
      const created = createBlankFlowProject(name, existing);
      const nextFlows = [...existing, created];
      set({
        flows: nextFlows,
        activeFlowId: created.id,
        selectedCardId: null,
        selectedEdgeId: null,
      });
      persistAll(nextFlows, get().accounts, created.id);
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
      persistAll(nextFlows, get().accounts, get().activeFlowId);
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
        selectedCardId: null,
        selectedEdgeId: null,
      });
      persistAll(nextFlows, get().accounts, cloned.id);
      return cloned;
    },

    deleteFlow: (id) => {
      const remaining = get().flows.filter((f) => f.id !== id);
      if (remaining.length === 0) {
        const fresh = createBlankFlowProject('new flow', []);
        set({
          flows: [fresh],
          activeFlowId: fresh.id,
          selectedCardId: null,
          selectedEdgeId: null,
        });
        persistAll([fresh], get().accounts, fresh.id);
        return;
      }
      const nextActive =
        get().activeFlowId === id ? remaining[0].id : get().activeFlowId;
      set({
        flows: remaining,
        activeFlowId: nextActive,
        selectedCardId: null,
        selectedEdgeId: null,
      });
      persistAll(remaining, get().accounts, nextActive);
    },

    selectCard: (selectedCardId) =>
      set({ selectedCardId, selectedEdgeId: null }),

    selectEdge: (selectedEdgeId) =>
      set({ selectedEdgeId, selectedCardId: null }),

    setViewport: (viewport) => {
      mutateActiveFlow((flow) => ({ ...flow, viewport }), {
        recordHistory: false,
        syncRemote: false,
      });
    },

    addCard: (opts) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return null;

      const pos =
        typeof opts?.x === 'number' && typeof opts?.y === 'number'
          ? { x: Math.round(opts.x), y: Math.round(opts.y) }
          : computeNewCardPosition(flow.cards);

      const card: FlowCard = {
        id: `c-${crypto.randomUUID().slice(0, 8)}`,
        tool: opts?.tool ?? 'claude-cowork',
        task: opts?.task ?? '',
        status: 'incomplete',
        ...(opts?.account ? { account: sanitizeAccountName(opts.account) } : {}),
        x: pos.x,
        y: pos.y,
      };

      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: [...cur.cards, card],
        }),
        { recordHistory: true }
      );

      set({ selectedCardId: card.id, selectedEdgeId: null });
      return card;
    },

    updateCard: (cardId, patch) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId) return c;
            const next: FlowCard = { ...c, ...patch };
            // Output cards never hold an account
            if (next.tool === 'output' || !next.account) delete next.account;
            else next.account = sanitizeAccountName(next.account);
            if (!next.actionable_step || !next.actionable_step.trim()) {
              delete next.actionable_step;
            }
            if (!next.type || next.type.length === 0) {
              delete next.type;
            }
            if (!next.output || !next.output.name.trim()) {
              delete next.output;
            }
            if (!next.outputs || next.outputs.length === 0) {
              delete next.outputs;
            }
            return next;
          }),
        }),
        { recordHistory: false }
      );
    },

    moveCard: (cardId, x, y, recordHistory = false) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) =>
            c.id === cardId
              ? { ...c, x: Math.round(x), y: Math.round(y), manualPosition: true }
              : c
          ),
        }),
        { recordHistory, syncRemote: false }
      );
    },

    commitCardMove: (cardId, prevX, prevY) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return;
      const before = flow.cards.map((c) =>
        c.id === cardId ? { ...c, x: prevX, y: prevY } : c
      );
      pushUndo(flow, before);
      const nextFlows = state.flows.map((f) =>
        f.id === flow.id
          ? {
              ...f,
              cards: f.cards.map((c) =>
                c.id === cardId ? { ...c, manualPosition: true } : c
              ),
              updatedAt: new Date().toISOString(),
            }
          : f
      );
      set({ flows: nextFlows });
      persistAll(nextFlows, state.accounts, state.activeFlowId, true);
    },

    deleteCard: (cardId) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.filter((c) => c.id !== cardId),
          edges: cur.edges.filter(
            (e) => e.source !== cardId && e.target !== cardId
          ),
        }),
        { recordHistory: true }
      );
      if (get().selectedCardId === cardId) {
        set({ selectedCardId: null });
      }
    },

    setCardStatus: (cardId, status) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return false;
      const nextCards = applyCardStatus(flow.cards, flow.edges, cardId, status);
      if (!nextCards) return false;

      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: nextCards,
        }),
        { recordHistory: true }
      );
      return true;
    },

    toggleCardType: (cardId, taskType) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId) return c;
            const current = c.type ?? [];
            const exists = current.includes(taskType);
            const nextTypes = exists
              ? current.filter((t) => t !== taskType)
              : [...current, taskType];
            const nextCard = { ...c };
            if (nextTypes.length > 0) nextCard.type = nextTypes;
            else delete nextCard.type;
            return nextCard;
          }),
        }),
        { recordHistory: true }
      );
    },

    setCardOutput: (cardId, output) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId) return c;
            const nextCard = { ...c };
            if (output && output.name.trim()) {
              nextCard.output = {
                name: output.name.trim(),
                format: output.format,
              };
            } else {
              delete nextCard.output;
            }
            return nextCard;
          }),
        }),
        { recordHistory: true }
      );
    },

    setCardOutputs: (cardId, outputs) => {
      const clean = outputs
        .map((o) => ({ name: o.name.trim(), format: o.format }))
        .filter((o) => o.name.length > 0);
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId) return c;
            const nextCard = { ...c };
            if (clean.length > 0) {
              nextCard.outputs = clean;
              nextCard.output = clean[0];
            } else {
              delete nextCard.outputs;
              delete nextCard.output;
            }
            return nextCard;
          }),
        }),
        { recordHistory: true }
      );
    },

    applyRemoteFlows: (remoteFlows, remoteAccounts, preferredActiveId) => {
      if (!remoteFlows || remoteFlows.length === 0) return;
      const state = get();
      const activeStillExists = remoteFlows.some(
        (f) => f.id === state.activeFlowId
      );
      const nextActiveId = activeStillExists
        ? state.activeFlowId
        : preferredActiveId &&
            remoteFlows.some((f) => f.id === preferredActiveId)
          ? preferredActiveId
          : remoteFlows[0].id;
      const mergedAccounts = collectAccounts(
        remoteFlows,
        remoteAccounts ?? state.accounts
      );
      set({
        flows: remoteFlows,
        accounts: mergedAccounts,
        activeFlowId: nextActiveId,
        hydrated: true,
      });
      persistAll(remoteFlows, mergedAccounts, nextActiveId, false);
    },

    addCardStep: (cardId, text) => {
      const clean = text.trim();
      if (!clean) return;
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId) return c;
            return {
              ...c,
              steps: appendCardSubStep(c.steps, clean),
            };
          }),
        }),
        { recordHistory: true }
      );
    },

    updateCardStep: (cardId, stepId, text) => {
      const clean = text.trim();
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId || !c.steps) return c;
            const nextSteps = clean
              ? c.steps.map((s) => (s.id === stepId ? { ...s, text: clean } : s))
              : c.steps.filter((s) => s.id !== stepId);
            const nextCard = { ...c };
            if (nextSteps.length > 0) {
              nextCard.steps = nextSteps;
            } else {
              delete nextCard.steps;
            }
            return nextCard;
          }),
        }),
        { recordHistory: true }
      );
    },

    cycleCardStepStatus: (cardId, stepId) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId || !c.steps) return c;
            return {
              ...c,
              steps: cycleCardSubStep(c.steps, stepId),
            };
          }),
        }),
        { recordHistory: true }
      );
    },

    deleteCardStep: (cardId, stepId) => {
      mutateActiveFlow(
        (cur) => ({
          ...cur,
          cards: cur.cards.map((c) => {
            if (c.id !== cardId || !c.steps) return c;
            const nextSteps = c.steps.filter((s) => s.id !== stepId);
            const nextCard = { ...c };
            if (nextSteps.length > 0) {
              nextCard.steps = nextSteps;
            } else {
              delete nextCard.steps;
            }
            return nextCard;
          }),
        }),
        { recordHistory: true }
      );
    },

    connectCards: (sourceId, targetId) => {
      const state = get();
      const flow = state.flows.find((f) => f.id === state.activeFlowId);
      if (!flow) return null;
      if (!canConnectEdge(sourceId, targetId, flow.edges)) return null;

      const edge: FlowEdge = {
        id: `e-${crypto.randomUUID().slice(0, 8)}`,
        source: sourceId,
        target: targetId,
      };

      mutateActiveFlow(
        (cur) => {
          const nextEdges = [...cur.edges, edge];
          // Keep invariant: if source is incomplete and target was completed, reset target
          const src = cur.cards.find((c) => c.id === sourceId);
          const nextCards =
            src && src.status !== 'completed'
              ? applyCardStatus(cur.cards, nextEdges, targetId, 'incomplete') ?? cur.cards
              : cur.cards;
          return {
            ...cur,
            cards: nextCards,
            edges: nextEdges,
          };
        },
        { recordHistory: true }
      );

      return edge;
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

    addAccount: (rawName) => {
      const clean = sanitizeAccountName(rawName);
      if (!clean) return null;
      const state = get();
      if (state.accounts.includes(clean)) return clean;
      const nextAccounts = [...state.accounts, clean];
      set({ accounts: nextAccounts });
      persistAll(state.flows, nextAccounts, state.activeFlowId, true);
      return clean;
    },

    undo: () => {
      const state = get();
      const snap = state.undoStack[state.undoStack.length - 1];
      if (!snap || snap.flowId !== state.activeFlowId) return;
      const current = state.flows.find((f) => f.id === state.activeFlowId);
      if (!current) return;

      const redoSnap: FlowHistorySnapshot = {
        flowId: current.id,
        cards: cloneCards(current.cards),
        edges: current.edges.map((e) => ({ ...e })),
      };
      const nextFlows = state.flows.map((f) =>
        f.id === current.id
          ? {
              ...f,
              cards: snap.cards,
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
      persistAll(nextFlows, state.accounts, state.activeFlowId, true);
    },

    redo: () => {
      const state = get();
      const snap = state.redoStack[state.redoStack.length - 1];
      if (!snap || snap.flowId !== state.activeFlowId) return;
      const current = state.flows.find((f) => f.id === state.activeFlowId);
      if (!current) return;

      const undoSnap: FlowHistorySnapshot = {
        flowId: current.id,
        cards: cloneCards(current.cards),
        edges: current.edges.map((e) => ({ ...e })),
      };
      const nextFlows = state.flows.map((f) =>
        f.id === current.id
          ? {
              ...f,
              cards: snap.cards,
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
      persistAll(nextFlows, state.accounts, state.activeFlowId, true);
    },
  };
});
