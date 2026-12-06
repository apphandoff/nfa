'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CardStatusGlyph,
  OutputFormatIcon,
  StepStatusRing,
  TaskTypeIcon,
  ToolLogo,
} from '@/components/flow/FlowIcons';
import {
  getCollapsedStepsPreview,
  inferOutputFormat,
  resolveCardVisualStatus,
  shouldCardWidenOnExpand,
} from '@/lib/flow/engine';
import {
  CARD_EXPANDED_WIDTH,
  CARD_WIDTH,
  FLOW_TOOLS,
  OUTPUT_FORMATS,
  TASK_TYPES,
  getCardOutputs,
  type FlowArtifact,
  type FlowCard,
  type FlowCardStage,
  type FlowCardStatus,
  type FlowToolId,
  type OutputFormatId,
  type TaskTypeId,
} from '@/lib/flow/types';

interface FlowNodeCardProps {
  card: FlowCard;
  accounts: readonly string[];
  selected: boolean;
  expanded: boolean;
  canComplete: boolean;
  autoFocusTask?: boolean;
  isConnectingFrom: boolean;
  canReceiveConnection: boolean;
  onSelect: (cardId: string) => void;
  onToggleExpand: (cardId: string) => void;
  onExpandCard: (cardId: string) => void;
  onStartDrag: (cardId: string, e: React.PointerEvent<HTMLDivElement>) => void;
  onStartConnect: (cardId: string, e: React.PointerEvent<HTMLButtonElement>) => void;
  onCompleteConnect: (cardId: string) => void;
  onContextMenuCard: (cardId: string, e: React.MouseEvent<HTMLDivElement>) => void;
  onUpdateCard: (cardId: string, patch: Partial<Omit<FlowCard, 'id'>>) => void;
  onSetStatus: (cardId: string, nextStatus: FlowCardStatus) => boolean;
  onToggleType: (cardId: string, taskType: TaskTypeId) => void;
  onSetOutput: (cardId: string, output: FlowArtifact | undefined) => void;
  onSetOutputs?: (cardId: string, outputs: FlowArtifact[]) => void;
  onAddAccount: (rawName: string) => string | null;
  onAddSubStep: (cardId: string, text: string) => void;
  onUpdateSubStep: (cardId: string, stepId: string, text: string) => void;
  onCycleSubStepStatus: (cardId: string, stepId: string) => void;
  onDeleteSubStep: (cardId: string, stepId: string) => void;
}

type CardPopover = 'tool' | 'account' | 'format' | 'types' | 'status' | null;

const EXPAND_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 31,
  mass: 0.82,
};

