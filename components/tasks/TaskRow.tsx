'use client';

import { useEffect, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { StatusGlyph } from '@/components/tasks/StatusGlyph';
import { StatusMenu } from '@/components/tasks/StatusMenu';
import { TaskModeLoader } from '@/components/tasks/TaskModeLoader';
import { icons } from '@/lib/icons';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import type { Task } from '@/lib/types';

interface TaskRowProps {
  task: Task;
  isDone?: boolean;
  index?: number;
  isOverlay?: boolean;
}

function TaskInlineEditor({
  initialTitle,
  onCommit,
  onCancel,
}: {
  initialTitle: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initialTitle);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        aria-label="edit task title"
        value={draft}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onCommit(draft)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        className="w-full bg-transparent text-[16px] leading-6 font-[450] tracking-[-0.01em] text-[var(--text-1)] focus:outline-none focus-visible:outline-none"
      />
      <motion.span
        aria-hidden="true"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.16, ease: ease.out }}
        className="absolute bottom-0 left-0 right-0 h-px origin-left bg-[var(--accent)]"
      />
    </div>
  );
}

export function TaskRow({
  task,
  isDone = false,
  index = 0,
  isOverlay = false,
}: TaskRowProps) {
  const completeTask = useTasksStore((s) => s.completeTask);
  const uncompleteTask = useTasksStore((s) => s.uncompleteTask);
  const updateTitle = useTasksStore((s) => s.updateTitle);
  const setTaskMode = useTasksStore((s) => s.setTaskMode);
  const cycleTaskMode = useTasksStore((s) => s.cycleTaskMode);
  const changeStatus = useTasksStore((s) => s.changeStatus);
  const deleteTask = useTasksStore((s) => s.deleteTask);

  const focusedTaskId = useUiStore((s) => s.focusedTaskId);
  const setFocusedTaskId = useUiStore((s) => s.setFocusedTaskId);
  const editingTaskId = useUiStore((s) => s.editingTaskId);
  const setEditingTaskId = useUiStore((s) => s.setEditingTaskId);
  const highlightedTaskId = useUiStore((s) => s.highlightedTaskId);
  const reduced = useReducedMotion();

  const [statusOpen, setStatusOpen] = useState(false);
  const [completing, setCompleting] = useState(false);

  const statusTriggerRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  const isEditing = !isDone && !isOverlay && editingTaskId === task.id;
  const isFocused = !isDone && !isOverlay && focusedTaskId === task.id;
  const isHighlighted = !isOverlay && highlightedTaskId === task.id;

  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    disabled: isDone || isOverlay || isEditing,
    data: { status: task.status, task },
  });

  const dragStyle =
    !isDone && !isOverlay
      ? {
          transform: CSS.Transform.toString(transform),
          transition,
        }
      : undefined;

  useEffect(() => {
    if (isHighlighted && rowRef.current) {
      rowRef.current.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }
  }, [isHighlighted, reduced]);

  function handleCheck() {
    if (isDone) {
      uncompleteTask(task.id);
      return;
    }
    if (completing) return;
    setCompleting(true);
    window.setTimeout(() => {
      completeTask(task.id);
    }, reduced ? 40 : 200);
  }

  function commitEdit(nextTitle: string) {
    const trimmed = nextTitle.trim();
    if (trimmed && trimmed !== task.title) {
      updateTitle(task.id, trimmed);
    }
    setEditingTaskId(null);
  }

  const staggerDelay = Math.min(index, 10) * 0.028;
  const dragProps =
    !isDone && !isOverlay && !isEditing ? { ...attributes, ...listeners } : {};

  return (
    <div
      ref={(node) => {
        rowRef.current = node;
        if (!isDone && !isOverlay) {
          setNodeRef(node);
        }
      }}
      style={dragStyle}
      role="listitem"
      data-task-id={task.id}
      className={`relative mb-2 ${isDragging ? 'z-20 opacity-0' : 'z-0'}`}
    >
      <motion.div
        layout={!isOverlay && !reduced ? 'position' : false}
        layoutId={!isOverlay && !isDone && !reduced ? `task-card-${task.id}` : undefined}
        initial={
          isOverlay || reduced
            ? { opacity: 1 }
            : { opacity: 0, y: 8 }
        }
        animate={{
          opacity: 1,
          y: 0,
          scale: isOverlay ? 1.02 : 1,
        }}
        exit={
          reduced
            ? { opacity: 0 }
            : {
                opacity: 0,
                x: 12,
                height: 0,
                marginBottom: 0,
                transition: spring.soft,
              }
        }
        transition={
          isOverlay
            ? spring.snap
            : reduced
              ? { duration: t.reduced }
              : { ...spring.soft, delay: staggerDelay }
        }
        onClick={() => {
          if (!isDone && !isOverlay) setFocusedTaskId(task.id);
        }}
        {...dragProps}
        className={`group relative flex h-14 items-center rounded-full border border-[var(--row-border)] px-2 transition-colors duration-140 ${
          isOverlay
            ? 'bg-[var(--row-active)] shadow-[var(--shadow-float)]'
            : 'bg-[var(--row)] hover:bg-[var(--row-hover)]'
        } ${isHighlighted ? 'row-accent-flash' : ''} ${
          !isDone && !isEditing ? 'touch-none select-none' : ''
        }`}
      >
        {/* Shared keyboard focus ring (B10-19) */}
        {isFocused && (
          <motion.span
            layoutId="task-focus-ring"
            transition={pickTransition(spring.snap, reduced)}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] rounded-full border-2 border-[var(--accent)]"
          />
        )}

        {/* Drag handle (6 dots, desktop hover reveal) */}
        {!isDone && (
          <span
            aria-hidden="true"
            className="hidden w-5 shrink-0 cursor-grab items-center justify-center text-[var(--text-3)] opacity-0 transition-opacity duration-140 group-hover:opacity-100 active:cursor-grabbing sm:inline-flex"
          >
            <HugeiconsIcon
              icon={icons.drag}
              size={16}
              strokeWidth={1.5}
              color="currentColor"
            />
          </span>
        )}

        {/* Check circle button (40px hit target, 22px visual circle) */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone || completing}
          aria-label={
            isDone
              ? `restore "${task.title}"`
              : `complete "${task.title}"`
          }
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handleCheck();
          }}
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full"
        >
          {isDone || completing ? (
            <motion.span
              initial={reduced ? false : { scale: 0.6 }}
              animate={{ scale: 1 }}
              transition={pickTransition(spring.snap, reduced)}
              className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--text-1)] text-[var(--window)]"
            >
              <HugeiconsIcon
                icon={icons.tick}
                size={14}
                strokeWidth={2}
                color="currentColor"
              />
            </motion.span>
          ) : (
            <span className="block h-[22px] w-[22px] rounded-full border-[1.5px] border-[var(--text-3)] transition-colors duration-140 group-hover:border-[var(--text-2)]" />
          )}
        </button>

        {/* Active dotmatrix loader in front of open task title */}
        {!isDone && task.mode && (
          <button
            type="button"
            aria-label={`mode ${task.mode} for "${task.title}". click to switch mode`}
            title={`${task.mode} — click to switch`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              cycleTaskMode(task.id);
            }}
            className="mr-2 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-140 hover:bg-[var(--row-active)]"
          >
            <TaskModeLoader mode={task.mode} variant="row" />
          </button>
        )}

        {/* Title or inline edit input */}
        <div className="relative min-w-0 flex-1 pr-2">
          {isEditing ? (
            <TaskInlineEditor
              key={`edit-${task.id}`}
              initialTitle={task.title}
              onCommit={commitEdit}
              onCancel={() => setEditingTaskId(null)}
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                if (isDone) return;
                e.stopPropagation();
                setEditingTaskId(task.id);
              }}
              className={`relative block truncate text-[16px] leading-6 font-[450] tracking-[-0.01em] ${
                isDone
                  ? 'text-[var(--text-1)] opacity-40 line-through'
                  : 'text-[var(--text-1)]'
              }`}
            >
              {task.title}
              {completing && !isDone && (
                <motion.span
                  aria-hidden="true"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.18, ease: ease.out }}
                  className="pointer-events-none absolute left-0 right-0 top-1/2 h-[1.5px] origin-left bg-[var(--text-2)]"
                />
              )}
            </span>
          )}
        </div>

        {/* Desktop hover actions: mode toggles (working/thinking) + edit + delete (floated on hover so title gets full width) */}
        {!isDone && !isEditing && (
          <div className="pointer-events-none absolute right-12 top-1/2 hidden -translate-y-1/2 translate-x-1 items-center gap-0.5 rounded-full bg-[var(--row-hover)] pl-3 pr-1 py-0.5 opacity-0 transition-all duration-140 group-hover:pointer-events-auto group-hover:translate-x-0 group-hover:opacity-100 focus-within:pointer-events-auto focus-within:translate-x-0 focus-within:opacity-100 sm:flex">
            <button
              type="button"
              aria-pressed={task.mode === 'working'}
              aria-label={`set "${task.title}" to working mode`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setTaskMode(task.id, task.mode === 'working' ? null : 'working');
              }}
              className={`h-7 cursor-pointer rounded-full px-2 text-[11px] font-medium transition-colors duration-140 ${
                task.mode === 'working'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-3)] hover:bg-[var(--row-active)] hover:text-[var(--text-1)]'
              }`}
            >
              working
            </button>
            <button
              type="button"
              aria-pressed={task.mode === 'thinking'}
              aria-label={`set "${task.title}" to thinking mode`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setTaskMode(task.id, task.mode === 'thinking' ? null : 'thinking');
              }}
              className={`h-7 cursor-pointer rounded-full px-2 text-[11px] font-medium transition-colors duration-140 ${
                task.mode === 'thinking'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-3)] hover:bg-[var(--row-active)] hover:text-[var(--text-1)]'
              }`}
            >
              thinking
            </button>
            <button
              type="button"
              aria-label={`edit "${task.title}"`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setEditingTaskId(task.id);
              }}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-active)] hover:text-[var(--text-1)]"
            >
              <HugeiconsIcon
                icon={icons.edit}
                size={16}
                strokeWidth={1.5}
                color="currentColor"
              />
            </button>
            <button
              type="button"
              aria-label={`delete "${task.title}"`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                deleteTask(task.id);
              }}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-active)] hover:text-[var(--text-1)]"
            >
              <HugeiconsIcon
                icon={icons.delete}
                size={16}
                strokeWidth={1.5}
                color="currentColor"
              />
            </button>
          </div>
        )}

        {/* Status glyph button (40px hit target, opens StatusMenu) */}
        {!isDone && (
          <div className="relative">
            <button
              ref={statusTriggerRef}
              type="button"
              aria-label={`status ${task.status} for "${task.title}". change status`}
              aria-haspopup="menu"
              aria-expanded={statusOpen}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setStatusOpen((v) => !v);
              }}
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-140 hover:bg-[var(--row-active)]"
            >
              <StatusGlyph status={task.status} />
            </button>

            <StatusMenu
              open={statusOpen}
              currentStatus={task.status}
              onSelect={(nextStatus) => changeStatus(task.id, nextStatus)}
              currentMode={task.mode ?? null}
              onSelectMode={(nextMode) => setTaskMode(task.id, nextMode)}
              onClose={() => setStatusOpen(false)}
              anchorRef={statusTriggerRef}
              align="right"
            />
          </div>
        )}
      </motion.div>
    </div>
  );
}
