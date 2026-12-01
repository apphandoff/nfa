'use client';

import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { TaskRow } from '@/components/tasks/TaskRow';
import { NumberRoll } from '@/components/ui/NumberRoll';
import { icons } from '@/lib/icons';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useTasksStore } from '@/lib/store/tasks';
import type { Task } from '@/lib/types';

interface DoneTrayProps {
  doneTasks: Task[];
}

export function DoneTray({ doneTasks }: DoneTrayProps) {
  const [open, setOpen] = useState(false);
  const doneLimit = useTasksStore((s) => s.doneLimit);
  const hasMoreRemoteDone = useTasksStore((s) => s.hasMoreRemoteDone);
  const showMoreDone = useTasksStore((s) => s.showMoreDone);
  const lastCompletedAt = useTasksStore((s) => s.lastCompletedAt);
  const reduced = useReducedMotion();

  if (doneTasks.length === 0) return null;

  const visible = doneTasks.slice(0, doneLimit);
  const canShowMore = doneTasks.length > doneLimit || hasMoreRemoteDone;

  return (
    <div className="mt-5 pb-4">
      <div className="flex justify-center">
        <motion.button
          key={lastCompletedAt > 0 ? `tray-${lastCompletedAt}` : 'tray-idle'}
          type="button"
          aria-expanded={open}
          aria-controls="done-tray-list"
          onClick={() => setOpen((v) => !v)}
          animate={
            lastCompletedAt > 0 && !reduced
              ? { scale: [1, 1.04, 1] }
              : { scale: 1 }
          }
          transition={{ duration: 0.24, ease: ease.out }}
          whileTap={reduced ? undefined : { scale: 0.97 }}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[var(--row)] px-4 text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
        >
          <span className="mono-hint inline-flex items-center gap-1.5 text-[var(--text-2)]">
            <span>done</span>
            <span aria-hidden="true">·</span>
            <NumberRoll value={doneTasks.length} />
          </span>
          <motion.span
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: reduced ? t.reduced : 0.2, ease: ease.out }}
            className="inline-flex items-center justify-center text-[var(--text-3)]"
          >
            <HugeiconsIcon
              icon={icons.arrowDown}
              size={16}
              strokeWidth={1.5}
              color="currentColor"
            />
          </motion.span>
        </motion.button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id="done-tray-list"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={pickTransition(spring.soft, reduced)}
            className="overflow-hidden"
          >
            <div role="list" className="mt-3">
              {visible.map((task, idx) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isDone
                  index={Math.min(idx, 10)}
                />
              ))}
            </div>

            {canShowMore && (
              <div className="mt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => void showMoreDone()}
                  className="mono-hint cursor-pointer rounded-full px-4 py-2 text-[var(--text-3)] transition-colors duration-140 hover:text-[var(--text-1)]"
                >
                  show more
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
