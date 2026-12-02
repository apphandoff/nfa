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
  agendaContent: React.ReactNode;
}

interface ViewportMetrics {
  width: number;
  isMobile: boolean;
  isTablet: boolean;
}

const DEFAULT_VIEWPORT: ViewportMetrics = {
  width: 1440,
  isMobile: false,
  isTablet: false,
};

function readViewportMetrics(): ViewportMetrics {
  const width = window.innerWidth;
  return {
    width,
    isMobile: width < 640,
    isTablet: width >= 640 && width < 1024,
  };
}

/**
 * Spec B10-2 + personal adjustable width:
 * Single window that morphs via `clip-path: inset(...) round R` between tasks
 * (adjustable centered card, default 640px, draggable edges up to full width)
 * and agenda (full-bleed minus 16px margins).
 */
export function Window({ tasksContent, agendaContent }: WindowProps) {
  const view = useUiStore((s) => s.view);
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

  const desiredWidth = dragWidth ?? savedTasksWidth ?? DEFAULT_TASKS_WIDTH;
  const targetTasksWidth = vp.isMobile
    ? fullWindowWidth
    : Math.min(Math.max(MIN_TASKS_WIDTH, desiredWidth), fullWindowWidth);

  const sideInset = Math.max(
    0,
    Math.round((fullWindowWidth - targetTasksWidth) / 2)
  );
  const bottomInset = vp.isMobile ? 88 : 96; // desktop: 112 - 16 = 96; mobile: 96 - 8 = 88

  const isTasks = view === 'tasks';
  const isResizing = dragWidth !== null;

  const targetClipPath = isTasks
    ? `inset(0px ${sideInset}px ${bottomInset}px ${sideInset}px round ${radius}px)`
    : `inset(0px 0px 0px 0px round ${radius}px)`;

  const startEdgeResize = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
      if (vp.isMobile || !isTasks) return;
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
        // Symmetric resize around center so the window stays balanced
        const delta = session.side === 'right' ? dx * 2 : -dx * 2;
        const maxAllowed = Math.max(MIN_TASKS_WIDTH, fullWindowWidth);
        const clamped = Math.min(
          maxAllowed,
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
    [fullWindowWidth, isTasks, setTasksWidth, targetTasksWidth, vp.isMobile]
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
        className="relative h-full w-full overflow-hidden bg-[var(--window)]"
        style={{ borderRadius: radius }}
      >
        {/* Agenda layer — always laid out at full size underneath so canvas never re-measures */}
        <motion.section
          id="panel-agenda"
          role="tabpanel"
          aria-labelledby="tab-agenda"
          aria-hidden={isTasks}
          inert={isTasks || undefined}
          initial={false}
          animate={{
            opacity: isTasks ? 0 : 1,
          }}
          transition={{ duration: reduced ? t.reduced : 0.24, ease: ease.out }}
          className="absolute inset-0 overflow-hidden border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            borderRadius: radius,
            visibility: isTasks ? 'hidden' : 'visible',
            pointerEvents: isTasks ? 'none' : 'auto',
            isolation: 'isolate',
            contain: 'layout paint',
          }}
        >
          {agendaContent}
        </motion.section>

        {/* Tasks layer — positioned at exact tasks rect inside the clip */}
        <motion.section
          id="panel-tasks"
          role="tabpanel"
          aria-labelledby="tab-tasks"
          aria-hidden={!isTasks}
          inert={!isTasks || undefined}
          initial={false}
          animate={
            reduced
              ? { opacity: isTasks ? 1 : 0 }
              : {
                  opacity: isTasks ? 1 : 0,
                  scale: isTasks ? 1 : 0.98,
                  filter: isTasks ? 'blur(0px)' : 'blur(4px)',
                }
          }
          transition={{ duration: reduced ? t.reduced : 0.22, ease: ease.out }}
          className="absolute top-0 overflow-hidden border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            left: `${sideInset}px`,
            right: `${sideInset}px`,
            bottom: `${bottomInset}px`,
            borderRadius: radius,
            visibility: isTasks ? 'visible' : 'hidden',
            pointerEvents: isTasks ? 'auto' : 'none',
          }}
        >
          {tasksContent}
        </motion.section>
      </motion.div>

      {/* Desktop drag-to-resize left & right handles for the Tasks window */}
      {isTasks && !vp.isMobile && (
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
              left: `${Math.max(0, sideInset - 8)}px`,
              bottom: `${bottomInset + 24}px`,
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
              right: `${Math.max(0, sideInset - 8)}px`,
              bottom: `${bottomInset + 24}px`,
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

          {/* Live pixel width readout while dragging */}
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
