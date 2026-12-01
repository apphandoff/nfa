'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type PanInfo,
} from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { StatusGlyph } from '@/components/tasks/StatusGlyph';
import { Kbd } from '@/components/ui/Kbd';
import { icons } from '@/lib/icons';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import { TASK_STATUS_ORDER, type TaskStatus } from '@/lib/types';

type ResultItem =
  | { kind: 'add'; id: string; text: string; status: TaskStatus; flatIndex: number }
  | { kind: 'goto-view'; id: string; label: string; view: 'tasks' | 'agenda'; flatIndex: number }
  | { kind: 'goto-canvas'; id: string; label: string; canvasId: string; flatIndex: number }
  | { kind: 'task'; id: string; label: string; taskId: string; status: TaskStatus; flatIndex: number };

function CapturePanelInner({
  isMobile,
  onClose,
}: {
  isMobile: boolean;
  onClose: () => void;
}) {
  const captureStatus = useUiStore((s) => s.captureStatus);
  const setCaptureStatus = useUiStore((s) => s.setCaptureStatus);
  const setView = useUiStore((s) => s.setView);
  const setFocusedTaskId = useUiStore((s) => s.setFocusedTaskId);
  const flashTaskHighlight = useUiStore((s) => s.flashTaskHighlight);

  const tasks = useTasksStore((s) => s.tasks);
  const addTask = useTasksStore((s) => s.addTask);
  const canvases = useCanvasesStore((s) => s.canvases);
  const activeCanvasId = useCanvasesStore((s) => s.activeCanvasId);
  const setActiveCanvas = useCanvasesStore((s) => s.setActiveCanvas);
  const setLastView = useSettingsStore((s) => s.setLastView);
  const reduced = useReducedMotion();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const trimmed = query.trim();

  const { sections, flatItems } = useMemo(() => {
    let idx = 0;

    if (!trimmed) {
      const goToItems: ResultItem[] = [
        { kind: 'goto-view', id: 'goto:tasks', label: 'tasks', view: 'tasks', flatIndex: idx++ },
        { kind: 'goto-view', id: 'goto:agenda', label: 'agenda', view: 'agenda', flatIndex: idx++ },
        ...canvases.map((c) => ({
          kind: 'goto-canvas' as const,
          id: `canvas:${c.id}`,
          label: c.name,
          canvasId: c.id,
          flatIndex: idx++,
        })),
      ];
      return {
        sections: [{ title: 'GO TO', items: goToItems }],
        flatItems: goToItems,
      };
    }

    const q = trimmed.toLowerCase();
    const addItem: ResultItem = {
      kind: 'add',
      id: 'add:primary',
      text: trimmed,
      status: captureStatus,
      flatIndex: idx++,
    };

    const matchingTasks: ResultItem[] = tasks
      .filter((item) => item.completed_at === null && item.title.toLowerCase().includes(q))
      .slice(0, 8)
      .map((item) => ({
        kind: 'task' as const,
        id: `task:${item.id}`,
        label: item.title,
        taskId: item.id,
        status: item.status,
        flatIndex: idx++,
      }));

    const matchingCanvases: ResultItem[] = canvases
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 5)
      .map((c) => ({
        kind: 'goto-canvas' as const,
        id: `canvas:${c.id}`,
        label: c.name,
        canvasId: c.id,
        flatIndex: idx++,
      }));

    const builtSections: Array<{ title: string; items: ResultItem[] }> = [
      { title: 'ADD', items: [addItem] },
    ];
    if (matchingTasks.length > 0) {
      builtSections.push({ title: 'TASKS', items: matchingTasks });
    }
    if (matchingCanvases.length > 0) {
      builtSections.push({ title: 'CANVASES', items: matchingCanvases });
    }

    return {
      sections: builtSections,
      flatItems: [addItem, ...matchingTasks, ...matchingCanvases],
    };
  }, [trimmed, captureStatus, tasks, canvases]);

  const clampedSelectedIndex =
    selectedIndex >= flatItems.length ? 0 : selectedIndex;

  function showAddConfirmation(status: TaskStatus) {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    setConfirmation(`+1 ${status}`);
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmation(null);
      confirmTimerRef.current = null;
    }, 1200);
  }

  function executeItem(item: ResultItem, atTop = false) {
    if (item.kind === 'add') {
      const created = addTask(item.text, item.status, atTop);
      if (created) {
        setQuery('');
        setSelectedIndex(0);
        showAddConfirmation(item.status);
        requestAnimationFrame(() => inputRef.current?.focus());
      }
      return;
    }

    if (item.kind === 'goto-view') {
      setView(item.view, activeCanvasId);
      setLastView(item.view);
      onClose();
      return;
    }

    if (item.kind === 'goto-canvas') {
      setActiveCanvas(item.canvasId);
      setView('agenda', item.canvasId);
      setLastView('agenda');
      onClose();
      return;
    }

    if (item.kind === 'task') {
      setView('tasks', activeCanvasId);
      setLastView('tasks');
      setFocusedTaskId(item.taskId);
      onClose();
      window.setTimeout(() => {
        flashTaskHighlight(item.taskId);
        const el = document.querySelector(`[data-task-id="${item.taskId}"]`);
        el?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      }, 120);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const idx = TASK_STATUS_ORDER.indexOf(captureStatus);
      const nextIdx = e.shiftKey
        ? (idx - 1 + TASK_STATUS_ORDER.length) % TASK_STATUS_ORDER.length
        : (idx + 1) % TASK_STATUS_ORDER.length;
      setCaptureStatus(TASK_STATUS_ORDER[nextIdx]);
      setSelectedIndex(0);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatItems.length === 0) return;
      setSelectedIndex((i) => (i + 1) % flatItems.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatItems.length === 0) return;
      setSelectedIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = flatItems[clampedSelectedIndex] ?? flatItems[0];
      if (chosen) {
        executeItem(chosen, e.shiftKey);
      }
    }
  }

  function handleDragEnd(_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
    if (info.offset.y > 72 || info.velocity.y > 380) {
      onClose();
    }
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-2 sm:px-4"
      style={{
        bottom: isMobile
          ? 'calc(8px + env(safe-area-inset-bottom))'
          : '28px',
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="capture"
        data-testid="capture-panel"
        layoutId={reduced || isMobile ? undefined : 'capture'}
        drag={isMobile && !reduced ? 'y' : false}
        dragConstraints={{ top: 0, bottom: 260 }}
        dragElastic={{ top: 0.05, bottom: 0.4 }}
        onDragEnd={isMobile ? handleDragEnd : undefined}
        initial={
          reduced
            ? { opacity: 0 }
            : isMobile
              ? { opacity: 0, y: 40 }
              : { opacity: 0.96 }
        }
        animate={{ opacity: 1, y: 0 }}
        exit={
          reduced
            ? { opacity: 0 }
            : isMobile
              ? { opacity: 0, y: 40, transition: { duration: 0.14 } }
              : { opacity: 0, transition: { duration: 0.12 } }
        }
        transition={pickTransition(spring.morph, reduced)}
        style={{ borderRadius: isMobile ? 32 : 36 }}
        className="glass-strong glass-refract pointer-events-auto flex w-full max-w-[480px] max-h-[min(560px,calc(100dvh-140px))] flex-col overflow-hidden p-4 max-sm:max-h-[88dvh]"
      >
        {/* Mobile drag handle (B8: 36x4 --text-3) */}
        {isMobile && (
          <div className="mb-3 flex justify-center" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-[var(--text-3)]" />
          </div>
        )}

        {/* 1. Input row */}
        <div className="flex items-center gap-3">
          <span className="ml-1 shrink-0 text-[var(--text-2)]" aria-hidden="true">
            <HugeiconsIcon
              icon={icons.search}
              size={18}
              strokeWidth={1.5}
              color="currentColor"
            />
          </span>
          <input
            ref={inputRef}
            type="text"
            aria-label="next first action"
            placeholder="next first action…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="h-10 min-w-0 flex-1 bg-transparent text-[16px] leading-6 font-[450] tracking-[-0.01em] text-[var(--text-1)] placeholder:text-[var(--text-3)] focus:outline-none focus-visible:outline-none"
          />
          <motion.button
            type="button"
            aria-label="close capture"
            onClick={onClose}
            initial={reduced ? false : { scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileTap={reduced ? undefined : { scale: 0.94 }}
            transition={pickTransition(spring.snap, reduced)}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--island)] text-[var(--on-island)]"
          >
            <HugeiconsIcon
              icon={icons.close}
              size={16}
              strokeWidth={1.75}
              color="currentColor"
            />
          </motion.button>
        </div>

        {/* 2. Status chips row */}
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: reduced ? 0 : 0.05, ease: ease.out }}
          role="radiogroup"
          aria-label="task status"
          className="mt-3 flex items-center gap-1.5"
        >
          {TASK_STATUS_ORDER.map((status) => {
            const selected = captureStatus === status;
            return (
              <button
                key={status}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setCaptureStatus(status);
                  setSelectedIndex(0);
                  inputRef.current?.focus();
                }}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[14px] leading-5 font-medium transition-colors duration-140 ${
                  selected
                    ? 'bg-[var(--island)] text-[var(--on-island)]'
                    : 'bg-[var(--row)] text-[var(--text-2)] hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]'
                }`}
              >
                <StatusGlyph
                  status={status}
                  onIsland={selected}
                  animateChange={false}
                />
                <span>{status}</span>
              </button>
            );
          })}
        </motion.div>

        {/* Hairline divider */}
        <div className="my-3 h-px shrink-0 bg-[var(--hairline)]" />

        {/* 3. Body */}
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, delay: reduced ? 0 : 0.06, ease: ease.out }}
          className="nfa-scroll flex-1 overflow-y-auto pr-0.5"
        >
          {sections.map((section, sectionIdx) => (
            <div key={section.title} className={sectionIdx > 0 ? 'mt-3' : ''}>
              <div className="mb-1 px-2">
                <span className="mono-label text-[var(--text-3)]">
                  {section.title}
                </span>
              </div>

              <div className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const isSelected = item.flatIndex === clampedSelectedIndex;

                  const tileIcon =
                    item.kind === 'add' ? (
                      <HugeiconsIcon
                        icon={icons.add}
                        size={18}
                        strokeWidth={1.5}
                        color="currentColor"
                      />
                    ) : item.kind === 'goto-view' ? (
                      <HugeiconsIcon
                        icon={item.view === 'tasks' ? icons.tasks : icons.agenda}
                        size={18}
                        strokeWidth={1.5}
                        color="currentColor"
                      />
                    ) : item.kind === 'goto-canvas' ? (
                      <HugeiconsIcon
                        icon={icons.agenda}
                        size={18}
                        strokeWidth={1.5}
                        color="currentColor"
                      />
                    ) : (
                      <StatusGlyph status={item.status} animateChange={false} />
                    );

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(item.flatIndex)}
                      onClick={() => executeItem(item)}
                      className={`group flex h-[52px] w-full cursor-pointer items-center gap-3 rounded-[16px] px-2 text-left transition-colors duration-140 ${
                        isSelected
                          ? 'bg-[var(--glass-strong)] text-[var(--text-1)]'
                          : 'text-[var(--text-2)] hover:bg-[var(--glass-strong)] hover:text-[var(--text-1)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--row)] text-[var(--text-1)]"
                      >
                        {tileIcon}
                      </span>

                      <span className="min-w-0 flex-1 truncate text-[15px] leading-[22px] font-[450] text-[var(--text-1)]">
                        {item.kind === 'add' ? (
                          <>
                            add &ldquo;{item.text}&rdquo; to{' '}
                            <span className="text-[var(--text-2)]">
                              {item.status}
                            </span>
                          </>
                        ) : (
                          item.label
                        )}
                      </span>

                      {item.kind === 'add' ? (
                        <Kbd>↵</Kbd>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--text-3)] text-[var(--text-2)] transition-transform duration-140 group-hover:translate-x-[3px] group-hover:text-[var(--text-1)]"
                        >
                          <HugeiconsIcon
                            icon={icons.arrowRight}
                            size={13}
                            strokeWidth={1.5}
                            color="currentColor"
                          />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </motion.div>

        {/* 4. Footer */}
        <div className="mt-3 flex h-5 shrink-0 items-center justify-between border-t border-[var(--hairline)] pt-2.5">
          <AnimatePresence mode="wait">
            {confirmation ? (
              <motion.span
                key={confirmation}
                initial={{ opacity: 0, y: reduced ? 0 : 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: t.fade, ease: ease.out }}
                className="mono-hint text-[var(--text-1)]"
              >
                {confirmation}
              </motion.span>
            ) : (
              <motion.span
                key="hints"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: t.fade }}
                className="mono-hint text-[var(--text-3)]"
              >
                ↵ add · tab status · esc close
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}

export function CapturePanel() {
  const open = useUiStore((s) => s.captureOpen);
  const closeCapture = useUiStore((s) => s.closeCapture);
  const reduced = useReducedMotion();
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 640);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="capture-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? t.reduced : 0.18, ease: ease.out }}
            onClick={closeCapture}
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-black/35"
          />
          <CapturePanelInner
            key="capture-panel-inner"
            isMobile={isMobile}
            onClose={closeCapture}
          />
        </>
      )}
    </AnimatePresence>
  );
}
