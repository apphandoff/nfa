'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { FlowNodeCard } from '@/components/flow/FlowNodeCard';
import { RailToc, type RailTocItem } from '@/components/ui/rail-toc';
import {
  canCompleteCard,
  formatShortTaskLabel,
  getCurrentStepIndex,
  migrateFlowProject,
  orderFlowChain,
  shouldCardWidenOnExpand,
} from '@/lib/flow/engine';
import { useFlowStore } from '@/lib/flow/store';
import {
  CARD_EXPANDED_WIDTH,
  CARD_MIN_HEIGHT,
  CARD_WIDTH,
  type FlowCard,
  type FlowProject,
} from '@/lib/flow/types';
import { createClient } from '@/lib/supabase/client';
import { useUiStore } from '@/lib/store/ui';

const LS_PROGRESS_POS_KEY = 'nfa:v3:progressPos';
const PROGRESS_DEFAULT_WIDTH = 320;
const PROGRESS_DEFAULT_HEIGHT = 288;

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(56, Math.abs(x2 - x1) * 0.44);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

interface ProgressPanelPos {
  x: number;
  y: number;
}

function readSavedProgressPos(): ProgressPanelPos | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LS_PROGRESS_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

function saveProgressPos(pos: ProgressPanelPos) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_PROGRESS_POS_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage errors
  }
}

