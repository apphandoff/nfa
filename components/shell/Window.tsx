'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';
import {
  clampTasksWidth,
  DEFAULT_TASKS_WIDTH,
  MIN_TASKS_WIDTH,
} from '@/lib/types';

interface WindowProps {
  tasksContent: React.ReactNode;
  flowContent: React.ReactNode;
  agendaContent: React.ReactNode;
}

interface ViewportMetrics {
  width: number;
  isMobile: boolean;
  isDesktopRail: boolean;
}

const DEFAULT_VIEWPORT: ViewportMetrics = {
  width: 1440,
  isMobile: false,
  isDesktopRail: true,
};

function readViewportMetrics(): ViewportMetrics {
  const width = window.innerWidth;
  return {
    width,
    isMobile: width < 640,
    isDesktopRail: width >= 1024,
  };
}

/**
 * Single continuous window that morphs via `clip-path: inset(...) round R` across:
 * - `todo` (/todo): centered resizable card (default 640px, draggable edges)
 * - `flow` (/flow): wide agent-orchestration studio leaving breathing room for left ArcPicker
 * - `agenda` (/agenda/[slug]): full-bleed whiteboard canvas
 */
export function Window({
  tasksContent,
  flowContent,
  agendaContent,
}: WindowProps) {
  const view = useUiStore((s) => s.view);
  const tasksTab = useUiStore((s) => s.tasksTab);
  const savedTasksWidth = useSettingsStore((s) => s.settings.tasksWidth);
  const setTasksWidth = useSettingsStore((s) => s.setTasksWidth);
  const reduced = useReducedMotion();

  const [vp, setVp] = useState<ViewportMetrics>(DEFAULT_VIEWPORT);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragSessionRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    startWidth: number;
    latestWidth: number;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setVp(readViewportMetrics());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const radius = vp.isMobile ? 28 : 36;
  const outerHorizontalMargin = vp.isMobile ? 8 : 16;
  const fullWindowWidth = Math.max(320, vp.width - outerHorizontalMargin * 2);

  const isTasksView = view === 'tasks';
  const isTodo = isTasksView && tasksTab === 'todo';
  const isFlow = isTasksView && tasksTab === 'flow';
  const isAgenda = view === 'agenda';

  const desiredWidth = dragWidth ?? savedTasksWidth ?? DEFAULT_TASKS_WIDTH;
  const desktopMaxTodoWidth = vp.isDesktopRail
    ? Math.max(MIN_TASKS_WIDTH, fullWindowWidth - 260)
    : fullWindowWidth;
  const targetTasksWidth = vp.isMobile
    ? fullWindowWidth
    : Math.min(Math.max(MIN_TASKS_WIDTH, desiredWidth), desktopMaxTodoWidth);

  const todoSideInset = Math.max(
    0,
    Math.round((fullWindowWidth - targetTasksWidth) / 2)
  );
  const todoBottomInset = vp.isMobile ? 88 : 96;

  // In flow mode, reserve 126px on the left on desktop so the curved ArcPicker sits clean & unobstructed
  const flowLeftInset = vp.isDesktopRail ? 126 : 0;
  const flowTopOffset = !vp.isDesktopRail ? 52 : 0;

  // On mobile/tablet (< 1024px) inside tasks/todo, reserve subtle top room for the compact picker bar
  const todoTopOffset = !vp.isDesktopRail ? 52 : 0;

  const isResizing = dragWidth !== null;

  const targetClipPath = isTodo
    ? `inset(${todoTopOffset}px ${todoSideInset}px ${todoBottomInset}px ${todoSideInset}px round ${radius}px)`
    : isFlow
      ? `inset(${flowTopOffset}px 0px 0px ${flowLeftInset}px round ${radius}px)`
      : `inset(0px 0px 0px 0px round ${radius}px)`;

  const startEdgeResize = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
      if (vp.isMobile || !isTodo) return;
      e.preventDefault();
      e.stopPropagation();

      const startWidth = targetTasksWidth;
      dragSessionRef.current = {
        side,
        startX: e.clientX,
        startWidth,
        latestWidth: startWidth,
      };
      setDragWidth(startWidth);

      const onMove = (ev: PointerEvent) => {
        const session = dragSessionRef.current;
        if (!session) return;
        const dx = ev.clientX - session.startX;
        const delta = session.side === 'right' ? dx * 2 : -dx * 2;
        const clamped = Math.min(
          desktopMaxTodoWidth,
          clampTasksWidth(session.startWidth + delta)
        );
        session.latestWidth = clamped;
        setDragWidth(clamped);
        setTasksWidth(clamped, false);
      };

      const onUp = () => {
        const session = dragSessionRef.current;
        dragSessionRef.current = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setDragWidth(null);
        if (session) {
          setTasksWidth(session.latestWidth, true);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [desktopMaxTodoWidth, isTodo, setTasksWidth, targetTasksWidth, vp.isMobile]
  );

  const resetWidth = useCallback(() => {
    setTasksWidth(DEFAULT_TASKS_WIDTH, true);
  }, [setTasksWidth]);

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? t.reduced : 0.36, delay: 0.08, ease: ease.out }}
      className="fixed z-10"
      style={{
        top: vp.isMobile
          ? 'calc(72px + env(safe-area-inset-top))'
          : '88px',
        left: `${outerHorizontalMargin}px`,
        right: `${outerHorizontalMargin}px`,
        bottom: vp.isMobile
          ? 'calc(8px + env(safe-area-inset-bottom))'
          : '16px',
      }}
    >
      <motion.div
        data-window-surface
        initial={false}
        animate={{ clipPath: targetClipPath }}
        transition={
          isResizing
            ? { duration: 0 }
            : pickTransition(spring.morph, reduced)
        }
        className="relative h-full w-full overflow-clip bg-[var(--window)]"
        style={{ borderRadius: radius }}
      >
        {/* Agenda layer — always laid out at full size underneath so canvas never re-measures */}
        <motion.section
          id="panel-agenda"
          role="tabpanel"
          aria-labelledby="tab-agenda"
          aria-hidden={!isAgenda}
          inert={!isAgenda || undefined}
          initial={false}
          animate={{ opacity: isAgenda ? 1 : 0 }}
          transition={{ duration: reduced ? t.reduced : 0.24, ease: ease.out }}
          className="absolute inset-0 overflow-hidden border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            borderRadius: radius,
            visibility: isAgenda ? 'visible' : 'hidden',
            pointerEvents: isAgenda ? 'auto' : 'none',
            isolation: 'isolate',
            contain: 'layout paint',
          }}
        >
          {agendaContent}
        </motion.section>

        {/* Flow layer — wide agent-orchestration studio */}
        <motion.section
          id="panel-flow"
          role="tabpanel"
          aria-label="flow studio"
          aria-hidden={!isFlow}
          inert={!isFlow || undefined}
          initial={false}
          animate={
            reduced
              ? { opacity: isFlow ? 1 : 0 }
              : {
                  opacity: isFlow ? 1 : 0,
                  scale: isFlow ? 1 : 0.985,
                }
          }
          transition={{ duration: reduced ? t.reduced : 0.24, ease: ease.out }}
          className="absolute right-0 bottom-0 overflow-clip border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            top: `${flowTopOffset}px`,
            left: `${flowLeftInset}px`,
            borderRadius: radius,
            visibility: isFlow ? 'visible' : 'hidden',
            pointerEvents: isFlow ? 'auto' : 'none',
            isolation: 'isolate',
          }}
        >
          {flowContent}
        </motion.section>

        {/* Todo layer — centered resizable card */}
        <motion.section
          id="panel-tasks"
          role="tabpanel"
          aria-labelledby="tab-tasks"
          aria-hidden={!isTodo}
          inert={!isTodo || undefined}
          initial={false}
          animate={
            reduced
              ? { opacity: isTodo ? 1 : 0 }
              : {
                  opacity: isTodo ? 1 : 0,
                  scale: isTodo ? 1 : 0.98,
                  filter: isTodo ? 'blur(0px)' : 'blur(4px)',
                }
          }
          transition={{ duration: reduced ? t.reduced : 0.22, ease: ease.out }}
          className="absolute overflow-hidden border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            top: `${todoTopOffset}px`,
            left: `${todoSideInset}px`,
            right: `${todoSideInset}px`,
            bottom: `${todoBottomInset}px`,
            borderRadius: radius,
            visibility: isTodo ? 'visible' : 'hidden',
            pointerEvents: isTodo ? 'auto' : 'none',
          }}
        >
          {tasksContent}
        </motion.section>
      </motion.div>

      {/* Desktop drag-to-resize left & right handles for the Todo window */}
      {isTodo && !vp.isMobile && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="resize tasks window from left edge"
            title="drag to resize · double-click to reset"
            data-testid="tasks-resize-left"
            onPointerDown={(e) => startEdgeResize('left', e)}
            onDoubleClick={resetWidth}
            className="group absolute top-6 z-20 hidden w-4 cursor-ew-resize items-center justify-center sm:flex"
            style={{
              top: `${todoTopOffset + 24}px`,
              left: `${Math.max(0, todoSideInset - 8)}px`,
              bottom: `${todoBottomInset + 24}px`,
            }}
          >
            <span
              className={`h-14 w-1 rounded-full transition-all duration-150 ${
                isResizing
                  ? 'bg-[var(--accent)] opacity-100 scale-y-110'
                  : 'bg-[var(--text-3)] opacity-0 group-hover:opacity-75'
              }`}
            />
          </div>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="resize tasks window from right edge"
            title="drag to resize · double-click to reset"
            data-testid="tasks-resize-right"
            onPointerDown={(e) => startEdgeResize('right', e)}
            onDoubleClick={resetWidth}
            className="group absolute top-6 z-20 hidden w-4 cursor-ew-resize items-center justify-center sm:flex"
            style={{
              top: `${todoTopOffset + 24}px`,
              right: `${Math.max(0, todoSideInset - 8)}px`,
              bottom: `${todoBottomInset + 24}px`,
            }}
          >
            <span
              className={`h-14 w-1 rounded-full transition-all duration-150 ${
                isResizing
                  ? 'bg-[var(--accent)] opacity-100 scale-y-110'
                  : 'bg-[var(--text-3)] opacity-0 group-hover:opacity-75'
              }`}
            />
          </div>

          {isResizing && (
            <div className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 rounded-full border border-[var(--glass-edge)] bg-[var(--glass-strong)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-2)] shadow-sm">
              {Math.round(targetTasksWidth)}px
            </div>
          )}
        </>
      )}
    </motion.div>
  );
}