export function FlowNodeCard({
  card,
  accounts,
  selected,
  expanded,
  canComplete,
  autoFocusTask = false,
  isConnectingFrom,
  canReceiveConnection,
  onSelect,
  onToggleExpand,
  onExpandCard,
  onStartDrag,
  onStartConnect,
  onCompleteConnect,
  onContextMenuCard,
  onUpdateCard,
  onSetStatus,
  onToggleType,
  onSetOutput,
  onSetOutputs,
  onAddAccount,
  onAddSubStep,
  onUpdateSubStep,
  onCycleSubStepStatus,
  onDeleteSubStep,
}: FlowNodeCardProps) {
  const reduced = useReducedMotion();
  const isCompleted = card.status === 'completed';
  const isOutputCard = card.tool === 'output';
  const visualStatus = resolveCardVisualStatus(card, canComplete);

  const [editingTask, setEditingTask] = useState(autoFocusTask);
  const [taskDraft, setTaskDraft] = useState(card.task);

  const [editingOutput, setEditingOutput] = useState(false);
  const [outputNameDraft, setOutputNameDraft] = useState(card.output?.name ?? '');
  const [outputFormatDraft, setOutputFormatDraft] = useState<OutputFormatId>(
    card.output?.format ?? 'any-text'
  );
  const [addingOutputItem, setAddingOutputItem] = useState(false);
  const [newOutputItemDraft, setNewOutputItemDraft] = useState('');
  const [editingOutputIdx, setEditingOutputIdx] = useState<number | null>(null);
  const [editingOutputItemDraft, setEditingOutputItemDraft] = useState('');

  const [editingStep, setEditingStep] = useState(false);
  const [stepDraft, setStepDraft] = useState(card.actionable_step ?? '');

  // Card internal sub-steps (top-right "+" button -> checklist with status rings)
  const [addingSubStep, setAddingSubStep] = useState(false);
  const [newSubStepDraft, setNewSubStepDraft] = useState('');
  const [editingSubStepId, setEditingSubStepId] = useState<string | null>(null);
  const [editingSubStepDraft, setEditingSubStepDraft] = useState('');

  const [openMenu, setOpenMenu] = useState<CardPopover>(null);
  const [newAccountDraft, setNewAccountDraft] = useState('');

  const cardRootRef = useRef<HTMLDivElement>(null);
  const taskTextareaRef = useRef<HTMLTextAreaElement>(null);
  const outputInputRef = useRef<HTMLInputElement>(null);
  const stepTextareaRef = useRef<HTMLTextAreaElement>(null);
  const newSubStepInputRef = useRef<HTMLInputElement>(null);
  const editSubStepInputRef = useRef<HTMLInputElement>(null);
  const clickTimerRef = useRef<number | null>(null);

  // Close popovers when clicking anywhere outside this card
  useEffect(() => {
    if (!openMenu) return;
    const onOutside = (e: PointerEvent) => {
      if (cardRootRef.current && !cardRootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [openMenu]);

  // Cleanup pending single-click expand timer
  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  // Auto-focus & auto-grow task textarea
  useEffect(() => {
    if (!editingTask) return;
    const el = taskTextareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [editingTask]);

  useEffect(() => {
    if (!editingTask) return;
    const el = taskTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [taskDraft, editingTask]);

  useEffect(() => {
    if (!editingOutput) return;
    outputInputRef.current?.focus();
    outputInputRef.current?.select();
  }, [editingOutput]);

  useEffect(() => {
    if (!editingStep) return;
    const el = stepTextareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [editingStep]);

  useEffect(() => {
    if (!editingStep) return;
    const el = stepTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [stepDraft, editingStep]);

  useEffect(() => {
    if (!addingSubStep) return;
    newSubStepInputRef.current?.focus();
  }, [addingSubStep]);

  useEffect(() => {
    if (!editingSubStepId) return;
    editSubStepInputRef.current?.focus();
    editSubStepInputRef.current?.select();
  }, [editingSubStepId]);

  const hasActionableStep = Boolean(card.actionable_step?.trim()) || editingStep;
  const hasOutput = Boolean(card.output?.name?.trim());
  const cardOutputs = getCardOutputs(card);
  const hasTypes = Boolean(card.type && card.type.length > 0);
  const steps = card.steps ?? [];
  const hasSteps = steps.length > 0 || addingSubStep;
  const { visible: topThreeSteps, hiddenCount } = getCollapsedStepsPreview(steps, 3);
  const overflowSteps = steps.slice(3);

  const needsLongTextExpand = shouldCardWidenOnExpand(card.task);
  const needsBottomExpand = overflowSteps.length > 0 || addingSubStep;
  const targetWidth =
    expanded && needsLongTextExpand ? CARD_EXPANDED_WIDTH : CARD_WIDTH;

  const isInteracting =
    editingTask ||
    editingOutput ||
    addingOutputItem ||
    editingOutputIdx !== null ||
    editingStep ||
    addingSubStep ||
    Boolean(editingSubStepId) ||
    openMenu !== null;

  function commitMultiOutputs(next: FlowArtifact[]) {
    if (onSetOutputs) {
      onSetOutputs(card.id, next);
    } else if (next.length > 0) {
      onUpdateCard(card.id, { outputs: next, output: next[0] });
    } else {
      onUpdateCard(card.id, { outputs: undefined, output: undefined });
    }
  }

  function handleAddOutputItem(keepOpen = false) {
    const clean = newOutputItemDraft.trim();
    if (clean) {
      commitMultiOutputs([
        ...cardOutputs,
        { name: clean, format: inferOutputFormat(clean) },
      ]);
      setNewOutputItemDraft('');
      if (keepOpen) return;
    }
    setAddingOutputItem(false);
  }

  function handleCommitEditOutputItem(idx: number) {
    const clean = editingOutputItemDraft.trim();
    if (!clean) {
      commitMultiOutputs(cardOutputs.filter((_, i) => i !== idx));
    } else {
      commitMultiOutputs(
        cardOutputs.map((o, i) =>
          i === idx ? { name: clean, format: inferOutputFormat(clean) } : o
        )
      );
    }
    setEditingOutputIdx(null);
    setEditingOutputItemDraft('');
  }

  function handleCycleOutputItemFormat(idx: number) {
    commitMultiOutputs(
      cardOutputs.map((o, i) => {
        if (i !== idx) return o;
        const pos = OUTPUT_FORMATS.indexOf(o.format);
        return { ...o, format: OUTPUT_FORMATS[(pos + 1) % OUTPUT_FORMATS.length] };
      })
    );
  }

  function cancelPendingClickExpand() {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  }

  function scheduleSingleClickExpand() {
    cancelPendingClickExpand();
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onToggleExpand(card.id);
    }, 185);
  }

  function beginEditTask() {
    cancelPendingClickExpand();
    setOpenMenu(null);
    setTaskDraft(card.task);
    setEditingTask(true);
  }

  function commitTask() {
    const clean = taskDraft.trim();
    if (clean !== card.task) {
      onUpdateCard(card.id, { task: clean });
    }
    setEditingTask(false);
  }

  function beginEditOutput() {
    cancelPendingClickExpand();
    setOpenMenu(null);
    setOutputNameDraft(card.output?.name ?? '');
    setOutputFormatDraft(card.output?.format ?? 'any-text');
    setEditingOutput(true);
  }

  function commitOutput() {
    const clean = outputNameDraft.trim();
    if (!clean) {
      onSetOutput(card.id, undefined);
    } else {
      const nextFormat =
        card.output && outputFormatDraft !== 'any-text'
          ? outputFormatDraft
          : inferOutputFormat(clean);
      onSetOutput(card.id, { name: clean, format: nextFormat });
    }
    setEditingOutput(false);
  }

  function beginEditStep() {
    cancelPendingClickExpand();
    setOpenMenu(null);
    setStepDraft(card.actionable_step ?? '');
    setEditingStep(true);
  }

  function commitStep() {
    const clean = stepDraft.trim();
    onUpdateCard(card.id, { actionable_step: clean || undefined });
    setEditingStep(false);
  }

  function handleSelectTool(tool: FlowToolId) {
    onUpdateCard(card.id, { tool });
    setOpenMenu(null);
  }

  function handleSelectFormat(format: OutputFormatId) {
    if (!card.output) return;
    onSetOutput(card.id, { name: card.output.name, format });
    setOpenMenu(null);
  }

  function handlePickAccount(account: string | undefined) {
    onUpdateCard(card.id, { account });
    setOpenMenu(null);
  }

  function handleAddInlineAccount(e: React.FormEvent) {
    e.preventDefault();
    const created = onAddAccount(newAccountDraft);
    if (created) {
      onUpdateCard(card.id, { account: created });
      setNewAccountDraft('');
      setOpenMenu(null);
    }
  }

  function handleOpenAddSubStep(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    cancelPendingClickExpand();
    setOpenMenu(null);
    onSelect(card.id);
    onExpandCard(card.id);
    setAddingSubStep(true);
  }

  function handleCommitNewSubStep(keepOpen = false) {
    const clean = newSubStepDraft.trim();
    if (clean) {
      onAddSubStep(card.id, clean);
      setNewSubStepDraft('');
      if (keepOpen) {
        window.requestAnimationFrame(() => newSubStepInputRef.current?.focus());
        return;
      }
    }
    setAddingSubStep(false);
  }

  function beginEditSubStep(stepId: string, currentText: string) {
    cancelPendingClickExpand();
    setOpenMenu(null);
    setEditingSubStepId(stepId);
    setEditingSubStepDraft(currentText);
  }

  function commitEditSubStep(stepId: string) {
    onUpdateSubStep(card.id, stepId, editingSubStepDraft);
    setEditingSubStepId(null);
    setEditingSubStepDraft('');
  }

  function renderSubStepRow(
    step: { id: string; text: string; status: 'done' | 'active' | 'pending' },
    index: number
  ) {
    const isEditingThis = editingSubStepId === step.id;
    return (
      <div
        key={step.id}
        data-testid={`card-substep-${card.id}-${index}`}
        data-substep-status={step.status}
        className="group/step flex items-center gap-2.5 py-[4px]"
      >
        <button
          type="button"
          aria-label={`toggle step ${step.text}`}
          data-testid={`card-substep-ring-${card.id}-${index}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            cancelPendingClickExpand();
            onCycleSubStepStatus(card.id, step.id);
          }}
          className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#1A1A1C]/20"
        >
          <StepStatusRing status={step.status} size={18} muted={isCompleted} />
        </button>

        {isEditingThis ? (
          <input
            ref={editSubStepInputRef}
            type="text"
            aria-label="edit step text"
            value={editingSubStepDraft}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setEditingSubStepDraft(e.target.value)}
            onBlur={() => commitEditSubStep(step.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitEditSubStep(step.id);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditingSubStepId(null);
              }
            }}
            className="min-w-0 flex-1 rounded-[6px] bg-[#F3F3F6] px-1.5 py-0.5 text-[14px] leading-[1.35] text-[#1A1A1C] focus:outline-none"
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation();
              beginEditSubStep(step.id, step.text);
            }}
            className={`min-w-0 flex-1 truncate text-[14px] leading-[1.38] transition-colors ${
              step.status === 'done'
                ? 'text-[#787882]'
                : step.status === 'active'
                  ? 'font-medium text-[#1A1A1C]'
                  : 'text-[#52525A]'
            }`}
          >
            {step.text}
          </span>
        )}

        {expanded && !isEditingThis && (
          <button
            type="button"
            aria-label={`remove step ${step.text}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
              onDeleteSubStep(card.id, step.id);
            }}
            className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#A0A0AA] opacity-0 transition-opacity group-hover/step:opacity-100 hover:bg-[#F3F3F6] hover:text-[#1A1A1C]"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M3 3L9 9M9 3L3 9"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}
      </div>
    );
  }

  const whiteCardInner = isOutputCard ? (
    <div
      data-card-kind="output"
      className={`relative flex min-h-[196px] flex-col justify-between px-6 pt-5 pb-5 transition-[background-color,box-shadow,opacity] duration-200 ${
        hasActionableStep ? 'rounded-[17px]' : 'rounded-[20px]'
      } ${
        isCompleted
          ? 'bg-[#F4FAF6] shadow-[0_12px_32px_-16px_rgba(24,78,48,0.11),0_2px_6px_-2px_rgba(24,78,48,0.04)] ring-1 ring-[#2B9A5B]/[0.2]'
          : expanded || selected
            ? 'bg-[#F8F8FA] shadow-[0_20px_48px_-14px_rgba(18,18,24,0.14),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.11]'
            : 'bg-[#F8F8FA] shadow-[0_14px_34px_-16px_rgba(18,18,24,0.09),0_2px_6px_-2px_rgba(18,18,24,0.04)] ring-1 ring-[#1A1A1C]/[0.06] hover:shadow-[0_18px_42px_-14px_rgba(18,18,24,0.12)]'
      }`}
    >
      {/* Output Card Header: NO tool icon, NO account — quiet title + add output + status ring */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 pt-0.5">
          {editingTask ? (
            <textarea
              ref={taskTextareaRef}
              rows={2}
              aria-label="edit output card title"
              data-testid={`card-task-input-${card.id}`}
              value={taskDraft}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setTaskDraft(e.target.value)}
              onBlur={commitTask}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  commitTask();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setTaskDraft(card.task);
                  setEditingTask(false);
                }
              }}
              className="block w-full resize-none overflow-hidden bg-transparent p-0 text-[18px] leading-[1.35] font-medium tracking-[-0.015em] text-[#1A1A1C] focus:outline-none"
            />
          ) : (
            <div
              data-testid={`card-task-${card.id}`}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect(card.id);
                beginEditTask();
              }}
              className={`w-full text-left text-[18px] leading-[1.35] font-medium tracking-[-0.015em] ${
                isCompleted
                  ? 'text-[#6A7870]'
                  : card.task
                    ? 'text-[#1A1A1C]'
                    : 'text-[#9A9AA4]'
              }`}
            >
              {card.task || '\u00A0'}
            </div>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="add output item"
            data-testid={`output-card-add-item-${card.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
              onSelect(card.id);
              setAddingOutputItem(true);
            }}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[9px] text-[#7A7A84] transition-colors hover:bg-[#ECECF0] hover:text-[#1A1A1C]"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 3.2V12.8M3.2 8H12.8"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <button
            type="button"
            aria-label={`card status ${visualStatus.kind}`}
            aria-expanded={openMenu === 'status'}
            data-testid={`card-status-${card.id}`}
            data-status-kind={visualStatus.kind}
            data-status-progress={visualStatus.progress.toFixed(2)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
              onSelect(card.id);
              setOpenMenu((cur) => (cur === 'status' ? null : 'status'));
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
            }}
            className="-mr-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-[1.08] active:scale-[0.94]"
          >
            <CardStatusGlyph
              kind={visualStatus.kind}
              progress={visualStatus.progress}
              size={20}
              withHalo
            />
          </button>

          <AnimatePresence>
            {openMenu === 'status' && (
              <motion.div
                data-testid={`card-status-menu-${card.id}`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.95 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute top-10 -right-1.5 z-40 flex items-center gap-1 rounded-full bg-white p-1.5 shadow-[0_14px_34px_-10px_rgba(18,18,24,0.2),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-black/[0.06]"
              >
                {(
                  [
                    { id: 'draft', label: 'draft' },
                    { id: 'in-progress', label: 'in progress' },
                    { id: 'in-review', label: 'in review' },
                  ] as const
                ).map((option) => {
                  const active = !isCompleted && visualStatus.kind === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-label={`set status ${option.label}`}
                      data-testid={`card-status-opt-${card.id}-${option.id}`}
                      onClick={() => {
                        if (isCompleted) onSetStatus(card.id, 'incomplete');
                        onUpdateCard(card.id, { stage: option.id as FlowCardStage });
                        setOpenMenu(null);
                      }}
                      className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 ${
                        active ? 'ring-1.5 ring-[#1A1A1C]/20' : ''
                      }`}
                    >
                      <CardStatusGlyph kind={option.id} size={18} withHalo />
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-label="set status completed"
                  data-testid={`card-status-opt-${card.id}-completed`}
                  disabled={!isCompleted && !canComplete}
                  onClick={() => {
                    if (isCompleted) {
                      setOpenMenu(null);
                      return;
                    }
                    if (!canComplete) return;
                    onSetStatus(card.id, 'completed');
                    setOpenMenu(null);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-transform duration-150 ${
                    isCompleted || canComplete
                      ? 'cursor-pointer hover:scale-105'
                      : 'cursor-not-allowed opacity-35'
                  } ${isCompleted ? 'ring-1.5 ring-[#53AE64]/45' : ''}`}
                >
                  <CardStatusGlyph kind="completed" size={18} withHalo />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Output Deliverables List (1..N items) */}
      <div className="mt-4 flex flex-col gap-1.5">
        {cardOutputs.map((artifact, idx) => (
          <div
            key={`${artifact.name}-${idx}`}
            data-testid={`output-card-item-${card.id}-${idx}`}
            className="group/out flex items-center gap-2 rounded-[10px] bg-white/90 px-2.5 py-1.5 ring-1 ring-[#1A1A1C]/[0.05]"
          >
            <button
              type="button"
              aria-label={`change format (${artifact.format})`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleCycleOutputItemFormat(idx);
              }}
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[7px] hover:bg-[#F3F3F6]"
            >
              <OutputFormatIcon format={artifact.format} size={16} muted={isCompleted} />
            </button>
            {editingOutputIdx === idx ? (
              <input
                autoFocus
                type="text"
                aria-label="edit output item"
                value={editingOutputItemDraft}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setEditingOutputItemDraft(e.target.value)}
                onBlur={() => handleCommitEditOutputItem(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCommitEditOutputItem(idx);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingOutputIdx(null);
                  }
                }}
                className="min-w-0 flex-1 bg-transparent text-[14px] text-[#1A1A1C] focus:outline-none"
              />
            ) : (
              <span
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  cancelPendingClickExpand();
                  setEditingOutputIdx(idx);
                  setEditingOutputItemDraft(artifact.name);
                }}
                className={`min-w-0 flex-1 truncate text-[14px] leading-[1.35] ${
                  isCompleted ? 'text-[#78887F]' : 'text-[#2C2C32]'
                }`}
              >
                {artifact.name}
              </span>
            )}
            <button
              type="button"
              aria-label={`remove ${artifact.name}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                commitMultiOutputs(cardOutputs.filter((_, i) => i !== idx));
              }}
              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#A0A0AA] opacity-0 transition-opacity group-hover/out:opacity-100 hover:bg-[#F3F3F6] hover:text-[#1A1A1C]"
            >
              <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M3 3L9 9M9 3L3 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}

        {addingOutputItem && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-2 rounded-[10px] bg-white px-2.5 py-1.5 ring-1 ring-[#1A1A1C]/[0.1]"
          >
            <OutputFormatIcon
              format={inferOutputFormat(newOutputItemDraft)}
              size={16}
            />
            <input
              autoFocus
              type="text"
              aria-label="new output item"
              data-testid={`output-card-new-input-${card.id}`}
              value={newOutputItemDraft}
              onChange={(e) => setNewOutputItemDraft(e.target.value)}
              onBlur={() => handleAddOutputItem(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddOutputItem(true);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setNewOutputItemDraft('');
                  setAddingOutputItem(false);
                }
              }}
              placeholder="file or deliverable…"
              className="min-w-0 flex-1 bg-transparent text-[14px] text-[#1A1A1C] placeholder:text-[#A0A0AA] focus:outline-none"
            />
          </div>
        )}
      </div>
    </div>
  ) : (
    <div
      className={`relative flex min-h-[196px] flex-col justify-between px-6 pt-5 pb-5 transition-[background-color,box-shadow,opacity] duration-200 ${
        hasActionableStep ? 'rounded-[17px]' : 'rounded-[20px]'
      } ${
        isCompleted
          ? hasActionableStep
            ? 'bg-[#F8FCF9] shadow-[0_1px_5px_-1px_rgba(20,56,36,0.06)] ring-1 ring-[#2B9A5B]/[0.14]'
            : 'bg-[#F8FCF9] shadow-[0_12px_32px_-16px_rgba(24,78,48,0.11),0_2px_6px_-2px_rgba(24,78,48,0.04)] ring-1 ring-[#2B9A5B]/[0.18]'
          : hasActionableStep
            ? 'bg-white shadow-[0_2px_10px_-3px_rgba(18,18,24,0.07),0_0_0_1px_rgba(26,26,28,0.035)]'
            : expanded
              ? 'bg-white shadow-[0_24px_56px_-16px_rgba(18,18,24,0.17),0_4px_12px_-3px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.09]'
              : selected
                ? 'bg-white shadow-[0_18px_44px_-14px_rgba(18,18,24,0.14),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.08]'
                : 'bg-white shadow-[0_14px_36px_-16px_rgba(18,18,24,0.1),0_2px_6px_-2px_rgba(18,18,24,0.04)] ring-1 ring-[#1A1A1C]/[0.035] hover:shadow-[0_18px_42px_-14px_rgba(18,18,24,0.13),0_3px_8px_-2px_rgba(18,18,24,0.05)]'
      }`}
    >
      {/* TOP ROW: Uniform larger AI Tool logo (left) + Account & Top-Right "+" step button (right) */}
      <div className="flex items-center justify-between gap-3">
        {/* Tool Logo (double-click to change tool) */}
        <div className="relative">
          <button
            type="button"
            aria-label={`change tool (${card.tool})`}
            data-testid={`card-tool-${card.id}`}
            onPointerDown={(e) => {
              if (e.detail >= 2) e.stopPropagation();
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
              onSelect(card.id);
              setOpenMenu((cur) => (cur === 'tool' ? null : 'tool'));
            }}
            className="flex h-10 w-10 -ml-1 cursor-pointer items-center justify-center rounded-[12px] transition-colors hover:bg-[#F3F3F6] focus-visible:outline-2 focus-visible:outline-[#1A1A1C]/20"
          >
            <ToolLogo tool={card.tool} size={34} muted={isCompleted} />
          </button>

          <AnimatePresence>
            {openMenu === 'tool' && (
              <motion.div
                data-testid={`card-tool-menu-${card.id}`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute top-12 left-0 z-40 grid w-[196px] grid-cols-4 gap-1 rounded-[16px] bg-white p-1.5 shadow-[0_16px_38px_-10px_rgba(18,18,24,0.2),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-black/[0.05]"
              >
                {FLOW_TOOLS.map((toolId) => {
                  const active = card.tool === toolId;
                  return (
                    <button
                      key={toolId}
                      type="button"
                      aria-label={toolId}
                      onClick={() => handleSelectTool(toolId)}
                      className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-[11px] transition-colors ${
                        active ? 'bg-[#EFEFF2] ring-1 ring-black/[0.06]' : 'hover:bg-[#F5F5F7]'
                      }`}
                    >
                      <ToolLogo tool={toolId} size={26} />
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Account (double-click to edit) + Top-Right "+" button to add steps inside card */}
        <div className="relative flex items-center gap-1.5">
          {card.account ? (
            <button
              type="button"
              aria-label={`account ${card.account}`}
              data-testid={`card-account-${card.id}`}
              onPointerDown={(e) => {
                if (e.detail >= 2) e.stopPropagation();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                cancelPendingClickExpand();
                onSelect(card.id);
                setOpenMenu((cur) => (cur === 'account' ? null : 'account'));
              }}
              className={`cursor-pointer rounded-[10px] px-2 py-1 text-[14px] leading-none font-medium tracking-[-0.01em] transition-colors hover:bg-[#F3F3F6] ${
                isCompleted ? 'text-[#84928A]' : 'text-[#55555E]'
              }`}
            >
              {card.account}
            </button>
          ) : (
            <button
              type="button"
              aria-label="set account"
              data-testid={`card-add-account-${card.id}`}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                cancelPendingClickExpand();
                onSelect(card.id);
                setOpenMenu((cur) => (cur === 'account' ? null : 'account'));
              }}
              onClick={(e) => {
                e.stopPropagation();
                cancelPendingClickExpand();
                onSelect(card.id);
                setOpenMenu((cur) => (cur === 'account' ? null : 'account'));
              }}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[#8E8E96] transition-opacity duration-150 hover:bg-[#F3F3F6] hover:text-[#1A1A1C] focus-visible:opacity-100 focus-visible:pointer-events-auto ${
                openMenu === 'account'
                  ? 'opacity-80 pointer-events-auto'
                  : 'opacity-0 pointer-events-none group-hover/card:opacity-65 group-hover/card:pointer-events-auto'
              }`}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="5.5" r="2.5" stroke="currentColor" strokeWidth="1.4" />
                <path
                  d="M3.5 13.2C4.2 10.9 5.9 9.8 8 9.8C10.1 9.8 11.8 10.9 12.5 13.2"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}

          {/* Top-right "+" icon to add steps inside the card */}
          <button
            type="button"
            aria-label="add step to card"
            data-testid={`card-add-substep-${card.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={handleOpenAddSubStep}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[9px] text-[#7A7A84] transition-colors duration-150 hover:bg-[#F0F0F4] hover:text-[#1A1A1C] focus-visible:outline-2 focus-visible:outline-[#1A1A1C]/20"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 3.2V12.8M3.2 8H12.8"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
              />
            </svg>
          </button>

          {/* Top-right corner circular status indicator */}
          <button
            type="button"
            aria-label={`card status ${visualStatus.kind}`}
            aria-expanded={openMenu === 'status'}
            data-testid={`card-status-${card.id}`}
            data-status-kind={visualStatus.kind}
            data-status-progress={visualStatus.progress.toFixed(2)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
              onSelect(card.id);
              setOpenMenu((cur) => (cur === 'status' ? null : 'status'));
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              cancelPendingClickExpand();
            }}
            className="-mr-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-[1.08] active:scale-[0.94] focus-visible:outline-2 focus-visible:outline-[#1A1A1C]/20"
          >
            <CardStatusGlyph
              kind={visualStatus.kind}
              progress={visualStatus.progress}
              size={20}
              withHalo
            />
          </button>

          <AnimatePresence>
            {openMenu === 'status' && (
              <motion.div
                data-testid={`card-status-menu-${card.id}`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.95 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute top-10 -right-1.5 z-40 flex items-center gap-1 rounded-full bg-white p-1.5 shadow-[0_14px_34px_-10px_rgba(18,18,24,0.2),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-black/[0.06]"
              >
                {(
                  [
                    { id: 'draft', label: 'draft' },
                    { id: 'in-progress', label: 'in progress' },
                    { id: 'in-review', label: 'in review' },
                  ] as const
                ).map((option) => {
                  const active = !isCompleted && visualStatus.kind === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-label={`set status ${option.label}`}
                      data-testid={`card-status-opt-${card.id}-${option.id}`}
                      onClick={() => {
                        if (isCompleted) {
                          onSetStatus(card.id, 'incomplete');
                        }
                        onUpdateCard(card.id, { stage: option.id as FlowCardStage });
                        setOpenMenu(null);
                      }}
                      className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 ${
                        active ? 'ring-1.5 ring-[#1A1A1C]/20' : ''
                      }`}
                    >
                      <CardStatusGlyph kind={option.id} size={18} withHalo />
                    </button>
                  );
                })}

                <button
                  type="button"
                  aria-label="set status completed"
                  data-testid={`card-status-opt-${card.id}-completed`}
                  disabled={!isCompleted && !canComplete}
                  onClick={() => {
                    if (isCompleted) {
                      setOpenMenu(null);
                      return;
                    }
                    if (!canComplete) return;
                    onSetStatus(card.id, 'completed');
                    setOpenMenu(null);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-transform duration-150 ${
                    isCompleted || canComplete
                      ? 'cursor-pointer hover:scale-105'
                      : 'cursor-not-allowed opacity-35'
                  } ${isCompleted ? 'ring-1.5 ring-[#53AE64]/45' : ''}`}
                >
                  <CardStatusGlyph kind="completed" size={18} withHalo />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {openMenu === 'account' && (
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute top-10 right-0 z-40 w-[164px] rounded-[16px] bg-white p-1.5 shadow-[0_14px_34px_-10px_rgba(18,18,24,0.18),0_2px_6px_-2px_rgba(18,18,24,0.06)] ring-1 ring-black/[0.05]"
              >
                <div className="flex flex-col gap-0.5">
                  {accounts.map((acc) => {
                    const active = card.account === acc;
                    return (
                      <button
                        key={acc}
                        type="button"
                        onClick={() => handlePickAccount(acc)}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-[10px] px-2.5 py-1.5 text-left text-[13.5px] transition-colors ${
                          active
                            ? 'bg-[#EFEFF2] font-medium text-[#1A1A1C]'
                            : 'text-[#6B6B72] hover:bg-[#F5F5F7] hover:text-[#1A1A1C]'
                        }`}
                      >
                        <span className="truncate">{acc}</span>
                        {active && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#1A1A1C]" />
                        )}
                      </button>
                    );
                  })}
                  {card.account && (
                    <button
                      type="button"
                      aria-label="clear account"
                      onClick={() => handlePickAccount(undefined)}
                      className="mt-0.5 flex w-full cursor-pointer items-center justify-center rounded-[10px] py-1 text-[#8E8E96] transition-colors hover:bg-[#F5F5F7] hover:text-[#1A1A1C]"
                    >
                      <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <path
                          d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  )}
                </div>

                <form onSubmit={handleAddInlineAccount} className="mt-1 border-t border-black/[0.05] pt-1">
                  <input
                    type="text"
                    aria-label="new account"
                    value={newAccountDraft}
                    onChange={(e) =>
                      setNewAccountDraft(e.target.value.replace(/\s+/g, ''))
                    }
                    placeholder="+"
                    className="h-7 w-full rounded-[9px] bg-[#F4F4F6] px-2.5 text-[13px] text-[#1A1A1C] placeholder:text-[#8E8E96]"
                  />
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* MIDDLE HERO: Task Sentence (double-click to edit; long text smoothly reveals in full when expanded) */}
      <div className="my-4 min-h-[52px]">
        {editingTask ? (
          <textarea
            ref={taskTextareaRef}
            rows={2}
            aria-label="edit task"
            data-testid={`card-task-input-${card.id}`}
            value={taskDraft}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setTaskDraft(e.target.value)}
            onBlur={commitTask}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitTask();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setTaskDraft(card.task);
                setEditingTask(false);
              }
            }}
            className="block w-full resize-none overflow-hidden bg-transparent p-0 text-[19px] leading-[1.36] font-medium tracking-[-0.015em] text-[#1A1A1C] focus:outline-none"
          />
        ) : (
          <div
            data-testid={`card-task-${card.id}`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onSelect(card.id);
              beginEditTask();
            }}
            className={`w-full text-left text-[19px] leading-[1.36] font-medium tracking-[-0.015em] transition-colors ${
              !expanded && needsLongTextExpand ? 'line-clamp-2' : ''
            } ${
              isCompleted
                ? 'text-[#6A7870]'
                : card.task
                  ? 'text-[#1A1A1C]'
                  : 'min-h-[30px] text-[#B8B8C0]'
            }`}
          >
            {card.task || '\u00A0'}
          </div>
        )}

        {/* CARD SUB-STEPS WITH STATUS RINGS (top 3 shown outside; smoothly expands from bottom on single click) */}
        {hasSteps && (
          <div
            data-testid={`card-substeps-${card.id}`}
            className="mt-3.5 flex flex-col"
          >
            {/* Top 3 steps always shown cleanly outside */}
            {topThreeSteps.map((step, i) => renderSubStepRow(step, i))}

            {/* Smooth bottom expansion for steps 4+ and inline step composer */}
            <AnimatePresence initial={false}>
              {(expanded && (overflowSteps.length > 0 || addingSubStep)) ||
              addingSubStep ? (
                <motion.div
                  key="expanded-substeps"
                  data-testid={`card-substeps-expanded-${card.id}`}
                  initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={reduced ? { duration: 0.1 } : EXPAND_SPRING}
                  className="overflow-hidden"
                >
                  {expanded &&
                    overflowSteps.map((step, idx) =>
                      renderSubStepRow(step, idx + 3)
                    )}

                  {addingSubStep && (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-2.5 py-[4px]"
                    >
                      <StepStatusRing
                        status={
                          steps.some((s) => s.status === 'active')
                            ? 'pending'
                            : 'active'
                        }
                        size={18}
                      />
                      <input
                        ref={newSubStepInputRef}
                        type="text"
                        aria-label="new step"
                        data-testid={`card-new-substep-input-${card.id}`}
                        value={newSubStepDraft}
                        onChange={(e) => setNewSubStepDraft(e.target.value)}
                        onBlur={() => handleCommitNewSubStep(false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCommitNewSubStep(true);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setNewSubStepDraft('');
                            setAddingSubStep(false);
                          }
                        }}
                        placeholder="Add a step…"
                        className="min-w-0 flex-1 bg-transparent py-0.5 text-[14px] leading-[1.35] text-[#1A1A1C] placeholder:text-[#A0A0AA] focus:outline-none"
                      />
                    </div>
                  )}
                </motion.div>
              ) : null}
            </AnimatePresence>

            {/* Subtle whisper indicator when more than 3 steps are tucked inside */}
            {!expanded && hiddenCount > 0 && (
              <div
                data-testid={`card-substeps-more-${card.id}`}
                className="mt-1 pl-[28px] text-[12px] font-medium text-[#9A9AA4]"
              >
                +{hiddenCount}
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM ROW: Output (name + format icon on its right) + Task-Type logos (bottom right) — double-click to edit */}
      <div className="flex min-h-[28px] items-center justify-between gap-3">
        {/* Output */}
        <div className="relative flex min-w-0 items-center gap-2">
          {editingOutput ? (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1.5"
            >
              <input
                ref={outputInputRef}
                type="text"
                aria-label="edit output name"
                data-testid={`card-output-input-${card.id}`}
                value={outputNameDraft}
                onChange={(e) => setOutputNameDraft(e.target.value)}
                onBlur={commitOutput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitOutput();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingOutput(false);
                  }
                }}
                className="w-[152px] rounded-[8px] bg-[#F3F3F6] px-2 py-0.5 text-[14px] text-[#1A1A1C] focus:outline-none"
              />
              <button
                type="button"
                aria-label={`output format ${outputFormatDraft}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const idx = OUTPUT_FORMATS.indexOf(outputFormatDraft);
                  const next = OUTPUT_FORMATS[(idx + 1) % OUTPUT_FORMATS.length];
                  setOutputFormatDraft(next);
                }}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[8px] hover:bg-[#F3F3F6]"
              >
                <OutputFormatIcon format={outputFormatDraft} size={18} />
              </button>
            </div>
          ) : hasOutput && card.output ? (
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                aria-label={`edit output ${card.output.name}`}
                data-testid={`card-output-${card.id}`}
                onPointerDown={(e) => {
                  if (e.detail >= 2) e.stopPropagation();
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onSelect(card.id);
                  beginEditOutput();
                }}
                className={`max-w-[190px] cursor-text truncate rounded-[8px] px-1 -mx-1 py-0.5 text-[14px] leading-none transition-colors hover:bg-[#F3F3F6] ${
                  isCompleted ? 'text-[#8E8E96]' : 'text-[#6B6B72]'
                }`}
              >
                {card.output.name}
              </button>
              <button
                type="button"
                aria-label={`change output format (${card.output.format})`}
                data-testid={`card-output-format-${card.id}`}
                onPointerDown={(e) => {
                  if (e.detail >= 2) e.stopPropagation();
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  cancelPendingClickExpand();
                  onSelect(card.id);
                  setOpenMenu((cur) => (cur === 'format' ? null : 'format'));
                }}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[9px] transition-colors hover:bg-[#F3F3F6]"
              >
                <OutputFormatIcon
                  format={card.output.format}
                  size={18}
                  muted={isCompleted}
                />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="add output"
              data-testid={`card-add-output-${card.id}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(card.id);
                beginEditOutput();
              }}
              className="flex h-7 w-7 -ml-1 cursor-pointer items-center justify-center rounded-[9px] text-[#8E8E96] opacity-0 pointer-events-none transition-opacity duration-150 group-hover/card:opacity-65 group-hover/card:pointer-events-auto hover:bg-[#F3F3F6] hover:text-[#1A1A1C] focus-visible:opacity-100 focus-visible:pointer-events-auto"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M4.2 2.4H9.4L12.6 5.6V12.4C12.6 13.1 12 13.6 11.4 13.6H4.2C3.5 13.6 3 13.1 3 12.4V3.6C3 2.9 3.5 2.4 4.2 2.4Z"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinejoin="round"
                />
                <path d="M8 7.3V10.7M6.3 9H9.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </button>
          )}

          {/* Format picker popover (5 icons, no text labels) */}
          <AnimatePresence>
            {openMenu === 'format' && (
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-9 left-0 z-40 flex items-center gap-1 rounded-[15px] bg-white p-1.5 shadow-[0_14px_34px_-10px_rgba(18,18,24,0.18),0_2px_6px_-2px_rgba(18,18,24,0.06)] ring-1 ring-black/[0.05]"
              >
                {OUTPUT_FORMATS.map((fmt) => {
                  const active = card.output?.format === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      aria-label={fmt}
                      onClick={() => handleSelectFormat(fmt)}
                      className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[10px] transition-colors ${
                        active ? 'bg-[#EFEFF2]' : 'hover:bg-[#F5F5F7]'
                      }`}
                    >
                      <OutputFormatIcon format={fmt} size={18} />
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Task Type Logo(s) at bottom right (double-click to edit) */}
        <div className="relative flex shrink-0 items-center">
          {hasTypes && card.type ? (
            <button
              type="button"
              aria-label={`edit task types (${card.type.join(', ')})`}
              data-testid={`card-types-${card.id}`}
              onPointerDown={(e) => {
                if (e.detail >= 2) e.stopPropagation();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                cancelPendingClickExpand();
                onSelect(card.id);
                setOpenMenu((cur) => (cur === 'types' ? null : 'types'));
              }}
              className="flex cursor-pointer items-center gap-1.5 rounded-[10px] px-1.5 py-1 transition-colors hover:bg-[#F3F3F6]"
            >
              {card.type.map((tId) => (
                <TaskTypeIcon
                  key={tId}
                  type={tId}
                  size={18}
                  muted={isCompleted}
                />
              ))}
            </button>
          ) : (
            <button
              type="button"
              aria-label="add task type"
              data-testid={`card-add-types-${card.id}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                cancelPendingClickExpand();
                onSelect(card.id);
                setOpenMenu((cur) => (cur === 'types' ? null : 'types'));
              }}
              className={`flex h-7 w-7 -mr-1 cursor-pointer items-center justify-center rounded-[9px] text-[#8E8E96] transition-opacity duration-150 hover:bg-[#F3F3F6] hover:text-[#1A1A1C] focus-visible:opacity-100 focus-visible:pointer-events-auto ${
                openMenu === 'types'
                  ? 'opacity-80 pointer-events-auto'
                  : 'opacity-0 pointer-events-none group-hover/card:opacity-65 group-hover/card:pointer-events-auto'
              }`}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M8 3.5V12.5M3.5 8H12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}

          {/* Multi-select Task-Type Icon Popover */}
          <AnimatePresence>
            {openMenu === 'types' && (
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 bottom-9 z-40 flex items-center gap-1 rounded-[15px] bg-white p-1.5 shadow-[0_14px_34px_-10px_rgba(18,18,24,0.18),0_2px_6px_-2px_rgba(18,18,24,0.06)] ring-1 ring-black/[0.05]"
              >
                {TASK_TYPES.map((tId) => {
                  const active = Boolean(card.type?.includes(tId));
                  return (
                    <button
                      key={tId}
                      type="button"
                      aria-label={tId}
                      aria-pressed={active}
                      onClick={() => onToggleType(card.id, tId)}
                      className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[10px] transition-colors ${
                        active
                          ? 'bg-[#E9E9EE] ring-1 ring-black/[0.08]'
                          : 'opacity-60 hover:bg-[#F5F5F7] hover:opacity-100'
                      }`}
                    >
                      <TaskTypeIcon type={tId} size={18} />
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );

  return (
    <motion.div
      ref={cardRootRef}
      data-flow-card={card.id}
      data-flow-status={card.status}
      data-status={card.status}
      data-expanded={expanded ? 'true' : 'false'}
      data-can-expand={needsLongTextExpand || needsBottomExpand ? 'true' : 'false'}
      data-testid={`flow-card-${card.id}`}
      initial={reduced ? false : { opacity: 0, scale: 0.97, width: CARD_WIDTH }}
      animate={{
        opacity: 1,
        scale: expanded && !needsLongTextExpand && !needsBottomExpand ? 1.012 : 1,
        width: targetWidth,
      }}
      transition={reduced ? { duration: 0.1 } : EXPAND_SPRING}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (canReceiveConnection) {
          e.stopPropagation();
          onCompleteConnect(card.id);
          return;
        }
        if (isInteracting) {
          e.stopPropagation();
          return;
        }
        onStartDrag(card.id, e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (canReceiveConnection) {
          onCompleteConnect(card.id);
          return;
        }
        if (isInteracting) return;
        onSelect(card.id);
        scheduleSingleClickExpand();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        cancelPendingClickExpand();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        cancelPendingClickExpand();
        setOpenMenu(null);
        onContextMenuCard(card.id, e);
      }}
      style={{
        left: card.x,
        top: card.y,
      }}
      className={`group/card absolute select-none ${
        canReceiveConnection
          ? 'cursor-crosshair'
          : isInteracting
            ? 'cursor-default'
            : 'cursor-pointer active:cursor-grabbing'
      } ${openMenu || expanded ? 'z-30' : selected ? 'z-20' : 'z-10'}`}
    >
      {/* Left Input Handle (invisible at rest, appears softly on hover or connecting) */}
      <button
        type="button"
        aria-label={`connect into ${card.task || 'card'}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          cancelPendingClickExpand();
          if (canReceiveConnection) {
            onCompleteConnect(card.id);
          }
        }}
        className={`absolute top-[98px] -left-[7px] z-30 h-3.5 w-3.5 -translate-y-1/2 cursor-pointer rounded-full border transition-all duration-150 ${
          canReceiveConnection
            ? 'scale-125 border-[#1A1A1C] bg-white opacity-100 shadow-sm'
            : 'border-[#C5C5CE] bg-white opacity-0 group-hover/card:opacity-85 hover:scale-115 hover:border-[#6B6B72]'
        }`}
      />

      {/* Right Output Handle (drag or click to wire cleanly to another card) */}
      <button
        type="button"
        aria-label={`connect from ${card.task || 'card'}`}
        data-testid={`card-connect-out-${card.id}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          cancelPendingClickExpand();
          onStartConnect(card.id, e);
        }}
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-[98px] -right-[7px] z-30 h-3.5 w-3.5 -translate-y-1/2 cursor-crosshair rounded-full border transition-all duration-150 ${
          isConnectingFrom
            ? 'scale-125 border-[#1A1A1C] bg-[#1A1A1C] opacity-100'
            : 'border-[#C5C5CE] bg-white opacity-0 group-hover/card:opacity-85 hover:scale-120 hover:border-[#1A1A1C]'
        }`}
      />

      {/* TWO-LAYER CONSTRUCTION (Image 1) when actionable_step exists or is being added */}
      {hasActionableStep ? (
        <div
          data-testid={`card-backing-${card.id}`}
          className={`rounded-[22px] p-[4px] transition-[background-color,box-shadow] duration-200 ${
            isCompleted
              ? 'bg-[#E4EFE8] shadow-[0_12px_32px_-16px_rgba(24,78,48,0.12),0_2px_6px_-2px_rgba(24,78,48,0.04)] ring-1 ring-[#2B9A5B]/[0.15]'
              : expanded
                ? 'bg-[#E9E9EC] shadow-[0_24px_56px_-16px_rgba(18,18,24,0.17),0_4px_12px_-3px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.09]'
                : selected
                  ? 'bg-[#E9E9EC] shadow-[0_18px_44px_-14px_rgba(18,18,24,0.14),0_2px_8px_-2px_rgba(18,18,24,0.06)] ring-1 ring-[#1A1A1C]/[0.08]'
                  : 'bg-[#E9E9EC] shadow-[0_14px_36px_-16px_rgba(18,18,24,0.1),0_2px_6px_-2px_rgba(18,18,24,0.04)] ring-1 ring-[#1A1A1C]/[0.045]'
          }`}
        >
          {whiteCardInner}

          {/* Actionable Step Strip peeking cleanly beneath the white card — double-click to edit */}
          <div
            data-testid={`card-step-strip-${card.id}`}
            onPointerDown={(e) => {
              if (editingStep || e.detail >= 2) e.stopPropagation();
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onSelect(card.id);
              if (!editingStep) beginEditStep();
            }}
            className="px-5 pt-3 pb-3.5"
          >
            {editingStep ? (
              <textarea
                ref={stepTextareaRef}
                rows={1}
                aria-label="edit actionable step"
                data-testid={`card-step-input-${card.id}`}
                value={stepDraft}
                onChange={(e) => setStepDraft(e.target.value)}
                onBlur={commitStep}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    commitStep();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setStepDraft(card.actionable_step ?? '');
                    setEditingStep(false);
                  }
                }}
                className="block w-full resize-none overflow-hidden bg-transparent p-0 text-[13.5px] leading-[1.45] font-normal text-[#43434A] focus:outline-none"
              />
            ) : (
              <p
                className={`cursor-text text-[13.5px] leading-[1.45] font-normal ${
                  isCompleted ? 'text-[#7E8C84]' : 'text-[#4E4E56]'
                }`}
              >
                {card.actionable_step}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="relative">
          {whiteCardInner}

          {/* Whisper-subtle bottom tuck affordance on hover to add an actionable step */}
          <button
            type="button"
            aria-label="add actionable step"
            data-testid={`card-add-step-${card.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(card.id);
              beginEditStep();
            }}
            className="mx-auto mt-1 flex h-4 w-16 cursor-pointer items-center justify-center rounded-full opacity-0 transition-opacity duration-150 group-hover/card:opacity-100 hover:bg-[#E5E5EA]"
          >
            <span className="h-[3px] w-7 rounded-full bg-[#C7C7D0]" />
          </button>
        </div>
      )}
    </motion.div>
  );
}
