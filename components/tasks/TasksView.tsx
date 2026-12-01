'use client';

import { useMemo, useState } from 'react';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { DoneTray } from '@/components/tasks/DoneTray';
import { Hero } from '@/components/tasks/Hero';
import { Section } from '@/components/tasks/Section';
import { TaskRow } from '@/components/tasks/TaskRow';
import { useTasksStore } from '@/lib/store/tasks';
import {
  getDoneTasks,
  groupOpenTasksExcludingHero,
  selectHeroTask,
} from '@/lib/tasks-logic';
import { TASK_STATUS_ORDER, type Task, type TaskStatus } from '@/lib/types';

function resolveTargetStatus(
  overId: string,
  allTasks: readonly Task[]
): TaskStatus | null {
  if (overId.startsWith('section:')) {
    return overId.slice('section:'.length) as TaskStatus;
  }
  const overTask = allTasks.find((t) => t.id === overId);
  return overTask ? overTask.status : null;
}

export function TasksView() {
  const tasks = useTasksStore((s) => s.tasks);
  const reorderTask = useTasksStore((s) => s.reorderTask);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<TaskStatus | null>(null);

  const hero = useMemo(() => selectHeroTask(tasks), [tasks]);
  const groups = useMemo(
    () => groupOpenTasksExcludingHero(tasks, hero?.id ?? null),
    [tasks, hero?.id]
  );
  const doneTasks = useMemo(() => getDoneTasks(tasks), [tasks]);

  const activeTask = useMemo(
    () => (activeId ? tasks.find((t) => t.id === activeId) ?? null : null),
    [activeId, tasks]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(8);
      } catch {
        // ignore
      }
    }
  }

  function handleDragOver(event: DragOverEvent) {
    const over = event.over;
    if (!over) {
      setOverStatus(null);
      return;
    }
    const targetStatus = resolveTargetStatus(String(over.id), tasks);
    setOverStatus(targetStatus);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveId(null);
    setOverStatus(null);

    if (!over) return;
    const draggedId = String(active.id);
    const overId = String(over.id);
    if (draggedId === overId) return;

    const draggedTask = tasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;

    const targetStatus = resolveTargetStatus(overId, tasks);
    if (!targetStatus) return;

    // Build target group list (excluding draggedTask, preserving hero offset if hero is in targetStatus)
    const fullTargetOpen = tasks
      .filter(
        (t) =>
          t.completed_at === null &&
          t.status === targetStatus &&
          t.id !== draggedId
      )
      .sort((a, b) => a.position - b.position);

    const hasHeroInTarget = Boolean(hero && hero.status === targetStatus);
    const visibleTargetRows = groups[targetStatus].filter(
      (t) => t.id !== draggedId
    );

    let targetIndexInFull: number;
    if (overId.startsWith('section:')) {
      targetIndexInFull = fullTargetOpen.length;
    } else {
      const overIdxInVisible = visibleTargetRows.findIndex(
        (t) => t.id === overId
      );
      if (overIdxInVisible < 0) {
        targetIndexInFull = fullTargetOpen.length;
      } else {
        targetIndexInFull = overIdxInVisible + (hasHeroInTarget ? 1 : 0);
      }
    }

    reorderTask(draggedId, targetStatus, targetIndexInFull);
  }

  function handleDragCancel() {
    setActiveId(null);
    setOverStatus(null);
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <div className="nfa-scroll flex-1 overflow-y-auto px-4 pb-6 pt-4 sm:px-5 sm:pt-5">
        <Hero task={hero} />

        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          {TASK_STATUS_ORDER.map((status) => (
            <Section
              key={status}
              status={status}
              tasks={groups[status]}
              isDraggingAny={Boolean(activeTask)}
              isCrossSectionOver={Boolean(
                activeTask &&
                  overStatus === status &&
                  activeTask.status !== status
              )}
            />
          ))}

          <DragOverlay dropAnimation={null}>
            {activeTask ? <TaskRow task={activeTask} isOverlay /> : null}
          </DragOverlay>
        </DndContext>

        <DoneTray doneTasks={doneTasks} />
      </div>
    </div>
  );
}
