'use client';

import { create } from 'zustand';
import type { ToastData } from '@/components/ui/Toast';
import type { SyncState } from '@/lib/sync/queue';
import type { TaskStatus, ViewMode } from '@/lib/types';

export type CanvasSaveState = 'idle' | 'saving' | 'saved' | 'offline';

interface UiStore {
  view: ViewMode;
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
    userId: string;
    previewMode?: 'empty' | 'seeded';
    hasBootedFromCache?: boolean;
  }) => void;
  setView: (view: ViewMode, canvasId?: string | null) => void;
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

function syncUrl(view: ViewMode, canvasId?: string | null) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (view === 'agenda') {
      url.searchParams.set('v', 'agenda');
      if (canvasId) {
        url.searchParams.set('c', canvasId);
      }
    } else {
      url.searchParams.delete('v');
      url.searchParams.delete('c');
    }
    window.history.replaceState(null, '', url.pathname + url.search);
  } catch {
    // Ignore history errors in restricted sandboxes
  }
}

export const useUiStore = create<UiStore>((set, get) => ({
  view: 'tasks',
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

  initUi: ({ view, userId, previewMode, hasBootedFromCache }) =>
    set({
      view,
      userId,
      previewMode,
      hasBootedFromCache: Boolean(hasBootedFromCache),
    }),

  setView: (view, canvasId) => {
    set({ view, settingsOpen: false });
    syncUrl(view, canvasId);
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
