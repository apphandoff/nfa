'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AgentModelLogo,
  ManualToolLogo,
  WorkKindIcon,
} from '@/components/flow/FlowIcons';
import { useFlowStore } from '@/lib/flow/store';
import {
  AGENT_MODELS,
  BRAIN_KINDS,
  MANUAL_KINDS,
  WORK_KINDS,
  type FlowEdge,
  type FlowNode,
  type FlowNodeKind,
} from '@/lib/flow/types';
import { ease } from '@/lib/motion';

interface FlowInspectorProps {
  node: FlowNode | null;
  edge: FlowEdge | null;
  onClose: () => void;
  onQuickSpawn: (sourceId: string, kind: FlowNodeKind) => void;
}

export function FlowInspector({
  node,
  edge,
  onClose,
  onQuickSpawn,
}: FlowInspectorProps) {
  const reduced = useReducedMotion();
  const updateNode = useFlowStore((s) => s.updateNode);
  const deleteNode = useFlowStore((s) => s.deleteNode);
  const updateEdge = useFlowStore((s) => s.updateEdge);
  const deleteEdge = useFlowStore((s) => s.deleteEdge);

  const [newArtifact, setNewArtifact] = useState('');

  if (!node && !edge) return null;

  return (
    <motion.aside
      aria-label="flow node inspector"
      data-testid="flow-inspector"
      initial={reduced ? { opacity: 0 } : { opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, x: 18 }}
      transition={{ duration: 0.2, ease: ease.out }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="glass-strong nfa-scroll absolute top-16 right-4 bottom-20 z-30 flex w-[296px] max-w-[calc(100%-2rem)] flex-col overflow-y-auto rounded-[24px] p-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--hairline)]">
        <span className="mono-label text-[var(--text-2)]">
          {node ? `${node.kind} block` : 'connection'}
        </span>
        <button
          type="button"
          aria-label="close inspector"
          onClick={onClose}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--hairline)] text-[13px] text-[var(--text-2)] hover:text-[var(--text-1)]"
        >
          ✕
        </button>
      </div>

      {/* Edge Inspector */}
      {edge && (
        <div className="mt-3.5 flex flex-col gap-3.5">
          <div>
            <label
              htmlFor="flow-edge-label"
              className="mono-hint block text-[var(--text-3)]"
            >
              branch / edge label
            </label>
            <input
              id="flow-edge-label"
              type="text"
              value={edge.label ?? ''}
              placeholder="e.g. looks clean → ship"
              onChange={(e) =>
                updateEdge(edge.id, { label: e.target.value })
              }
              className="mt-1.5 h-9 w-full rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-3 text-[13px] text-[var(--text-1)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)]"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-3 py-2.5 text-[12.5px] text-[var(--text-1)]">
            <span>enforce output dependency gate</span>
            <input
              type="checkbox"
              checked={Boolean(edge.isOutputGate)}
              onChange={(e) =>
                updateEdge(edge.id, { isOutputGate: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          <button
            type="button"
            onClick={() => deleteEdge(edge.id)}
            className="mt-2 h-9 w-full cursor-pointer rounded-xl border border-red-500/30 bg-red-500/10 text-[12.5px] font-medium text-red-400 transition-colors hover:bg-red-500/20"
          >
            remove connection
          </button>
        </div>
      )}

      {/* Node Inspector */}
      {node && (
        <div className="mt-3.5 flex flex-col gap-4">
          {/* Title + Subtitle */}
          <div className="flex flex-col gap-2.5">
            <div>
              <label
                htmlFor="flow-node-title"
                className="mono-hint block text-[var(--text-3)]"
              >
                title
              </label>
              <input
                id="flow-node-title"
                type="text"
                value={node.title}
                onChange={(e) =>
                  updateNode(node.id, { title: e.target.value })
                }
                className="mt-1 h-9 w-full rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-3 text-[13.5px] font-medium text-[var(--text-1)] focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="flow-node-subtitle"
                className="mono-hint block text-[var(--text-3)]"
              >
                short note
              </label>
              <input
                id="flow-node-subtitle"
                type="text"
                value={node.subtitle ?? ''}
                placeholder="what happens here..."
                onChange={(e) =>
                  updateNode(node.id, { subtitle: e.target.value })
                }
                className="mt-1 h-9 w-full rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-3 text-[12.5px] text-[var(--text-1)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="flow-node-notes"
                className="mono-hint block text-[var(--text-3)]"
              >
                prompt / brief
              </label>
              <textarea
                id="flow-node-notes"
                rows={3}
                value={node.notes ?? ''}
                placeholder="paste prompt, checklist, or thinking notes..."
                onChange={(e) =>
                  updateNode(node.id, { notes: e.target.value })
                }
                className="mt-1 w-full resize-none rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-3 py-2 text-[12.5px] leading-[1.45] text-[var(--text-1)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)]"
              />
            </div>
          </div>

          {/* Agent Model Picker */}
          {node.kind === 'agent' && (
            <>
              <div>
                <span className="mono-hint block text-[var(--text-3)]">
                  handoff model
                </span>
                <div className="mt-2 grid grid-cols-1 gap-1.5">
                  {AGENT_MODELS.map((m) => {
                    const active = node.model === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateNode(node.id, { model: m.id })}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-1)]'
                            : 'border-[var(--hairline)] bg-[var(--row)] text-[var(--text-2)] hover:text-[var(--text-1)]'
                        }`}
                      >
                        <AgentModelLogo model={m.id} size={17} />
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-medium text-[var(--text-1)]">
                            {m.label}
                          </span>
                          <span className="block font-mono text-[10px] text-[var(--text-3)]">
                            {m.surface}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mono-hint block text-[var(--text-3)]">
                  work type
                </span>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {WORK_KINDS.map((w) => {
                    const active = node.workKind === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => updateNode(node.id, { workKind: w.id })}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-1)]'
                            : 'border-[var(--hairline)] bg-[var(--row)] text-[var(--text-2)] hover:text-[var(--text-1)]'
                        }`}
                      >
                        <WorkKindIcon kind={w.id} size={12} />
                        <span>{w.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Output Artifacts List */}
          {node.kind === 'output' && (
            <div>
              <span className="mono-hint block text-[var(--text-3)]">
                required outputs (blocks downstream until green)
              </span>
              <div className="mt-2 flex flex-col gap-1.5">
                {(node.artifacts ?? []).map((art, i) => (
                  <div
                    key={`${art}-${i}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--text-1)]"
                  >
                    <span className="truncate">{art}</span>
                    <button
                      type="button"
                      aria-label={`remove output ${art}`}
                      onClick={() =>
                        updateNode(node.id, {
                          artifacts: (node.artifacts ?? []).filter(
                            (_, idx) => idx !== i
                          ),
                        })
                      }
                      className="cursor-pointer text-[var(--text-3)] hover:text-red-400"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newArtifact.trim();
                  if (!clean) return;
                  updateNode(node.id, {
                    artifacts: [...(node.artifacts ?? []), clean],
                  });
                  setNewArtifact('');
                }}
                className="mt-2 flex gap-1.5"
              >
                <input
                  type="text"
                  value={newArtifact}
                  onChange={(e) => setNewArtifact(e.target.value)}
                  placeholder="add file or folder..."
                  className="h-8 min-w-0 flex-1 rounded-xl border border-[var(--hairline)] bg-[var(--row)] px-2.5 font-mono text-[11.5px] text-[var(--text-1)] placeholder:text-[var(--text-3)]"
                />
                <button
                  type="submit"
                  className="h-8 cursor-pointer rounded-xl bg-[var(--island)] px-3 text-[11.5px] font-medium text-[var(--on-island)]"
                >
                  add
                </button>
              </form>
            </div>
          )}

          {/* Brain Checkpoint Mode */}
          {node.kind === 'brain' && (
            <div>
              <span className="mono-hint block text-[var(--text-3)]">
                thinking mode
              </span>
              <div className="mt-2 flex flex-col gap-1.5">
                {BRAIN_KINDS.map((b) => {
                  const active = node.brainKind === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() =>
                        updateNode(node.id, {
                          brainKind: b.id,
                          subtitle: b.label,
                        })
                      }
                      className={`cursor-pointer rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-indigo-400/70 bg-indigo-500/15 text-[var(--text-1)]'
                          : 'border-[var(--hairline)] bg-[var(--row)] text-[var(--text-2)] hover:text-[var(--text-1)]'
                      }`}
                    >
                      <span className="block text-[12.5px] font-medium text-[var(--text-1)]">
                        {b.label}
                      </span>
                      <span className="block text-[11px] text-[var(--text-3)]">
                        {b.prompt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Manual Tool Picker */}
          {node.kind === 'manual' && (
            <div>
              <span className="mono-hint block text-[var(--text-3)]">
                manual action
              </span>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {MANUAL_KINDS.map((m) => {
                  const active = node.manualKind === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        updateNode(node.id, {
                          manualKind: m.id,
                          subtitle: m.hint,
                        })
                      }
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-1)]'
                          : 'border-[var(--hairline)] bg-[var(--row)] text-[var(--text-2)] hover:text-[var(--text-1)]'
                      }`}
                    >
                      <ManualToolLogo kind={m.id} size={15} />
                      <span className="truncate text-[11.5px] font-medium text-[var(--text-1)]">
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick-attach downstream steps */}
          <div className="pt-2 border-t border-[var(--hairline)]">
            <span className="mono-hint block text-[var(--text-3)]">
              chain next step
            </span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(
                [
                  ['agent', '+ agent'],
                  ['output', '+ output gate'],
                  ['brain', '+ brain'],
                  ['manual', '+ manual'],
                  ['decision', '+ branch'],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onQuickSpawn(node.id, kind)}
                  className="cursor-pointer rounded-full border border-[var(--hairline)] bg-[var(--row)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-1)]"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => deleteNode(node.id)}
            className="mt-1 h-9 w-full cursor-pointer rounded-xl border border-red-500/30 bg-red-500/10 text-[12.5px] font-medium text-red-400 transition-colors hover:bg-red-500/20"
          >
            delete block
          </button>
        </div>
      )}
    </motion.aside>
  );
}
