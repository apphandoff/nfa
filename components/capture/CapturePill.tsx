'use client';

import { motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Kbd } from '@/components/ui/Kbd';
import { icons } from '@/lib/icons';
import { pickTransition, spring } from '@/lib/motion';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';

export function CapturePill() {
  const view = useUiStore((s) => s.view);
  const captureOpen = useUiStore((s) => s.captureOpen);
  const openCapture = useUiStore((s) => s.openCapture);
  const tasks = useTasksStore((s) => s.tasks);
  const reduced = useReducedMotion();

  if (view !== 'tasks' || captureOpen) return null;

  const hasOpenTasks = tasks.some((item) => item.completed_at === null);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4"
      style={{ bottom: 'calc(20px + env(safe-area-inset-bottom))' }}
    >
      <motion.button
        type="button"
        layoutId={reduced ? undefined : 'capture'}
        data-testid="capture-pill"
        aria-label="next first action — open capture"
        onClick={() => openCapture()}
        whileTap={reduced ? undefined : { scale: 0.98 }}
        transition={pickTransition(spring.morph, reduced)}
        style={{ borderRadius: 999 }}
        className={`glass pointer-events-auto flex h-14 w-full max-w-[360px] cursor-pointer items-center justify-between px-4 text-left sm:mb-2 ${
          !hasOpenTasks ? 'pill-empty-pulse' : ''
        }`}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="text-[var(--text-2)]">
            <HugeiconsIcon
              icon={icons.search}
              size={18}
              strokeWidth={1.5}
              color="currentColor"
            />
          </span>
          <span className="truncate text-[16px] leading-6 font-[450] tracking-[-0.01em] text-[var(--text-2)]">
            next first action…
          </span>
        </span>
        <span className="hidden sm:inline-flex">
          <Kbd>⌘K</Kbd>
        </span>
      </motion.button>
    </div>
  );
}
