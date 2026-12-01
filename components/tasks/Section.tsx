'use client';

import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { TaskRow } from '@/components/tasks/TaskRow';
import { NumberRoll } from '@/components/ui/NumberRoll';
import { pickTransition, spring } from '@/lib/motion';
import type { Task, TaskStatus } from '@/lib/types';

interface SectionProps {
  status: TaskStatus;
  tasks: Task[];
  isDraggingAny: boolean;
  isCrossSectionOver: boolean;
}

export function Section({
  status,
  tasks,
  isDraggingAny,
  isCrossSectionOver,
}: SectionProps) {
  const { setNodeRef } = useDroppable({
    id: `section:${status}`,
    data: { type: 'section', status },
  });
  const reduced = useReducedMotion();

  if (tasks.length === 0 && !isDraggingAny) {
    return null;
  }

  return (
    <motion.section
      ref={setNodeRef}
      layout={!reduced ? 'position' : false}
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
      transition={pickTransition(spring.soft, reduced)}
      aria-label={`${status} tasks`}
      className="mt-3"
    >
      {/* Label row: height 32, mono label left, NumberRoll count right */}
      <div className="flex h-8 items-center justify-between px-3">
        <span
          className={`mono-label transition-colors duration-140 ${
            isCrossSectionOver
              ? 'text-[var(--text-1)]'
              : 'text-[var(--text-3)]'
          }`}
        >
          {status}
        </span>
        <NumberRoll
          value={tasks.length}
          className="mono-hint text-[var(--text-3)]"
        />
      </div>

      <SortableContext
        items={tasks.map((t) => t.id)}
        strategy={verticalListSortingStrategy}
      >
        <div role="list" className="min-h-[8px]">
          <AnimatePresence initial={false}>
            {tasks.map((task, idx) => (
              <TaskRow key={task.id} task={task} index={idx} />
            ))}
          </AnimatePresence>

          {/* 56px drop gap when dragging a task over another section (B10-6) */}
          <AnimatePresence>
            {isCrossSectionOver && (
              <motion.div
                aria-hidden="true"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 56, opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={pickTransition(spring.soft, reduced)}
                className="mb-2 rounded-full border border-dashed border-[var(--hairline)]"
              />
            )}
          </AnimatePresence>
        </div>
      </SortableContext>
    </motion.section>
  );
}
