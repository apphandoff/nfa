'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BrainOrb } from '@/components/flow/BrainOrb';
import {
  AgentModelLogo,
  ManualToolLogo,
  WorkKindIcon,
} from '@/components/flow/FlowIcons';
import { SwipeHandoffButton } from '@/components/flow/SwipeHandoffButton';
import type { NodeReadiness } from '@/lib/flow/engine';
import {
  getAgentModelMeta,
  getBrainKindMeta,
  getManualKindMeta,
  getWorkKindMeta,
  type FlowNode,
  type FlowNodeKind,
} from '@/lib/flow/types';

export const NODE_WIDTH = 286;

interface FlowNodeCardProps {
  node: FlowNode;
  readiness: NodeReadiness;
  selected: boolean;
  recentlyUnlocked: boolean;
  isConnectingFrom: boolean;
  canReceiveConnection: boolean;
  onSelect: (nodeId: string) => void;
  onStartDrag: (nodeId: string, e: React.PointerEvent<HTMLDivElement>) => void;
  onStartConnect: (nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => void;
  onCompleteConnect: (targetNodeId: string) => void;
  onHandoff: (nodeId: string, origin: { x: number; y: number }) => void;
  onToggleDone: (nodeId: string, origin: { x: number; y: number }) => void;
  onQuickSpawn: (sourceId: string, kind: FlowNodeKind) => void;
}

export function FlowNodeCard({
  node,
  readiness,
  selected,
  recentlyUnlocked,
  isConnectingFrom,
  canReceiveConnection,
  onSelect,
  onStartDrag,
  onStartConnect,
  onCompleteConnect,
  onHandoff,
  onToggleDone,
  onQuickSpawn,
}: FlowNodeCardProps) {
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);

  const isDone = readiness.state === 'done';
  const isBlocked = readiness.state === 'blocked';
  const isHandedOff = readiness.state === 'handed_off';

  const modelMeta = node.kind === 'agent' ? getAgentModelMeta(node.model) : null;
  const workMeta = node.kind === 'agent' ? getWorkKindMeta(node.workKind) : null;
  const manualMeta =
    node.kind === 'manual' ? getManualKindMeta(node.manualKind) : null;
  const brainMeta =
    node.kind === 'brain' ? getBrainKindMeta(node.brainKind) : null;

  const accent = isDone
    ? '#10B981'
    : node.kind === 'agent'
      ? (modelMeta?.accent ?? '#5B9BFF')
      : node.kind === 'output'
        ? '#F59E0B'
        : node.kind === 'brain'
          ? '#818CF8'
          : node.kind === 'decision'
            ? '#E879F9'
            : (manualMeta?.accent ?? '#94A3B8');

