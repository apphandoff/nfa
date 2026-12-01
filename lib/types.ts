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

export interface UserSettingsData {
  theme: ThemePref;
  lastView: ViewMode;
  lastCanvasId: string | null;
  sidebarCollapsed: boolean;
}

export const DEFAULT_USER_SETTINGS: UserSettingsData = {
  theme: 'space',
  lastView: 'tasks',
  lastCanvasId: null,
  sidebarCollapsed: false,
};

export interface InitialBootData {
  userId: string;
  tasks: Task[];
  canvases: CanvasMeta[];
  settings: UserSettingsData;
  previewMode?: 'empty' | 'seeded';
}
