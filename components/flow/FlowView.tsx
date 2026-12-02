'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { FlowFxLayer } from '@/components/flow/FlowFxLayer';
import { FlowInspector } from '@/components/flow/FlowInspector';
import { FlowNodeCard, NODE_WIDTH } from '@/components/flow/FlowNodeCard';
import { getFlowProgress, getNodeReadiness } from '@/lib/flow/engine';
import { useFlowStore } from '@/lib/flow/store';
import type { FlowNode, FlowNodeKind } from '@/lib/flow/types';
import { useUiStore } from '@/lib/store/ui';

const ESTIMATED_NODE_HEIGHT = 156;

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(64, Math.abs(x2 - x1) * 0.48);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function FlowView() {
  const reduced = useReducedMotion();
  const flows = useFlowStore((s) => s.flows);
  const activeFlowId = useFlowStore((s) => s.activeFlowId);
  const hydrated = useFlowStore((s) => s.hydrated);
  const selectedNodeId = useFlowStore((s) => s.selectedNodeId);
  const selectedEdgeId = useFlowStore((s) => s.selectedEdgeId);
  const recentlyUnlockedIds = useFlowStore((s) => s.recentlyUnlockedIds);

  const hydrateFlows = useFlowStore((s) => s.hydrateFlows);
  const setActiveFlow = useFlowStore((s) => s.setActiveFlow);
  const createFlow = useFlowStore((s) => s.createFlow);
  const renameFlow = useFlowStore((s) => s.renameFlow);
  const duplicateFlow = useFlowStore((s) => s.duplicateFlow);
  const deleteFlow = useFlowStore((s) => s.deleteFlow);
  const selectNode = useFlowStore((s) => s.selectNode);
  const selectEdge = useFlowStore((s) => s.selectEdge);
  const setViewport = useFlowStore((s) => s.setViewport);
  const addNode = useFlowStore((s) => s.addNode);
  const moveNode = useFlowStore((s) => s.moveNode);
  const connectNodes = useFlowStore((s) => s.connectNodes);
  const setNodeStatus = useFlowStore((s) => s.setNodeStatus);
  const undo = useFlowStore((s) => s.undo);
  const redo = useFlowStore((s) => s.redo);

  const showToast = useUiStore((s) => s.showToast);
  const setFlowUrlSlug = useUiStore((s) => s.setFlowSlug);

  const stageRef = useRef<HTMLDivElement>(null);

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [creatingFlow, setCreatingFlow] = useState(false);
  const [newFlowName, setNewFlowName] = useState('');
  const [renamingFlowId, setRenamingFlowId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Local pan/zoom/drag state so pointer movement runs at 60fps without localStorage thrash
  const activeFlow = useMemo(
    () => flows.find((f) => f.id === activeFlowId) ?? flows[0],
    [flows, activeFlowId]
  );

  const [panZoom, setPanZoom] = useState(
    () => activeFlow?.viewport ?? { x: 40, y: 50, zoom: 0.88 }
  );
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [connectPointer, setConnectPointer] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const panSessionRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const nodeDragRef = useRef<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const prevFlowIdRef = useRef<string | null>(null);

  // Hydrate persisted flows once on client mount
  useEffect(() => {
    const initialSlug = useUiStore.getState().flowSlug;
    hydrateFlows(initialSlug);
  }, [hydrateFlows]);

  // Sync local viewport & clean URL slug whenever active flow switches (only after hydration)
  useEffect(() => {
    if (!hydrated || !activeFlow) return;
    if (prevFlowIdRef.current !== activeFlow.id) {
      prevFlowIdRef.current = activeFlow.id;
      setPanZoom(activeFlow.viewport);
    }
    if (
      useUiStore.getState().view === 'tasks' &&
      useUiStore.getState().tasksTab === 'flow'
    ) {
      setFlowUrlSlug(activeFlow.slug);
    }
  }, [activeFlow, hydrated, setFlowUrlSlug]);

  // Keyboard Undo/Redo/Escape inside flow studio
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
        selectNode(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [redo, selectNode, undo]);

  const nodes = useMemo(() => activeFlow?.nodes ?? [], [activeFlow]);
  const edges = useMemo(() => activeFlow?.edges ?? [], [activeFlow]);

  const readinessMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getNodeReadiness>>();
    for (const node of nodes) {
      map.set(node.id, getNodeReadiness(node.id, nodes, edges));
    }
    return map;
  }, [nodes, edges]);

  const progress = useMemo(() => getFlowProgress(nodes, edges), [nodes, edges]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );
  const selectedEdge = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) ?? null,
    [edges, selectedEdgeId]
  );

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - panZoom.x) / panZoom.zoom,
        y: (clientY - rect.top - panZoom.y) / panZoom.zoom,
      };
    },
    [panZoom]
  );

  const fitView = useCallback(() => {
    const el = stageRef.current;
    if (!el || nodes.length === 0) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.y + ESTIMATED_NODE_HEIGHT);
    }
    const contentW = Math.max(260, maxX - minX);
    const contentH = Math.max(180, maxY - minY);
    const padX = 72;
    const padY = 96;
    const zoom = Math.min(
      1.05,
      Math.max(0.45, Math.min((w - padX * 2) / contentW, (h - padY * 2) / contentH))
    );
    const next = {
      x: Math.round((w - contentW * zoom) / 2 - minX * zoom),
      y: Math.round((h - contentH * zoom) / 2 - minY * zoom),
      zoom,
    };
    setPanZoom(next);
    setViewport(next);
  }, [nodes, setViewport]);

  function handleStagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    setProjectMenuOpen(false);
    if (connectingFromId) {
      setConnectingFromId(null);
      setConnectPointer(null);
      return;
    }
    selectNode(null);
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

    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      const dx = (e.clientX - drag.startX) / panZoom.zoom;
      const dy = (e.clientY - drag.startY) / panZoom.zoom;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        moveNode(drag.nodeId, drag.origX + dx, drag.origY + dy, false);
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
    if (nodeDragRef.current) {
      nodeDragRef.current = null;
      return;
    }
    if (panSessionRef.current) {
      panSessionRef.current = null;
      setViewport(panZoom);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    // Allow pinch-zoom or ctrl+wheel to zoom; regular scroll pans smoothly
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const nextZoom = Math.min(1.5, Math.max(0.4, panZoom.zoom * factor));
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = (mx - panZoom.x) / panZoom.zoom;
      const wy = (my - panZoom.y) / panZoom.zoom;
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

  function handleStartNodeDrag(
    nodeId: string,
    e: React.PointerEvent<HTMLDivElement>
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const target = nodes.find((n) => n.id === nodeId);
    if (!target) return;
    nodeDragRef.current = {
      nodeId,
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
    setConnectingFromId(sourceId);
    setConnectPointer(screenToWorld(e.clientX, e.clientY));
  }

  function handleCompleteConnect(targetId: string) {
    if (!connectingFromId) return;
    const edge = connectNodes(connectingFromId, targetId);
    setConnectingFromId(null);
    setConnectPointer(null);
    if (edge) {
      showToast({
        message: edge.isOutputGate
          ? 'output gate linked — downstream waits until green'
          : 'steps connected',
        durationMs: 2400,
      });
    }
  }

  function handleHandoff(nodeId: string, origin: { x: number; y: number }) {
    setNodeStatus(nodeId, 'handed_off', origin);
    const node = nodes.find((n) => n.id === nodeId);
    showToast({
      message: `handed off "${node?.title ?? 'task'}"`,
      durationMs: 2200,
    });
  }

  function handleToggleDone(nodeId: string, origin: { x: number; y: number }) {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const nextStatus = node.status === 'done' ? 'idle' : 'done';
    const res = setNodeStatus(nodeId, nextStatus, origin);
    if (res.flowCompleted) {
      showToast({
        message: `flow "${activeFlow?.name}" 100% green`,
        durationMs: 3200,
      });
    } else if (res.unlockedIds.length > 0) {
      showToast({
        message: `output delivered · unlocked ${res.unlockedIds.length} downstream ${res.unlockedIds.length === 1 ? 'agent' : 'agents'}`,
        durationMs: 2800,
      });
    }
  }

  function handleQuickSpawn(sourceId: string, kind: FlowNodeKind) {
    addNode(kind, { connectFromId: sourceId });
  }

  function handleCreateNodeFromDock(kind: FlowNodeKind) {
    const el = stageRef.current;
    if (!el) {
      addNode(kind);
      return;
    }
    const center = {
      x: (el.clientWidth / 2 - panZoom.x) / panZoom.zoom - NODE_WIDTH / 2,
      y: (el.clientHeight / 2 - panZoom.y) / panZoom.zoom - 76,
    };
    const stagger = ((nodes.length % 5) - 2) * 18;
    addNode(kind, {
      x: center.x + stagger,
      y: center.y + stagger,
    });
  }

  const nodeById = useMemo(
    () => new Map<string, FlowNode>(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const connectingSource = connectingFromId
    ? nodeById.get(connectingFromId) ?? null
    : null;

  return (
    <div
      data-testid="flow-studio-root"
      className="relative h-full w-full overflow-clip bg-[var(--window)] select-none"
    >
      {/* Dedicated Infinite Canvas Stage (overflow-clip prevents programmatic scroll hijacking of HUD) */}
      <div
        ref={stageRef}
        data-testid="flow-stage"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onWheel={handleWheel}
        className="absolute inset-0 overflow-clip"
        style={{
          backgroundImage:
            'radial-gradient(circle, var(--hairline) 1.2px, transparent 1.2px)',
          backgroundSize: `${Math.round(26 * panZoom.zoom)}px ${Math.round(26 * panZoom.zoom)}px`,
          backgroundPosition: `${Math.round(panZoom.x)}px ${Math.round(panZoom.y)}px`,
        }}
      >
        {/* Infinite Pan/Zoom World Layer */}
        <div
          className="absolute inset-0 origin-top-left"
          style={{
            transform: `translate3d(${panZoom.x}px, ${panZoom.y}px, 0) scale(${panZoom.zoom})`,
          }}
        >
          {/* SVG Edges Layer */}
          <svg
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width="1"
            height="1"
          >
            <defs>
              <marker
                id="flow-arrow-muted"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 9 5 L 1 8 z" fill="var(--text-3)" />
              </marker>
              <marker
                id="flow-arrow-green"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 9 5 L 1 8 z" fill="#10B981" />
              </marker>
              <marker
                id="flow-arrow-amber"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 1 2 L 9 5 L 1 8 z" fill="#F59E0B" />
              </marker>
            </defs>

            {edges.map((edge) => {
              const src = nodeById.get(edge.source);
              const tgt = nodeById.get(edge.target);
              if (!src || !tgt) return null;

              const x1 = src.x + NODE_WIDTH;
              const y1 = src.y + 74;
              const x2 = tgt.x;
              const y2 = tgt.y + 74;
              const d = bezierPath(x1, y1, x2, y2);

              const srcDone = src.status === 'done';
              const srcHanded = src.status === 'handed_off';
              const isGatePending =
                (src.kind === 'output' || edge.isOutputGate) && !srcDone;
              const isSelected = selectedEdgeId === edge.id;

              const stroke = isSelected
                ? 'var(--accent)'
                : srcDone
                  ? '#10B981'
                  : isGatePending
                    ? '#F59E0B'
                    : srcHanded
                      ? 'var(--accent)'
                      : 'var(--text-3)';

              const marker = srcDone
                ? 'url(#flow-arrow-green)'
                : isGatePending
                  ? 'url(#flow-arrow-amber)'
                  : 'url(#flow-arrow-muted)';

              const midX = (x1 + x2) / 2;
              const midY = (y1 + y2) / 2;

              return (
                <g key={edge.id} className="pointer-events-auto">
                  {/* Invisible wide hit-path for easy edge selection */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={16}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectEdge(edge.id);
                    }}
                  />
                  {/* Soft glow behind completed or handed-off conduits */}
                  {(srcDone || srcHanded) && (
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={5}
                      strokeOpacity={0.16}
                    />
                  )}
                  {/* Primary conduit */}
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelected ? 2.4 : srcDone ? 2.1 : 1.65}
                    strokeDasharray={
                      isGatePending
                        ? '5 5'
                        : srcHanded
                          ? '7 5'
                          : undefined
                    }
                    markerEnd={marker}
                    className={
                      srcHanded && !reduced ? 'flow-edge-pulse' : undefined
                    }
                  />

                  {/* Optional Branch Label Pill */}
                  {edge.label && (
                    <g
                      transform={`translate(${midX}, ${midY})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectEdge(edge.id);
                      }}
                    >
                      <rect
                        x={-Math.max(44, edge.label.length * 3.8 + 14)}
                        y={-12}
                        width={Math.max(88, edge.label.length * 7.6 + 28)}
                        height={24}
                        rx={12}
                        fill="var(--row)"
                        stroke={isSelected ? 'var(--accent)' : 'var(--hairline)'}
                        strokeWidth={1}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--text-1)"
                        fontSize="11"
                        fontFamily="var(--font-mono)"
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Live rubber-band cable when dragging/connecting from a port */}
            {connectingSource && connectPointer && (
              <path
                d={bezierPath(
                  connectingSource.x + NODE_WIDTH,
                  connectingSource.y + 74,
                  connectPointer.x,
                  connectPointer.y
                )}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            )}
          </svg>

          {/* Nodes Layer */}
          {nodes.map((node) => {
            const readiness = readinessMap.get(node.id) ?? {
              state: 'ready' as const,
              blockedByOutputs: [],
              waitingUpstream: [],
              gatesClear: true,
            };
            return (
              <FlowNodeCard
                key={node.id}
                node={node}
                readiness={readiness}
                selected={selectedNodeId === node.id}
                recentlyUnlocked={recentlyUnlockedIds.includes(node.id)}
                isConnectingFrom={connectingFromId === node.id}
                canReceiveConnection={
                  Boolean(connectingFromId) && connectingFromId !== node.id
                }
                onSelect={selectNode}
                onStartDrag={handleStartNodeDrag}
                onStartConnect={handleStartConnect}
                onCompleteConnect={handleCompleteConnect}
                onHandoff={handleHandoff}
                onToggleDone={handleToggleDone}
                onQuickSpawn={handleQuickSpawn}
              />
            );
          })}
        </div>
      </div>

      {/* Top Floating Bar: Project Flow Switcher + Minimal Progress Readout + Fit */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-center justify-between gap-3"
      >
        {/* Left: Project Switcher Pill */}
        <div className="pointer-events-auto relative">
          <button
            type="button"
            aria-label="switch project flow"
            aria-expanded={projectMenuOpen}
            data-testid="flow-project-switcher"
            onClick={() => setProjectMenuOpen((v) => !v)}
            className="glass flex h-9 cursor-pointer items-center gap-2 rounded-full px-3.5 text-[13px] font-medium text-[var(--text-1)] transition-colors hover:border-[var(--accent)]/60"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="font-display text-[17px] leading-none font-medium">
              {activeFlow?.name ?? 'flow'}
            </span>
            <span className="font-mono text-[10px] text-[var(--text-3)]">
              ▾
            </span>
          </button>

          <AnimatePresence>
            {projectMenuOpen && (
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.15 }}
                className="glass-strong absolute top-11 left-0 z-40 w-[264px] rounded-[20px] p-2"
              >
                <div className="px-2.5 py-1.5">
                  <span className="mono-label text-[var(--text-3)]">
                    project flows
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  {flows.map((flow) => {
                    const isActive = flow.id === activeFlow?.id;
                    const isRenaming = renamingFlowId === flow.id;
                    const fProgress = getFlowProgress(flow.nodes, flow.edges);
                    return (
                      <div
                        key={flow.id}
                        className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 transition-colors ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-[var(--text-1)]'
                            : 'text-[var(--text-2)] hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]'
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
                              className="h-6 min-w-0 flex-1 rounded bg-[var(--window)] px-1.5 text-[12.5px] text-[var(--text-1)]"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFlow(flow.id);
                              setProjectMenuOpen(false);
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
                          >
                            <span className="truncate text-[13px] font-medium">
                              {flow.name}
                            </span>
                            <span className="tnum shrink-0 font-mono text-[10.5px] text-[var(--text-3)]">
                              {fProgress.done}/{fProgress.total}
                            </span>
                          </button>
                        )}
                        {!isRenaming && (
                          <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              title="rename flow"
                              aria-label={`rename ${flow.name}`}
                              onClick={() => {
                                setRenamingFlowId(flow.id);
                                setRenameDraft(flow.name);
                              }}
                              className="cursor-pointer rounded px-1 font-mono text-[10px] text-[var(--text-3)] hover:text-[var(--text-1)]"
                            >
                              ✎
                            </button>
                            <button
                              type="button"
                              title="duplicate flow"
                              aria-label={`duplicate ${flow.name}`}
                              onClick={() => duplicateFlow(flow.id)}
                              className="cursor-pointer rounded px-1 font-mono text-[10px] text-[var(--text-3)] hover:text-[var(--text-1)]"
                            >
                              ⧉
                            </button>
                            {flows.length > 1 && (
                              <button
                                type="button"
                                title="delete flow"
                                aria-label={`delete ${flow.name}`}
                                onClick={() => deleteFlow(flow.id)}
                                className="cursor-pointer rounded px-1 font-mono text-[10px] text-[var(--text-3)] hover:text-red-400"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2 border-t border-[var(--hairline)] pt-2">
                  {creatingFlow ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const created = createFlow(newFlowName || 'new project');
                        setNewFlowName('');
                        setCreatingFlow(false);
                        setProjectMenuOpen(false);
                        showToast({
                          message: `created flow "${created.name}"`,
                          durationMs: 2200,
                        });
                      }}
                      className="flex gap-1.5 px-1"
                    >
                      <input
                        autoFocus
                        type="text"
                        aria-label="new flow name"
                        placeholder="project flow name..."
                        value={newFlowName}
                        onChange={(e) => setNewFlowName(e.target.value)}
                        className="h-8 min-w-0 flex-1 rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-2.5 text-[12.5px] text-[var(--text-1)] placeholder:text-[var(--text-3)]"
                      />
                      <button
                        type="submit"
                        className="h-8 cursor-pointer rounded-xl bg-[var(--island)] px-2.5 text-[11.5px] font-medium text-[var(--on-island)]"
                      >
                        add
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      data-testid="flow-new-project-btn"
                      onClick={() => setCreatingFlow(true)}
                      className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--row)] text-[12.5px] font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--row-hover)]"
                    >
                      <span>+</span>
                      <span>new project flow</span>
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right: Minimal Progress & Fit Controls */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="glass hidden h-9 items-center gap-3 rounded-full px-3.5 sm:flex">
            <span className="tnum font-mono text-[11px] text-emerald-400">
              {progress.done}/{progress.total} green
            </span>
            {progress.handedOff > 0 && (
              <span className="tnum font-mono text-[11px] text-[var(--accent)]">
                {progress.handedOff} active
              </span>
            )}
            {progress.blocked > 0 && (
              <span className="tnum font-mono text-[11px] text-amber-400">
                {progress.blocked} gated
              </span>
            )}
          </div>

          <button
            type="button"
            aria-label="fit flow to view"
            title="fit workflow to screen"
            onClick={fitView}
            className="glass flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 font-mono text-[11px] text-[var(--text-2)] transition-colors hover:text-[var(--text-1)]"
          >
            <span>fit</span>
            <span className="tnum text-[var(--text-3)]">
              {Math.round(panZoom.zoom * 100)}%
            </span>
          </button>
        </div>
      </div>

      {/* Connecting Mode Hint */}
      {connectingFromId && (
        <div className="pointer-events-none absolute top-16 left-1/2 z-20 -translate-x-1/2 rounded-full border border-[var(--accent)]/50 bg-[var(--glass-strong)] px-3.5 py-1 font-mono text-[11px] text-[var(--text-1)]">
          click any block to connect · esc to cancel
        </div>
      )}

      {/* Contextual Right Inspector Drawer */}
      <AnimatePresence>
        {(selectedNode || selectedEdge) && (
          <FlowInspector
            node={selectedNode}
            edge={selectedEdge}
            onClose={() => {
              selectNode(null);
              selectEdge(null);
            }}
            onQuickSpawn={handleQuickSpawn}
          />
        )}
      </AnimatePresence>

      {/* Bottom Floating Creator Dock */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-none absolute inset-x-2 bottom-4 z-20 flex justify-center sm:inset-x-4"
      >
        <div className="glass-strong pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 sm:gap-1 sm:p-1.5">
          {(
            [
              { kind: 'agent', label: 'agent', dot: '#D97757' },
              { kind: 'output', label: 'output', dot: '#F59E0B' },
              { kind: 'brain', label: 'brain', dot: '#818CF8' },
              { kind: 'manual', label: 'manual', dot: '#60A5FA' },
              { kind: 'decision', label: 'branch', dot: '#E879F9' },
            ] as const
          ).map((item) => (
            <button
              key={item.kind}
              type="button"
              data-testid={`flow-add-${item.kind}`}
              onClick={() => handleCreateNodeFromDock(item.kind)}
              className="flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--row-hover)] hover:text-[var(--text-1)] sm:gap-1.5 sm:px-3 sm:text-[12px]"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: item.dot }}
              />
              <span>+{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Iridescent Ripple & Confetti FX Overlay */}
      <FlowFxLayer />
    </div>
  );
}