export function FlowView() {
  const reduced = useReducedMotion();

  const flows = useFlowStore((s) => s.flows);
  const accounts = useFlowStore((s) => s.accounts);
  const activeFlowId = useFlowStore((s) => s.activeFlowId);
  const hydrated = useFlowStore((s) => s.hydrated);
  const selectedCardId = useFlowStore((s) => s.selectedCardId);
  const selectedEdgeId = useFlowStore((s) => s.selectedEdgeId);

  const hydrateFlows = useFlowStore((s) => s.hydrateFlows);
  const setActiveFlow = useFlowStore((s) => s.setActiveFlow);
  const createFlow = useFlowStore((s) => s.createFlow);
  const renameFlow = useFlowStore((s) => s.renameFlow);
  const duplicateFlow = useFlowStore((s) => s.duplicateFlow);
  const deleteFlow = useFlowStore((s) => s.deleteFlow);
  const selectCard = useFlowStore((s) => s.selectCard);
  const selectEdge = useFlowStore((s) => s.selectEdge);
  const setViewport = useFlowStore((s) => s.setViewport);
  const addCard = useFlowStore((s) => s.addCard);
  const updateCard = useFlowStore((s) => s.updateCard);
  const moveCard = useFlowStore((s) => s.moveCard);
  const commitCardMove = useFlowStore((s) => s.commitCardMove);
  const deleteCard = useFlowStore((s) => s.deleteCard);
  const setCardStatus = useFlowStore((s) => s.setCardStatus);
  const toggleCardType = useFlowStore((s) => s.toggleCardType);
  const setCardOutput = useFlowStore((s) => s.setCardOutput);
  const setCardOutputs = useFlowStore((s) => s.setCardOutputs);
  const applyRemoteFlows = useFlowStore((s) => s.applyRemoteFlows);
  const addCardStep = useFlowStore((s) => s.addCardStep);
  const updateCardStep = useFlowStore((s) => s.updateCardStep);
  const cycleCardStepStatus = useFlowStore((s) => s.cycleCardStepStatus);
  const deleteCardStep = useFlowStore((s) => s.deleteCardStep);
  const connectCards = useFlowStore((s) => s.connectCards);
  const deleteEdge = useFlowStore((s) => s.deleteEdge);
  const addAccount = useFlowStore((s) => s.addAccount);
  const undo = useFlowStore((s) => s.undo);
  const redo = useFlowStore((s) => s.redo);

  const setFlowUrlSlug = useUiStore((s) => s.setFlowSlug);

  const stageRef = useRef<HTMLDivElement>(null);
  const progressBoxRef = useRef<HTMLDivElement>(null);

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [creatingFlow, setCreatingFlow] = useState(false);
  const [newFlowName, setNewFlowName] = useState('');
  const [renamingFlowId, setRenamingFlowId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Bottom-right single "+" menu state
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addingAccount, setAddingAccount] = useState(false);
  const [accountDraft, setAccountDraft] = useState('');
  const [newlyCreatedCardId, setNewlyCreatedCardId] = useState<string | null>(null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const suppressCardExpandRef = useRef(false);

  // Right-click icon-only menu (complete / incomplete / delete)
  const [contextMenu, setContextMenu] = useState<{
    cardId: string;
    x: number;
    y: number;
  } | null>(null);

  const activeFlow = useMemo(
    () => flows.find((f) => f.id === activeFlowId) ?? flows[0],
    [flows, activeFlowId]
  );

  const [panZoom, setPanZoom] = useState(
    () => activeFlow?.viewport ?? { x: 48, y: 80, zoom: 0.85 }
  );
  const [animatingPan, setAnimatingPan] = useState(false);

  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [connectPointer, setConnectPointer] = useState<{
    x: number;
    y: number;
  } | null>(null);

  // Draggable progress panel position (null = default bottom-right above "+" button)
  const [progressPos, setProgressPos] = useState<ProgressPanelPos | null>(null);
  const progressDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const suppressProgressClickRef = useRef(false);

  const panSessionRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const cardDragRef = useRef<{
    cardId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const prevFlowIdRef = useRef<string | null>(null);
  const panZoomRef = useRef(panZoom);
  useEffect(() => {
    panZoomRef.current = panZoom;
  }, [panZoom]);

  // Hydrate persisted flows + saved progress list spot once on mount
  useEffect(() => {
    const initialSlug = useUiStore.getState().flowSlug;
    hydrateFlows(initialSlug);
    const savedPos = readSavedProgressPos();
    if (!savedPos) return;
    const raf = window.requestAnimationFrame(() => {
      setProgressPos(savedPos);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [hydrateFlows]);

  // Live canvas updates when an MCP agent or another session writes to Supabase
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (useUiStore.getState().previewMode) return;

    let disposed = false;
    let pullTimer: number | null = null;

    const pullRemote = () => {
      if (disposed || useUiStore.getState().previewMode) return;
      void fetch('/api/flows', { credentials: 'same-origin', cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            body: {
              flows?: unknown[];
              accounts?: string[];
              activeFlowId?: string | null;
            } | null
          ) => {
            if (disposed || !body || !Array.isArray(body.flows) || body.flows.length === 0) {
              return;
            }
            const migrated = body.flows
              .map((item) => migrateFlowProject(item))
              .filter((f): f is FlowProject => f !== null);
            if (migrated.length > 0) {
              applyRemoteFlows(migrated, body.accounts, body.activeFlowId);
            }
          }
        )
        .catch(() => {
          // Offline or unauthenticated
        });
    };

    const schedulePull = () => {
      if (pullTimer !== null) window.clearTimeout(pullTimer);
      pullTimer = window.setTimeout(() => {
        pullTimer = null;
        pullRemote();
      }, 150);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') schedulePull();
    };
    window.addEventListener('focus', schedulePull);
    document.addEventListener('visibilitychange', onVisibility);

    let supabaseClient: ReturnType<typeof createClient> | null = null;
    let channel: ReturnType<ReturnType<typeof createClient>['channel']> | null = null;

    if (!useUiStore.getState().previewMode) {
      fetch('/api/realtime/config', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(async (res) => {
          if (!res.ok || disposed) return;
          const cfg = (await res.json()) as {
            url?: string;
            publishableKey?: string;
          };
          if (disposed || !cfg.url || !cfg.publishableKey) return;
          supabaseClient = createClient(cfg.url, cfg.publishableKey);
          channel = supabaseClient
            .channel('nfa-flows-live')
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'flows' },
              () => schedulePull()
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'flow_accounts' },
              () => schedulePull()
            )
            .subscribe();
        })
        .catch(() => {
          // Realtime optional if offline or unauthenticated
        });
    }

    return () => {
      disposed = true;
      if (pullTimer !== null) window.clearTimeout(pullTimer);
      window.removeEventListener('focus', schedulePull);
      document.removeEventListener('visibilitychange', onVisibility);
      if (channel && supabaseClient) {
        try {
          void supabaseClient.removeChannel(channel);
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [applyRemoteFlows]);

  // Sync local viewport & clean URL slug whenever active flow switches
  useEffect(() => {
    if (!hydrated || !activeFlow) return;
    let raf: number | null = null;
    if (prevFlowIdRef.current !== activeFlow.id) {
      prevFlowIdRef.current = activeFlow.id;
      const nextViewport = activeFlow.viewport;
      raf = window.requestAnimationFrame(() => {
        setPanZoom(nextViewport);
      });
    }
    if (
      useUiStore.getState().view === 'tasks' &&
      useUiStore.getState().tasksTab === 'flow'
    ) {
      setFlowUrlSlug(activeFlow.slug);
    }
    return () => {
      if (raf !== null) window.cancelAnimationFrame(raf);
    };
  }, [activeFlow, hydrated, setFlowUrlSlug]);

  // Clamp saved progress panel position if window resizes
  useEffect(() => {
    const clampSaved = () => {
      setProgressPos((cur) => {
        if (!cur || !stageRef.current) return cur;
        const rect = stageRef.current.getBoundingClientRect();
        const boxW = progressBoxRef.current?.offsetWidth ?? PROGRESS_DEFAULT_WIDTH;
        const boxH = progressBoxRef.current?.offsetHeight ?? PROGRESS_DEFAULT_HEIGHT;
        const clampedX = Math.max(16, Math.min(rect.width - boxW - 16, cur.x));
        const clampedY = Math.max(16, Math.min(rect.height - boxH - 16, cur.y));
        return clampedX === cur.x && clampedY === cur.y
          ? cur
          : { x: clampedX, y: clampedY };
      });
    };
    window.addEventListener('resize', clampSaved);
    return () => window.removeEventListener('resize', clampSaved);
  }, []);

  // Keyboard Undo / Redo / Escape / Delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ui = useUiStore.getState();
      if (ui.view !== 'tasks' || ui.tasksTab !== 'flow' || ui.captureOpen) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        setConnectingFromId(null);
        setConnectPointer(null);
        setProjectMenuOpen(false);
        setAddMenuOpen(false);
        setAddingAccount(false);
        setContextMenu(null);
        setExpandedCardId(null);
        selectCard(null);
        selectEdge(null);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (selectedEdgeId) {
          e.preventDefault();
          deleteEdge(selectedEdgeId);
        } else if (selectedCardId) {
          e.preventDefault();
          deleteCard(selectedCardId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    deleteCard,
    deleteEdge,
    redo,
    selectCard,
    selectEdge,
    selectedCardId,
    selectedEdgeId,
    undo,
  ]);

  const cards = useMemo(() => activeFlow?.cards ?? [], [activeFlow]);
  const edges = useMemo(() => activeFlow?.edges ?? [], [activeFlow]);

  const cardById = useMemo(
    () => new Map<string, FlowCard>(cards.map((c) => [c.id, c])),
    [cards]
  );

  // Ordered chain for progress todo list
  const orderedChain = useMemo(
    () => orderFlowChain(cards, edges),
    [cards, edges]
  );

  const progressItems: RailTocItem[] = useMemo(
    () =>
      orderedChain.map(({ card, depth }) => ({
        id: card.id,
        label: formatShortTaskLabel(card.task, 34),
        depth,
        completed: card.status === 'completed',
      })),
    [orderedChain]
  );

  const activeStepIndex = useMemo(
    () => getCurrentStepIndex(orderedChain),
    [orderedChain]
  );

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const cur = panZoomRef.current;
      return {
        x: (clientX - rect.left - cur.x) / cur.zoom,
        y: (clientY - rect.top - cur.y) / cur.zoom,
      };
    },
    []
  );

  const animatePanTo = useCallback(
    (next: { x: number; y: number; zoom: number }) => {
      setAnimatingPan(true);
      setPanZoom(next);
      setViewport(next);
      window.setTimeout(() => setAnimatingPan(false), 320);
    },
    [setViewport]
  );

  const centerOnCard = useCallback(
    (cardId: string) => {
      const card = cardById.get(cardId);
      const el = stageRef.current;
      if (!card || !el) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      const zoom = Math.max(0.78, Math.min(1.05, panZoomRef.current.zoom));
      const cardH = card.actionable_step ? CARD_MIN_HEIGHT + 52 : CARD_MIN_HEIGHT;
      const next = {
        x: Math.round(w * 0.44 - (card.x + CARD_WIDTH / 2) * zoom),
        y: Math.round(h * 0.34 - (card.y + cardH / 2) * zoom),
        zoom,
      };
      animatePanTo(next);
      selectCard(cardId);
    },
    [animatePanTo, cardById, selectCard]
  );

  const fitView = useCallback(() => {
    const el = stageRef.current;
    if (!el || cards.length === 0) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of cards) {
      const ch = c.actionable_step ? CARD_MIN_HEIGHT + 56 : CARD_MIN_HEIGHT;
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x + CARD_WIDTH);
      maxY = Math.max(maxY, c.y + ch);
    }
    const contentW = Math.max(360, maxX - minX);
    const contentH = Math.max(220, maxY - minY);
    const padX = 76;
    const padY = 96;
    const zoom = Math.min(
      1.0,
      Math.max(0.42, Math.min((w - padX * 2) / contentW, (h - padY * 2) / contentH))
    );
    const next = {
      x: Math.round((w - contentW * zoom) / 2 - minX * zoom),
      y: Math.round((h - contentH * zoom) / 2 - minY * zoom),
      zoom,
    };
    animatePanTo(next);
  }, [animatePanTo, cards]);

  // Stage pointer interactions (pan, card drag, wire connect)
  function handleStagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    setProjectMenuOpen(false);
    setAddMenuOpen(false);
    setAddingAccount(false);
    setContextMenu(null);
    setExpandedCardId(null);
    if (connectingFromId) {
      setConnectingFromId(null);
      setConnectPointer(null);
      return;
    }
    selectCard(null);
    selectEdge(null);
    setAnimatingPan(false);
    panSessionRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: panZoom.x,
      origY: panZoom.y,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function handleStagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (connectingFromId) {
      setConnectPointer(screenToWorld(e.clientX, e.clientY));
      return;
    }

    if (cardDragRef.current) {
      const drag = cardDragRef.current;
      const dx = (e.clientX - drag.startX) / panZoom.zoom;
      const dy = (e.clientY - drag.startY) / panZoom.zoom;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        moveCard(drag.cardId, drag.origX + dx, drag.origY + dy, false);
      }
      return;
    }

    if (panSessionRef.current) {
      const p = panSessionRef.current;
      setPanZoom((cur) => ({
        ...cur,
        x: p.origX + (e.clientX - p.startX),
        y: p.origY + (e.clientY - p.startY),
      }));
    }
  }

  function handleStagePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (cardDragRef.current) {
      const drag = cardDragRef.current;
      cardDragRef.current = null;
      if (drag.moved) {
        commitCardMove(drag.cardId, drag.origX, drag.origY);
        suppressCardExpandRef.current = true;
        window.setTimeout(() => {
          suppressCardExpandRef.current = false;
        }, 80);
      }
      return;
    }
    if (panSessionRef.current) {
      panSessionRef.current = null;
      setViewport(panZoomRef.current);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setAnimatingPan(false);
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.07 : 0.93;
      const cur = panZoomRef.current;
      const nextZoom = Math.min(1.5, Math.max(0.4, cur.zoom * factor));
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = (mx - cur.x) / cur.zoom;
      const wy = (my - cur.y) / cur.zoom;
      const next = {
        x: mx - wx * nextZoom,
        y: my - wy * nextZoom,
        zoom: nextZoom,
      };
      setPanZoom(next);
      setViewport(next);
    } else {
      setPanZoom((cur) => ({
        ...cur,
        x: cur.x - e.deltaX,
        y: cur.y - e.deltaY,
      }));
    }
  }

  function handleStartCardDrag(
    cardId: string,
    e: React.PointerEvent<HTMLDivElement>
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);
    setAddMenuOpen(false);
    setProjectMenuOpen(false);
    const target = cardById.get(cardId);
    if (!target) return;
    cardDragRef.current = {
      cardId,
      startX: e.clientX,
      startY: e.clientY,
      origX: target.x,
      origY: target.y,
      moved: false,
    };
  }

  function handleStartConnect(
    sourceId: string,
    e: React.PointerEvent<HTMLButtonElement>
  ) {
    setContextMenu(null);
    setConnectingFromId(sourceId);
    setConnectPointer(screenToWorld(e.clientX, e.clientY));
  }

  function handleCompleteConnect(targetId: string) {
    if (!connectingFromId) return;
    connectCards(connectingFromId, targetId);
    setConnectingFromId(null);
    setConnectPointer(null);
  }

  function handleContextMenuCard(
    cardId: string,
    e: React.MouseEvent<HTMLDivElement>
  ) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(12, Math.min(rect.width - 156, e.clientX - rect.left));
    const y = Math.max(12, Math.min(rect.height - 64, e.clientY - rect.top));
    setProjectMenuOpen(false);
    setAddMenuOpen(false);
    setContextMenu({ cardId, x, y });
  }

  function handleAddNewCard(tool?: 'output') {
    const stage = stageRef.current;
    let created: FlowCard | null = null;
    if (cards.length === 0 && stage) {
      const centerX = (stage.clientWidth / 2 - panZoom.x) / panZoom.zoom - CARD_WIDTH / 2;
      const centerY = (stage.clientHeight / 2 - panZoom.y) / panZoom.zoom - CARD_MIN_HEIGHT / 2;
      created = addCard({ x: centerX, y: centerY, ...(tool ? { tool } : {}) });
    } else {
      created = addCard(tool ? { tool } : undefined);
    }
    setAddMenuOpen(false);
    setAddingAccount(false);
    if (created) {
      setNewlyCreatedCardId(created.id);
      const el = stageRef.current;
      if (el) {
        const zoom = Math.max(0.78, Math.min(1.0, panZoomRef.current.zoom));
        animatePanTo({
          x: Math.round(el.clientWidth * 0.45 - (created.x + CARD_WIDTH / 2) * zoom),
          y: Math.round(el.clientHeight * 0.46 - (created.y + CARD_MIN_HEIGHT / 2) * zoom),
          zoom,
        });
      }
    }
  }

  function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    const added = addAccount(accountDraft);
    if (added) {
      setAccountDraft('');
      setAddingAccount(false);
      setAddMenuOpen(false);
    }
  }

  // Draggable Progress List handlers
  function handleProgressPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const stage = stageRef.current;
    const box = progressBoxRef.current;
    if (!stage || !box) return;
    const stageRect = stage.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();

    progressDragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: boxRect.left - stageRect.left,
      origY: boxRect.top - stageRect.top,
      moved: false,
    };

    const onMove = (ev: PointerEvent) => {
      const drag = progressDragRef.current;
      const st = stageRef.current;
      const bx = progressBoxRef.current;
      if (!drag || !st || !bx) return;
      const dx = ev.clientX - drag.startClientX;
      const dy = ev.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) > 5) {
        drag.moved = true;
      }
      if (!drag.moved) return;

      const sRect = st.getBoundingClientRect();
      const nx = Math.max(16, Math.min(sRect.width - bx.offsetWidth - 16, drag.origX + dx));
      const ny = Math.max(16, Math.min(sRect.height - bx.offsetHeight - 16, drag.origY + dy));
      setProgressPos({ x: Math.round(nx), y: Math.round(ny) });
    };

    const onUp = () => {
      const drag = progressDragRef.current;
      progressDragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      if (drag?.moved) {
        suppressProgressClickRef.current = true;
        window.setTimeout(() => {
          suppressProgressClickRef.current = false;
        }, 60);
        setProgressPos((latest) => {
          if (latest) saveProgressPos(latest);
          return latest;
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  const connectingSource = connectingFromId
    ? cardById.get(connectingFromId) ?? null
    : null;

  const contextCard = contextMenu ? cardById.get(contextMenu.cardId) ?? null : null;
  const canCompleteContextCard = contextCard
    ? canCompleteCard(contextCard.id, cards, edges)
    : false;

  return (
    <div
      data-testid="flow-studio-root"
      className="relative h-full w-full overflow-clip select-none"
      style={{
        background:
          'radial-gradient(ellipse 85% 70% at 50% 18%, #F7F7F9 0%, #F1F1F3 62%, #ECECEF 100%)',
      }}
    >
      {/* Infinite Canvas Stage */}
      <div
        ref={stageRef}
        data-testid="flow-stage"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onWheel={handleWheel}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu(null);
        }}
        className="absolute inset-0 overflow-clip"
      >
        {/* Pan / Zoom World Layer */}
        <div
          className={`absolute inset-0 origin-top-left ${
            animatingPan && !reduced
              ? 'transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
              : ''
          }`}
          style={{
            transform: `translate3d(${panZoom.x}px, ${panZoom.y}px, 0) scale(${panZoom.zoom})`,
          }}
        >
          {/* Clean, Label-Free One-Way Wires */}
          <svg
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width="1"
            height="1"
          >
            {edges.map((edge) => {
              const src = cardById.get(edge.source);
              const tgt = cardById.get(edge.target);
              if (!src || !tgt) return null;

              const srcWidth =
                expandedCardId === src.id && shouldCardWidenOnExpand(src.task)
                  ? CARD_EXPANDED_WIDTH
                  : CARD_WIDTH;
              const x1 = src.x + srcWidth;
              const y1 = src.y + 96;
              const x2 = tgt.x;
              const y2 = tgt.y + 96;
              const d = bezierPath(x1, y1, x2, y2);

              const srcCompleted = src.status === 'completed';
              const isSelected = selectedEdgeId === edge.id;
              const stroke = isSelected
                ? '#1A1A1C'
                : srcCompleted
                  ? '#5FB685'
                  : '#CACAD2';

              const midX = (x1 + x2) / 2;
              const midY = (y1 + y2) / 2;

              return (
                <g key={edge.id} className="pointer-events-auto">
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={16}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setContextMenu(null);
                      selectEdge(isSelected ? null : edge.id);
                    }}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelected ? 2.1 : 1.65}
                    strokeLinecap="round"
                    className="transition-colors duration-200"
                  />
                  {/* Quiet terminal dot at target edge */}
                  <circle
                    cx={x2}
                    cy={y2}
                    r={2.5}
                    fill={stroke}
                    className="transition-colors duration-200"
                  />

                  {/* Minimal disconnect button only when wire is selected */}
                  {isSelected && (
                    <g
                      transform={`translate(${midX}, ${midY})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteEdge(edge.id);
                      }}
                    >
                      <circle
                        r={11}
                        fill="#FFFFFF"
                        stroke="rgba(26,26,28,0.12)"
                        strokeWidth={1}
                      />
                      <path
                        d="M-3.5 -3.5L3.5 3.5M3.5 -3.5L-3.5 3.5"
                        stroke="#6B6B72"
                        strokeWidth={1.5}
                        strokeLinecap="round"
                      />
                    </g>
                  )}
                </g>
              );
            })}

            {/* Live rubber-band wire while connecting */}
            {connectingSource && connectPointer && (
              <path
                d={bezierPath(
                  connectingSource.x + CARD_WIDTH,
                  connectingSource.y + 96,
                  connectPointer.x,
                  connectPointer.y
                )}
                fill="none"
                stroke="#6B6B72"
                strokeWidth={1.75}
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
            )}
          </svg>

          {/* Cards Layer */}
          {cards.map((card) => (
            <FlowNodeCard
              key={card.id}
              card={card}
              accounts={accounts}
              selected={selectedCardId === card.id}
              expanded={expandedCardId === card.id}
              canComplete={canCompleteCard(card.id, cards, edges)}
              autoFocusTask={newlyCreatedCardId === card.id}
              isConnectingFrom={connectingFromId === card.id}
              canReceiveConnection={
                Boolean(connectingFromId) && connectingFromId !== card.id
              }
              onSelect={(id) => {
                setContextMenu(null);
                if (newlyCreatedCardId && newlyCreatedCardId !== id) {
                  setNewlyCreatedCardId(null);
                }
                selectCard(id);
              }}
              onToggleExpand={(id) => {
                if (suppressCardExpandRef.current) return;
                setExpandedCardId((cur) => (cur === id ? null : id));
              }}
              onExpandCard={(id) => {
                setExpandedCardId(id);
              }}
              onStartDrag={handleStartCardDrag}
              onStartConnect={handleStartConnect}
              onCompleteConnect={handleCompleteConnect}
              onContextMenuCard={handleContextMenuCard}
              onUpdateCard={updateCard}
              onSetStatus={setCardStatus}
              onToggleType={toggleCardType}
              onSetOutput={setCardOutput}
              onSetOutputs={setCardOutputs}
              onAddAccount={addAccount}
              onAddSubStep={addCardStep}
              onUpdateSubStep={updateCardStep}
              onCycleSubStepStatus={cycleCardStepStatus}
              onDeleteSubStep={deleteCardStep}
            />
          ))}
        </div>
      </div>

      {/* Top-Left: Quiet Pipeline Switcher (preserved, zero counts) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-none absolute inset-x-5 top-5 z-20 flex items-center justify-between"
      >
        <div className="pointer-events-auto relative">
          <button
            type="button"
            aria-label="switch pipeline"
            aria-expanded={projectMenuOpen}
            data-testid="flow-project-switcher"
            onClick={() => {
              setContextMenu(null);
              setAddMenuOpen(false);
              setProjectMenuOpen((v) => !v);
            }}
            className="flex h-9 cursor-pointer items-center gap-2 rounded-full bg-white/95 px-4 text-[#1A1A1C] shadow-[0_8px_24px_-10px_rgba(18,18,24,0.12),0_1px_3px_rgba(18,18,24,0.04)] ring-1 ring-[#1A1A1C]/[0.05] backdrop-blur-md transition-shadow hover:shadow-[0_10px_28px_-10px_rgba(18,18,24,0.16)]"
          >
            <span className="font-display text-[17px] leading-none font-medium text-[#1A1A1C]">
              {activeFlow?.name ?? 'flow'}
            </span>
            <svg
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              aria-hidden="true"
              className="text-[#8E8E96]"
            >
              <path
                d="M3 4.5L6 7.5L9 4.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <AnimatePresence>
            {projectMenuOpen && (
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="absolute top-11 left-0 z-40 w-[248px] rounded-[18px] bg-white p-2 shadow-[0_18px_44px_-14px_rgba(18,18,24,0.18),0_2px_8px_-2px_rgba(18,18,24,0.05)] ring-1 ring-[#1A1A1C]/[0.05]"
              >
                <div className="flex flex-col gap-0.5">
                  {flows.map((flow) => {
                    const isActive = flow.id === activeFlow?.id;
                    const isRenaming = renamingFlowId === flow.id;
                    return (
                      <div
                        key={flow.id}
                        className={`group flex items-center gap-1.5 rounded-[12px] px-2.5 py-2 transition-colors ${
                          isActive
                            ? 'bg-[#EFEFF2] text-[#1A1A1C]'
                            : 'text-[#6B6B72] hover:bg-[#F5F5F7] hover:text-[#1A1A1C]'
                        }`}
                      >
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              renameFlow(flow.id, renameDraft);
                              setRenamingFlowId(null);
                            }}
                            className="flex flex-1 gap-1"
                          >
                            <input
                              autoFocus
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => {
                                renameFlow(flow.id, renameDraft);
                                setRenamingFlowId(null);
                              }}
                              className="h-6 min-w-0 flex-1 rounded-[7px] bg-white px-2 text-[13px] text-[#1A1A1C] ring-1 ring-black/[0.08]"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFlow(flow.id);
                              setProjectMenuOpen(false);
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center text-left"
                          >
                            <span className="truncate text-[13.5px] font-medium">
                              {flow.name}
                            </span>
                          </button>
                        )}
                        {!isRenaming && (
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              aria-label={`rename ${flow.name}`}
                              onClick={() => {
                                setRenamingFlowId(flow.id);
                                setRenameDraft(flow.name);
                              }}
                              className="cursor-pointer rounded p-1 text-[11px] text-[#8E8E96] opacity-0 transition-opacity group-hover:opacity-100 hover:text-[#1A1A1C]"
                            >
                              ✎
                            </button>
                            <button
                              type="button"
                              aria-label={`duplicate ${flow.name}`}
                              onClick={() => duplicateFlow(flow.id)}
                              className="cursor-pointer rounded p-1 text-[11px] text-[#8E8E96] opacity-0 transition-opacity group-hover:opacity-100 hover:text-[#1A1A1C]"
                            >
                              ⧉
                            </button>
                            <button
                              type="button"
                              aria-label={`delete ${flow.name}`}
                              data-testid={`flow-delete-${flow.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteFlow(flow.id);
                                setExpandedCardId(null);
                              }}
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[7px] text-[#9A9AA4] transition-colors hover:bg-[#FEE2E2]/70 hover:text-[#DC2626]"
                            >
                              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <path
                                  d="M3.2 4.5H12.8M6.2 4.5V3.4C6.2 3 6.5 2.7 6.9 2.7H9.1C9.5 2.7 9.8 3 9.8 3.4V4.5M4.5 4.5L5.1 12.6C5.15 13.1 5.55 13.5 6.05 13.5H9.95C10.45 13.5 10.85 13.1 10.9 12.6L11.5 4.5"
                                  stroke="currentColor"
                                  strokeWidth="1.35"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2 border-t border-black/[0.06] pt-2">
                  {creatingFlow ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        createFlow(newFlowName || 'new pipeline');
                        setNewFlowName('');
                        setCreatingFlow(false);
                        setProjectMenuOpen(false);
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        autoFocus
                        type="text"
                        aria-label="new pipeline name"
                        placeholder="name..."
                        value={newFlowName}
                        onChange={(e) => setNewFlowName(e.target.value)}
                        className="h-8 min-w-0 flex-1 rounded-[10px] bg-[#F3F3F6] px-2.5 text-[13px] text-[#1A1A1C] placeholder:text-[#8E8E96]"
                      />
                      <button
                        type="submit"
                        className="h-8 cursor-pointer rounded-[10px] bg-[#1A1A1C] px-3 text-[12px] font-medium text-white"
                      >
                        add
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      data-testid="flow-new-project-btn"
                      onClick={() => setCreatingFlow(true)}
                      className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[11px] bg-[#F3F3F6] text-[13px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#EAEAEF]"
                    >
                      <span>+</span>
                      <span>new pipeline</span>
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Quiet icon-only fit-to-view button (zero counts or text clutter) */}
        <button
          type="button"
          aria-label="fit flow to view"
          onClick={fitView}
          className="pointer-events-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/95 text-[#6B6B72] shadow-[0_8px_24px_-10px_rgba(18,18,24,0.12),0_1px_3px_rgba(18,18,24,0.04)] ring-1 ring-[#1A1A1C]/[0.05] backdrop-blur-md transition-colors hover:text-[#1A1A1C]"
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M2.5 5.5V3.5C2.5 2.95 2.95 2.5 3.5 2.5H5.5M10.5 2.5H12.5C13.05 2.5 13.5 2.95 13.5 3.5V5.5M13.5 10.5V12.5C13.5 13.05 13.05 13.5 12.5 13.5H10.5M5.5 13.5H3.5C2.95 13.5 2.5 13.05 2.5 12.5V10.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      {/* Right-Click Status Popover: EXACTLY TWO ICONS (green tick + red cross), NO WORDS */}
      <AnimatePresence>
        {contextMenu && contextCard && (
          <motion.div
            key={`ctx-${contextMenu.cardId}`}
            role="menu"
            aria-label="card status"
            data-testid="flow-status-context-menu"
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.12 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="absolute z-40 flex items-center gap-1.5 rounded-full bg-white p-1.5 shadow-[0_16px_38px_-10px_rgba(18,18,24,0.2),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.06]"
          >
            <button
              type="button"
              role="menuitem"
              aria-label="mark complete"
              aria-disabled={!canCompleteContextCard}
              disabled={!canCompleteContextCard}
              data-testid="status-mark-complete"
              onClick={() => {
                if (!canCompleteContextCard) return;
                setCardStatus(contextCard.id, 'completed');
                setContextMenu(null);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                canCompleteContextCard
                  ? 'cursor-pointer text-[#229A58] hover:bg-[#229A58]/10'
                  : 'cursor-not-allowed text-[#229A58]/30'
              }`}
            >
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M4.2 10.4L8.1 14.3L15.8 6.1"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <button
              type="button"
              role="menuitem"
              aria-label="mark incomplete"
              data-testid="status-mark-incomplete"
              onClick={() => {
                setCardStatus(contextCard.id, 'incomplete');
                setContextMenu(null);
              }}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#D94A4A] transition-colors hover:bg-[#D94A4A]/10"
            >
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M5.5 5.5L14.5 14.5M14.5 5.5L5.5 14.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>

            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-[#1A1A1C]/[0.08]" />

            <button
              type="button"
              role="menuitem"
              aria-label="delete card"
              data-testid="status-delete-card"
              onClick={() => {
                if (expandedCardId === contextCard.id) {
                  setExpandedCardId(null);
                }
                deleteCard(contextCard.id);
                setContextMenu(null);
              }}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#7A7A84] transition-colors hover:bg-[#D94A4A]/10 hover:text-[#D94A4A]"
            >
              <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <path
                  d="M3.5 5H14.5M6.8 5V3.8C6.8 3.35 7.15 3 7.6 3H10.4C10.85 3 11.2 3.35 11.2 3.8V5M5 5L5.7 14C5.76 14.58 6.24 15 6.82 15H11.18C11.76 15 12.24 14.58 12.3 14L13 5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Borderless, Larger Draggable RailToc directly on the canvas (no white card wrapper) */}
      {progressItems.length > 0 && (
        <div
          ref={progressBoxRef}
          data-testid="flow-progress-draggable"
          onPointerDown={handleProgressPointerDown}
          style={
            progressPos
              ? { left: progressPos.x, top: progressPos.y }
              : { right: 32, bottom: 72 }
          }
          className="absolute z-20 cursor-grab rounded-[16px] bg-[#F7F7FA]/82 px-3 py-2 backdrop-blur-[6px] active:cursor-grabbing"
        >
          <RailToc
            items={progressItems}
            activeIndex={activeStepIndex}
            title={activeFlow?.name ?? 'On this page'}
            onSelectItem={(id) => {
              if (suppressProgressClickRef.current) return;
              centerOnCard(id);
            }}
          />
        </div>
      )}

      {/* Single Bottom-Right "+" Button & Menu (Add card + Add account) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute right-6 bottom-6 z-30 flex flex-col items-end"
      >
        <AnimatePresence>
          {addMenuOpen && (
            <motion.div
              data-testid="flow-add-menu"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: 0.14 }}
              className="mb-2.5 w-[188px] rounded-[18px] bg-white p-1.5 shadow-[0_18px_44px_-14px_rgba(18,18,24,0.18),0_2px_8px_-2px_rgba(18,18,24,0.05)] ring-1 ring-[#1A1A1C]/[0.05]"
            >
              <button
                type="button"
                data-testid="flow-menu-add-card"
                onClick={() => handleAddNewCard()}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13.5px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#F3F3F6]"
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-[#6B6B72]">
                  <rect x="2.2" y="3" width="11.6" height="10" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M8 6V10M6 8H10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
                <span>Add card</span>
              </button>

              <button
                type="button"
                data-testid="flow-menu-add-output-card"
                onClick={() => handleAddNewCard('output')}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13.5px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#F3F3F6]"
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-[#6B6B72]">
                  <path d="M2.5 5.4L8 2.6L13.5 5.4V10.6L8 13.4L2.5 10.6V5.4Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
                  <path d="M2.5 5.4L8 8.2L13.5 5.4M8 8.2V13.4" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
                </svg>
                <span>Add output</span>
              </button>

              {addingAccount ? (
                <form
                  onSubmit={handleCreateAccount}
                  className="mt-1 flex items-center gap-1.5 px-1 pb-1"
                >
                  <input
                    autoFocus
                    type="text"
                    aria-label="account name"
                    data-testid="flow-add-account-input"
                    value={accountDraft}
                    onChange={(e) =>
                      setAccountDraft(e.target.value.replace(/\s+/g, ''))
                    }
                    placeholder="one-word name"
                    className="h-8 min-w-0 flex-1 rounded-[10px] bg-[#F3F3F6] px-2.5 text-[13px] text-[#1A1A1C] placeholder:text-[#8E8E96]"
                  />
                  <button
                    type="submit"
                    data-testid="flow-add-account-submit"
                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-[#1A1A1C] text-white transition-opacity hover:opacity-90"
                    aria-label="save account"
                  >
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M3.2 8.4L6.4 11.6L12.8 4.8"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  data-testid="flow-menu-add-account"
                  onClick={() => setAddingAccount(true)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13.5px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#F3F3F6]"
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-[#6B6B72]">
                    <circle cx="8" cy="5.5" r="2.4" stroke="currentColor" strokeWidth="1.4" />
                    <path
                      d="M3.4 13.2C4.1 10.9 5.8 9.8 8 9.8C10.2 9.8 11.9 10.9 12.6 13.2"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>Add account</span>
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="button"
          aria-label="add to flow"
          aria-expanded={addMenuOpen}
          data-testid="flow-add-button"
          onClick={() => {
            setContextMenu(null);
            setProjectMenuOpen(false);
            setAddingAccount(false);
            setAddMenuOpen((v) => !v);
          }}
          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-white text-[#1A1A1C] shadow-[0_12px_30px_-10px_rgba(18,18,24,0.18),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.05] transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97]"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className={`transition-transform duration-200 ${
              addMenuOpen ? 'rotate-45' : 'rotate-0'
            }`}
          >
            <path
              d="M10 4.2V15.8M4.2 10H15.8"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
