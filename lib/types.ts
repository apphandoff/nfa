export type TaskStatus = 'now' | 'next' | 'later' | 'waiting';

export const TASK_STATUS_ORDER: readonly TaskStatus[] = [
  'now',
  'next',
  'later',
  'waiting',
] as const;

export const HERO_CANDIDATE_STATUSES: readonly TaskStatus[] = [
  'now',
  'next',
  'later',
] as const;

export type TaskMode = 'working' | 'thinking';

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  position: number;
  mode?: TaskMode | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CanvasMeta {
  id: string;
  name: string;
  position: number;
  created_at: string;
  updated_at: string;
}

export type ThemePref = 'auto' | 'space' | 'paper';
export type ResolvedTheme = 'space' | 'paper';
export type ViewMode = 'tasks' | 'agenda';
export type TasksSubView = 'todo' | 'flow';

export const MIN_TASKS_WIDTH = 520;
export const DEFAULT_TASKS_WIDTH = 640;
export const MAX_TASKS_WIDTH = 1240;

export function clampTasksWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_TASKS_WIDTH;
  }
  return Math.round(Math.max(MIN_TASKS_WIDTH, Math.min(MAX_TASKS_WIDTH, value)));
}

export interface UserSettingsData {
  theme: ThemePref;
  lastView: ViewMode;
  lastCanvasId: string | null;
  sidebarCollapsed: boolean;
  tasksWidth: number;
}

export const DEFAULT_USER_SETTINGS: UserSettingsData = {
  theme: 'space',
  lastView: 'tasks',
  lastCanvasId: null,
  sidebarCollapsed: false,
  tasksWidth: DEFAULT_TASKS_WIDTH,
};

export interface InitialBootData {
  userId: string;
  tasks: Task[];
  canvases: CanvasMeta[];
  settings: UserSettingsData;
  previewMode?: 'empty' | 'seeded';
  /** True when SSR skipped Supabase queries because client already holds fresh local cache */
  bootFromLocalCache?: boolean;
  /** Route-driven initial view & sub-tab (/todo, /flow, /agenda/[slug]) */
  initialRouteView?: ViewMode;
  initialTasksTab?: TasksSubView;
  initialCanvasSlug?: string;
  initialFlowSlug?: string;
}
