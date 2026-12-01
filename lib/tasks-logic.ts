import {
  HERO_CANDIDATE_STATUSES,
  TASK_STATUS_ORDER,
  type Task,
  type TaskStatus,
} from '@/lib/types';

export function sortByPositionAsc(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    return a.created_at.localeCompare(b.created_at);
  });
}

/**
 * Spec A7 NFA rule:
 * Hero is the first open task of the first non-empty group in order: now -> next -> later.
 * `waiting` never becomes the hero.
 */
export function selectHeroTask(tasks: readonly Task[]): Task | null {
  const open = tasks.filter((t) => t.completed_at === null);
  for (const status of HERO_CANDIDATE_STATUSES) {
    const inGroup = sortByPositionAsc(open.filter((t) => t.status === status));
    if (inGroup.length > 0) {
      return inGroup[0];
    }
  }
  return null;
}

/**
 * Open tasks grouped by fixed status order, excluding the lifted hero task.
 */
export function groupOpenTasksExcludingHero(
  tasks: readonly Task[],
  heroId: string | null
): Record<TaskStatus, Task[]> {
  const groups: Record<TaskStatus, Task[]> = {
    now: [],
    next: [],
    later: [],
    waiting: [],
  };

  for (const task of tasks) {
    if (task.completed_at !== null) continue;
    if (heroId && task.id === heroId) continue;
    groups[task.status].push(task);
  }

  for (const status of TASK_STATUS_ORDER) {
    groups[status] = sortByPositionAsc(groups[status]);
  }

  return groups;
}

export function getDoneTasks(tasks: readonly Task[]): Task[] {
  return tasks
    .filter((t) => t.completed_at !== null)
    .sort((a, b) => {
      const aTime = a.completed_at ?? '';
      const bTime = b.completed_at ?? '';
      return bTime.localeCompare(aTime);
    });
}

export function cycleStatus(status: TaskStatus): TaskStatus {
  const idx = TASK_STATUS_ORDER.indexOf(status);
  return TASK_STATUS_ORDER[(idx + 1) % TASK_STATUS_ORDER.length];
}

export function getFlatOrderedVisibleTaskIds(
  tasks: readonly Task[]
): { hero: Task | null; groups: Record<TaskStatus, Task[]>; visibleIds: string[] } {
  const hero = selectHeroTask(tasks);
  const groups = groupOpenTasksExcludingHero(tasks, hero?.id ?? null);
  const visibleIds: string[] = [];
  if (hero) visibleIds.push(hero.id);
  for (const status of TASK_STATUS_ORDER) {
    for (const row of groups[status]) {
      visibleIds.push(row.id);
    }
  }
  return { hero, groups, visibleIds };
}