  function getClickOrigin(e: React.MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  return (
    <motion.div
      data-flow-node={node.id}
      data-flow-kind={node.kind}
      data-flow-state={readiness.state}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onPointerDown={(e) => {
        if (canReceiveConnection) {
          e.stopPropagation();
          onCompleteConnect(node.id);
          return;
        }
        onStartDrag(node.id, e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (canReceiveConnection) {
          onCompleteConnect(node.id);
          return;
        }
        onSelect(node.id);
      }}
      initial={reduced ? false : { scale: 0.96, opacity: 0 }}
      animate={{
        scale: recentlyUnlocked && !reduced ? [1, 1.03, 1] : 1,
        opacity: isBlocked ? 0.78 : 1,
      }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      style={{
        left: node.x,
        top: node.y,
        width: NODE_WIDTH,
      }}
      className={`group/node absolute select-none rounded-[22px] border transition-[border-color,box-shadow,background-color] duration-200 ${
        node.kind === 'output'
          ? 'border-dashed'
          : 'border-solid'
      } ${
        isDone
          ? 'border-emerald-500/55 bg-emerald-500/[0.08] shadow-[0_12px_32px_-18px_rgba(16,185,129,0.45)]'
          : recentlyUnlocked
            ? 'border-emerald-400/75 bg-[var(--row)] shadow-[0_0_0_3px_rgba(52,211,153,0.18)]'
            : selected
              ? 'border-[var(--accent)] bg-[var(--row-hover)] shadow-[0_16px_38px_-16px_rgba(0,0,0,0.5)]'
              : isHandedOff
                ? 'border-[var(--glass-edge)] bg-[var(--row)] shadow-[0_12px_32px_-18px_rgba(0,0,0,0.45)]'
                : 'border-[var(--hairline)] bg-[var(--row)] hover:border-[var(--glass-edge)]'
      } ${canReceiveConnection ? 'ring-2 ring-[var(--accent)]/60 cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
    >
      {/* Holographic emerald sheen sweep when marked green (inspired by spin-to-reveal foil) */}
      {isDone && (
        <div
          aria-hidden="true"
          className="flow-foil-sheen pointer-events-none absolute inset-0 overflow-hidden rounded-[22px]"
        />
      )}

      {/* Top accent hairline for active/handed-off nodes */}
      {!isDone && (isHandedOff || node.kind === 'brain' || node.kind === 'decision') && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-5 top-0 h-[1.5px] rounded-full opacity-80"
          style={{
            background: `linear-gradient(90deg, transparent, ${accent}, transparent)`,
          }}
        />
      )}

      {/* Left Input Port */}
      <button
        type="button"
        aria-label={`connect into ${node.title}`}
        title="input port — drop connection here"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (canReceiveConnection) {
            onCompleteConnect(node.id);
          }
        }}
        className={`absolute top-1/2 -left-[7px] z-20 flex h-3.5 w-3.5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border transition-all duration-150 ${
          canReceiveConnection
            ? 'scale-125 border-[var(--accent)] bg-[var(--accent)] shadow-[0_0_12px_var(--accent)]'
            : isDone
              ? 'border-emerald-400 bg-emerald-500'
              : 'border-[var(--glass-edge)] bg-[var(--window)] opacity-75 group-hover/node:opacity-100'
        }`}
      />

      {/* Right Output Port */}
      <button
        type="button"
        aria-label={`connect from ${node.title}`}
        title="drag or click to wire to another step"
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartConnect(node.id, e);
        }}
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-1/2 -right-[7px] z-20 flex h-3.5 w-3.5 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full border transition-all duration-150 ${
          isConnectingFrom
            ? 'scale-125 border-[var(--accent)] bg-[var(--accent)] shadow-[0_0_12px_var(--accent)]'
            : isDone
              ? 'border-emerald-400 bg-emerald-500'
              : 'border-[var(--glass-edge)] bg-[var(--window)] opacity-75 hover:scale-125 hover:border-[var(--accent)] group-hover/node:opacity-100'
        }`}
      />

      {/* Card Body */}
      <div className="relative z-10 p-3.5">
        {/* Header Row: Brand/Type + Status Badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {node.kind === 'agent' && modelMeta && (
              <>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-[var(--hairline)] bg-[var(--window)]">
                  <AgentModelLogo model={modelMeta.id} size={17} />
                </span>
                <span className="truncate font-mono text-[10.5px] tracking-[0.04em] text-[var(--text-2)]">
                  {modelMeta.shortLabel}
                </span>
              </>
            )}

            {node.kind === 'output' && (
              <>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[9px] border border-amber-500/40 bg-amber-500/12 text-amber-500">
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M2.5 5.2L8 2.2L13.5 5.2V10.8L8 13.8L2.5 10.8V5.2Z"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinejoin="round"
                    />
                    <path d="M8 8V13.8M8 8L13.5 5.2M8 8L2.5 5.2" stroke="currentColor" strokeWidth="1.15" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-mono text-[10px] tracking-[0.08em] text-amber-500 uppercase">
                  output gate
                </span>
              </>
            )}

            {node.kind === 'brain' && brainMeta && (
              <>
                <BrainOrb size={36} completed={isDone} hovered={hovered} />
                <div className="min-w-0">
                  <span className="block truncate font-mono text-[10px] tracking-[0.08em] text-indigo-400 uppercase">
                    brain · {brainMeta.label}
                  </span>
                </div>
              </>
            )}

            {node.kind === 'manual' && manualMeta && (
              <>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-[var(--hairline)] bg-[var(--window)] text-[var(--text-1)]">
                  <ManualToolLogo kind={manualMeta.id} size={15} />
                </span>
                <span className="truncate font-mono text-[10.5px] tracking-[0.04em] text-[var(--text-2)]">
                  {manualMeta.label}
                </span>
              </>
            )}

            {node.kind === 'decision' && (
              <>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[9px] border border-fuchsia-500/40 bg-fuchsia-500/12 text-fuchsia-500">
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M8 2L14 8L8 14L2 8L8 2Z"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-mono text-[10px] tracking-[0.08em] text-fuchsia-500 uppercase">
                  decision
                </span>
              </>
            )}
          </div>

          {/* Right status / quick green mark */}
          {node.kind === 'agent' && workMeta && (
            <span
              title={workMeta.label}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--window)]/70 px-2 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
            >
              <WorkKindIcon kind={workMeta.id} size={11} />
              <span>{workMeta.short}</span>
            </span>
          )}

          {node.kind !== 'agent' && isDone && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-400">
              ✓ green
            </span>
          )}
        </div>

        {/* Title */}
        <h3 className="mt-2.5 text-[14.5px] leading-[1.3] font-medium tracking-[-0.01em] text-[var(--text-1)]">
          {node.title}
        </h3>

        {node.subtitle && (
          <p className="mt-0.5 text-[12px] leading-[1.35] text-[var(--text-2)]">
            {node.subtitle}
          </p>
        )}

        {/* Output Artifact Chips */}
        {node.kind === 'output' && node.artifacts && node.artifacts.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {node.artifacts.map((art, idx) => (
              <span
                key={`${art}-${idx}`}
                className={`inline-flex max-w-full items-center gap-1 truncate rounded-lg border px-2 py-0.5 font-mono text-[11px] ${
                  isDone
                    ? 'border-emerald-500/45 bg-emerald-500/14 text-emerald-500'
                    : 'border-[var(--hairline)] bg-[var(--window)] text-[var(--text-1)]'
                }`}
              >
                <span className="opacity-70">{isDone ? '✓' : '◇'}</span>
                <span className="truncate">{art}</span>
              </span>
            ))}
          </div>
        )}

