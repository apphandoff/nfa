'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { HeroLockOn } from '@/components/tasks/HeroLockOn';
import { StatusGlyph } from '@/components/tasks/StatusGlyph';
import { StatusMenu } from '@/components/tasks/StatusMenu';
import { TaskModeLoader } from '@/components/tasks/TaskModeLoader';
import { icons } from '@/lib/icons';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import type { Task, TaskMode } from '@/lib/types';

function HeroTitleEditor({
  initialTitle,
  onCommit,
  onCancel,
}: {
  initialTitle: string;
  onCommit: (title: string) => void;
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
        aria-label="edit next first action title"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onCommit(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        className="font-display w-full bg-transparent text-[32px] leading-[36px] font-semibold tracking-[-0.015em] text-[var(--on-island)] focus:outline-none focus-visible:outline-none sm:text-[42px] sm:leading-[44px]"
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

function HeroCard({ task }: { task: Task }) {
  const completeTask = useTasksStore((s) => s.completeTask);
  const updateTitle = useTasksStore((s) => s.updateTitle);
  const changeStatus = useTasksStore((s) => s.changeStatus);
  const setTaskMode = useTasksStore((s) => s.setTaskMode);
  const focusedTaskId = useUiStore((s) => s.focusedTaskId);
  const setFocusedTaskId = useUiStore((s) => s.setFocusedTaskId);
  const editingTaskId = useUiStore((s) => s.editingTaskId);
  const setEditingTaskId = useUiStore((s) => s.setEditingTaskId);
  const reduced = useReducedMotion();

  const [statusOpen, setStatusOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  const statusTriggerRef = useRef<HTMLButtonElement>(null);

  const isEditing = editingTaskId === task.id;
  const isFocused = focusedTaskId === task.id;

  function handleComplete() {
    if (completing) return;
    setCompleting(true);
    window.setTimeout(() => {
      completeTask(task.id);
    }, reduced ? 40 : 180);
  }

  function commitEdit(nextTitle: string) {
    const trimmed = nextTitle.trim();
    if (trimmed && trimmed !== task.title) {
      updateTitle(task.id, trimmed);
    }
    setEditingTaskId(null);
  }

  const words = task.title.split(' ');
  const animatedWords = words.slice(0, 12);
  const restText = words.slice(12).join(' ');

  return (
    <motion.article
      layoutId={reduced ? undefined : `task-card-${task.id}`}
      data-testid="hero-card"
      data-task-id={task.id}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={
        reduced
          ? { opacity: 0 }
          : {
              opacity: 0,
              y: -12,
              scale: 0.97,
              filter: 'blur(8px)',
              transition: { duration: 0.18, ease: ease.out },
            }
      }
      transition={pickTransition(spring.morph, reduced)}
      onClick={() => setFocusedTaskId(task.id)}
      className="relative z-10 flex min-h-[176px] flex-col justify-between rounded-[28px] bg-[var(--island)] p-[22px] text-[var(--on-island)] sm:p-7"
    >
      {isFocused && (
        <motion.span
          layoutId="task-focus-ring"
          transition={pickTransition(spring.snap, reduced)}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[3px] rounded-[31px] border-2 border-[var(--accent)]"
        />
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="hero-dot-pulse inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
            />
            <span className="mono-label opacity-60">NEXT FIRST ACTION</span>
          </div>
          {task.mode && (
            <span className="mono-hint text-[var(--accent)]">
              {task.mode}
            </span>
          )}
        </div>

        <div className="mt-3">
          {isEditing ? (
            <HeroTitleEditor
              key={`hero-edit-${task.id}`}
              initialTitle={task.title}
              onCommit={commitEdit}
              onCancel={() => setEditingTaskId(null)}
            />
          ) : (
            <div className="flex items-start gap-3">
              {task.mode && (
                <span className="mt-1.5 shrink-0">
                  <TaskModeLoader mode={task.mode} variant="hero" />
                </span>
              )}
              <h1
                onDoubleClick={() => setEditingTaskId(task.id)}
                className="font-display line-clamp-3 cursor-text text-[32px] leading-[36px] font-semibold tracking-[-0.015em] text-[var(--on-island)] sm:text-[42px] sm:leading-[44px]"
                style={{ textWrap: 'balance' }}
              >
                {reduced
                  ? task.title
                  : animatedWords.map((word, idx) => (
                      <motion.span
                        key={`${task.id}-w-${idx}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{
                          duration: 0.16,
                          delay: idx * 0.014,
                          ease: ease.out,
                        }}
                        className="inline"
                      >
                        {word}
                        {idx < animatedWords.length - 1 || restText ? ' ' : ''}
                      </motion.span>
                    ))}
                {!reduced && restText}
              </h1>
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              ref={statusTriggerRef}
              type="button"
              aria-label={`status: ${task.status}. change status`}
              aria-haspopup="menu"
              aria-expanded={statusOpen}
              onClick={(e) => {
                e.stopPropagation();
                setStatusOpen((v) => !v);
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-full bg-[var(--on-island-chip)] px-3 text-[13px] leading-4 font-medium text-[var(--on-island)] transition-colors duration-140 hover:bg-[var(--on-island-chip-hover)]"
            >
              <StatusGlyph status={task.status} onIsland />
              <span>{task.status}</span>
            </button>

            <StatusMenu
              open={statusOpen}
              currentStatus={task.status}
              onSelect={(nextStatus) => changeStatus(task.id, nextStatus)}
              onClose={() => setStatusOpen(false)}
              anchorRef={statusTriggerRef}
              align="left"
            />
          </div>

          <div
            role="group"
            aria-label="task focus mode"
            className="inline-flex items-center gap-1 rounded-full bg-[var(--on-island-chip)] p-0.5"
          >
            {(['working', 'thinking'] as const).map((m: TaskMode) => {
              const active = task.mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  aria-label={`set hero mode to ${m}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setTaskMode(task.id, active ? null : m);
                  }}
                  className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors duration-140 ${
                    active
                      ? 'bg-[var(--on-island)] text-[var(--island)]'
                      : 'text-[var(--on-island)] opacity-60 hover:opacity-100'
                  }`}
                >
                  <span>{m}</span>
                </button>
              );
            })}
          </div>
        </div>

        <motion.button
          type="button"
          role="checkbox"
          aria-checked={completing}
          aria-label={`complete "${task.title}"`}
          onClick={(e) => {
            e.stopPropagation();
            handleComplete();
          }}
          whileHover={reduced ? undefined : { scale: 1.04 }}
          whileTap={reduced ? undefined : { scale: 0.94 }}
          transition={{ duration: t.press }}
          className="group flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--on-island)] text-[var(--island)]"
        >
          <motion.span
            animate={completing ? { scale: [0.8, 1.05, 1] } : { scale: 1 }}
            transition={pickTransition(spring.snap, reduced)}
            className="inline-flex items-center justify-center transition-transform duration-120 group-hover:scale-105"
          >
            <HugeiconsIcon
              icon={icons.tick}
              size={24}
              strokeWidth={completing ? 2.2 : 1.75}
              color="currentColor"
            />
          </motion.span>
        </motion.button>
      </div>
    </motion.article>
  );
}

interface HeroProps {
  task: Task | null;
}

export function Hero({ task }: HeroProps) {
  const openCapture = useUiStore((s) => s.openCapture);

  if (!task) {
    return (
      <div className="relative mx-2.5 mb-5 mt-2.5">
        <div
          data-testid="empty-hero"
          className="flex min-h-[176px] flex-col items-center justify-center rounded-[28px] border-[1.5px] border-dashed border-[var(--text-3)] px-6 py-8 text-center"
        >
          <span className="mono-label text-[var(--text-3)]">
            NEXT FIRST ACTION
          </span>
          <p className="font-display mt-3 max-w-[360px] text-[28px] leading-[34px] font-semibold tracking-[-0.015em] text-[var(--text-3)] sm:text-[34px] sm:leading-[38px]">
            what&apos;s the next first action?
          </p>
          <button
            type="button"
            onClick={() => openCapture('next')}
            aria-label="add your next first action"
            className="mt-4 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-[var(--text-3)] transition-colors duration-140 hover:text-[var(--text-2)]"
          >
            <HugeiconsIcon
              icon={icons.arrowDown}
              size={24}
              strokeWidth={1.5}
              color="currentColor"
            />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative mx-2.5 mb-5 mt-2.5">
      <HeroLockOn heroKey={task.id} />
      <AnimatePresence mode="popLayout" initial={false}>
        <HeroCard key={task.id} task={task} />
      </AnimatePresence>
    </div>
  );
}
