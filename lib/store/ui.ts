'use client';

import { create } from 'zustand';
import type { ToastData } from '@/components/ui/Toast';
import type { SyncState } from '@/lib/sync/queue';
import type { TaskStatus, TasksSubView, ViewMode } from '@/lib/types';

export type CanvasSaveState = 'idle' | 'saving' | 'saved' | 'offline';

interface UiStore {
  view: ViewMode;
  tasksTab: TasksSubView;
  flowSlug: string | null;
  captureOpen: boolean;
  captureStatus: TaskStatus;
  settingsOpen: boolean;
  focusedTaskId: string | null;
  editingTaskId: string | null;
  highlightedTaskId: string | null;
  mobileSidebarOpen: boolean;
  syncStatus: SyncState;
  canvasSaveState: CanvasSaveState;
  toast: ToastData | null;
  hasBootedFromCache: boolean;
  previewMode?: 'empty' | 'seeded';
  userId: string;

  initUi: (opts: {
    view: ViewMode;
    tasksTab?: TasksSubView;
    flowSlug?: string | null;
    userId: string;
    previewMode?: 'empty' | 'seeded';
    hasBootedFromCache?: boolean;
  }) => void;
  setView: (view: ViewMode, canvasSlugOrId?: string | null) => void;
  setTasksTab: (tab: TasksSubView, flowSlug?: string | null) => void;
  setFlowSlug: (slug: string | null) => void;
  syncCleanPath: (
    view: ViewMode,
    opts?: { tasksTab?: TasksSubView; canvasSlug?: string | null }
  ) => void;
  openCapture: (status?: TaskStatus) => void;
  closeCapture: () => void;
  setCaptureStatus: (status: TaskStatus) => void;
  setSettingsOpen: (open: boolean) => void;
  setFocusedTaskId: (id: string | null) => void;
  setEditingTaskId: (id: string | null) => void;
  flashTaskHighlight: (id: string) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setSyncStatus: (status: SyncState) => void;
  setCanvasSaveState: (state: CanvasSaveState) => void;
  showToast: (toast: Omit<ToastData, 'id'>) => void;
  dismissToast: (id?: string) => void;
}

let highlightTimer: number | null = null;
let savedFadeTimer: number | null = null;

function buildCleanPath(
  view: ViewMode,
  tasksTab: TasksSubView,
  canvasSlug?: string | null
): string {
  if (view === 'agenda') {
    const cleanSlug = (canvasSlug || 'this-week').replace(/^\/+|\/+$/g, '');
    return `/agenda/${encodeURIComponent(cleanSlug)}`;
  }
  return tasksTab === 'flow' ? '/flow' : '/todo';
}

function replaceBrowserPath(
  view: ViewMode,
  tasksTab: TasksSubView,
  canvasSlug?: string | null
) {
  if (typeof window === 'undefined') return;
  try {
    const current = new URL(window.location.href);
    const nextPath = buildCleanPath(view, tasksTab, canvasSlug);
    // Strip legacy ?v= and ?c= query params completely; preserve only dev ?preview= if present
    const nextParams = new URLSearchParams();
    const preview = current.searchParams.get('preview');
    if (preview === 'empty' || preview === 'seeded') {
      nextParams.set('preview', preview);
    }
    const qs = nextParams.toString();
    const full = qs ? `${nextPath}?${qs}` : nextPath;
    if (window.location.pathname + window.location.search !== full) {
      window.history.replaceState(null, '', full);
    }
  } catch {
    // Ignore history errors in restricted sandboxes
  }
}

export const useUiStore = create<UiStore>((set, get) => ({
  view: 'tasks',
  tasksTab: 'todo',
  flowSlug: null,
  captureOpen: false,
  captureStatus: 'next',
  settingsOpen: false,
  focusedTaskId: null,
  editingTaskId: null,
  highlightedTaskId: null,
  mobileSidebarOpen: false,
  syncStatus: 'synced',
  canvasSaveState: 'idle',
  toast: null,
  hasBootedFromCache: false,
  previewMode: undefined,
  userId: '',

  initUi: ({
    view,
    tasksTab = 'todo',
    flowSlug = null,
    userId,
    previewMode,
    hasBootedFromCache,
  }) =>
    set({
      view,
      tasksTab,
      flowSlug,
      userId,
      previewMode,
      hasBootedFromCache: Boolean(hasBootedFromCache),
    }),

  setView: (view, canvasSlug) => {
    const tasksTab = get().tasksTab;
    set({ view, settingsOpen: false });
    replaceBrowserPath(view, tasksTab, canvasSlug);
  },

  setTasksTab: (tasksTab, flowSlug) => {
    set((state) => ({
      view: 'tasks',
      tasksTab,
      flowSlug: flowSlug !== undefined ? flowSlug : state.flowSlug,
      settingsOpen: false,
    }));
    replaceBrowserPath('tasks', tasksTab);
  },

  setFlowSlug: (flowSlug) => set({ flowSlug }),

  syncCleanPath: (view, opts) => {
    const tab = opts?.tasksTab ?? get().tasksTab;
    replaceBrowserPath(view, tab, opts?.canvasSlug);
  },

  openCapture: (status) =>
    set((state) => ({
      captureOpen: true,
      settingsOpen: false,
      captureStatus: status ?? state.captureStatus,
    })),

  closeCapture: () => set({ captureOpen: false }),

  setCaptureStatus: (captureStatus) => set({ captureStatus }),

  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

  setFocusedTaskId: (focusedTaskId) => set({ focusedTaskId }),

  setEditingTaskId: (editingTaskId) => set({ editingTaskId }),

  flashTaskHighlight: (id) => {
    if (typeof window !== 'undefined' && highlightTimer !== null) {
      window.clearTimeout(highlightTimer);
    }
    set({ highlightedTaskId: id });
    if (typeof window !== 'undefined') {
      highlightTimer = window.setTimeout(() => {
        if (get().highlightedTaskId === id) {
          set({ highlightedTaskId: null });
        }
        highlightTimer = null;
      }, 1250);
    }
  },

  setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),

  setSyncStatus: (syncStatus) => set({ syncStatus }),

  setCanvasSaveState: (canvasSaveState) => {
    if (typeof window !== 'undefined' && savedFadeTimer !== null) {
      window.clearTimeout(savedFadeTimer);
      savedFadeTimer = null;
    }
    set({ canvasSaveState });
    if (canvasSaveState === 'saved' && typeof window !== 'undefined') {
      savedFadeTimer = window.setTimeout(() => {
        if (get().canvasSaveState === 'saved') {
          set({ canvasSaveState: 'idle' });
        }
        savedFadeTimer = null;
      }, 1200);
    }
  },

  showToast: (toast) =>
    set({
      toast: {
        ...toast,
        id: crypto.randomUUID(),
      },
    }),

  dismissToast: (id) =>
    set((state) => {
      if (!state.toast) return state;
      if (id && state.toast.id !== id) return state;
      return { toast: null };
    }),
}));