        {/* Dependency Gate Lock Banner (hard output block!) */}
        {isBlocked && readiness.blockedByOutputs.length > 0 && (
          <div
            data-testid={`node-blocked-${node.id}`}
            className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.1] px-2.5 py-1.5 text-[11px] leading-[1.35] text-amber-500"
          >
            <span className="mt-0.5 shrink-0 font-mono text-[10px]">🔒</span>
            <span className="min-w-0">
              waiting on{' '}
              <span className="font-mono font-medium">
                {readiness.blockedByOutputs
                  .map((o) => o.artifacts?.[0] ?? o.title)
                  .join(', ')}
              </span>
            </span>
          </div>
        )}

        {/* Action Footer Row */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--hairline)]/70 pt-2">
          {isDone ? (
            <button
              type="button"
              aria-label={`reopen ${node.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleDone(node.id, getClickOrigin(e));
              }}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/45 bg-emerald-500/15 px-2.5 text-[11.5px] font-medium text-emerald-500 transition-colors hover:bg-emerald-500/25"
            >
              <span>✓</span>
              <span>{node.kind === 'output' ? 'received' : 'completed'}</span>
            </button>
          ) : isBlocked ? (
            <span className="truncate font-mono text-[10.5px] text-[var(--text-2)]">
              gated · deliver output
            </span>
          ) : node.kind === 'agent' && !isHandedOff ? (
            <SwipeHandoffButton
              accent={accent}
              ariaLabel={`handoff ${node.title} to ${modelMeta?.label ?? 'agent'}`}
              onHandoff={(origin) => onHandoff(node.id, origin)}
            />
          ) : node.kind === 'agent' && isHandedOff ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 font-mono text-[10px] text-[var(--text-1)]">
                <span className="hero-dot-pulse h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <span>active</span>
              </span>
              <button
                type="button"
                aria-label={`mark ${node.title} green`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleDone(node.id, getClickOrigin(e));
                }}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-emerald-500 px-2.5 text-[11.5px] font-medium text-black transition-transform hover:scale-[1.02] active:scale-95"
              >
                <span>✓</span>
                <span>done</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label={
                node.kind === 'output'
                  ? `mark ${node.title} received`
                  : `mark ${node.title} green`
              }
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleDone(node.id, getClickOrigin(e));
              }}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/45 bg-emerald-500/14 px-2.5 text-[11.5px] font-medium text-emerald-500 transition-colors hover:bg-emerald-500 hover:text-black"
            >
              <span>✓</span>
              <span>
                {node.kind === 'output'
                  ? 'mark received'
                  : node.kind === 'brain'
                    ? 'thought clear'
                    : node.kind === 'decision'
                      ? 'branch picked'
                      : 'mark green'}
              </span>
            </button>
          )}

          {/* Contextual 1-click spawn next step / output / branch */}
          <div className="flex shrink-0 items-center gap-1 opacity-80 transition-opacity group-hover/node:opacity-100">
            {node.kind === 'agent' && (
              <button
                type="button"
                title="attach expected output gate"
                aria-label={`add output for ${node.title}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickSpawn(node.id, 'output');
                }}
                className="flex h-6 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border border-[var(--hairline)] bg-[var(--window)] px-2 font-mono text-[10px] text-[var(--text-2)] transition-colors hover:border-amber-500/60 hover:text-amber-500"
              >
                +out
              </button>
            )}
            <button
              type="button"
              title={
                node.kind === 'decision'
                  ? 'add new branch'
                  : 'add next step'
              }
              aria-label={
                node.kind === 'decision'
                  ? `add branch from ${node.title}`
                  : `add next step from ${node.title}`
              }
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onQuickSpawn(
                  node.id,
                  node.kind === 'output' ? 'agent' : 'agent'
                );
              }}
              className="flex h-6 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border border-[var(--hairline)] bg-[var(--window)] px-2 font-mono text-[10px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-1)]"
            >
              {node.kind === 'decision' ? '+branch' : '+next'}
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
