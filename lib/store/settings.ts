'use client';

import { create } from 'zustand';
import { IDB_KEYS, idbSet } from '@/lib/sync/idb';
import { writeLocalSettings } from '@/lib/sync/local-cache';
import { writeQueue } from '@/lib/sync/queue';
import {
  clampTasksWidth,
  DEFAULT_USER_SETTINGS,
  type ResolvedTheme,
  type ThemePref,
  type UserSettingsData,
  type ViewMode,
} from '@/lib/types';

function resolveThemePref(pref: ThemePref): ResolvedTheme {
  if (pref === 'paper') return 'paper';
  if (pref === 'space') return 'space';
  if (typeof window !== 'undefined') {
    return window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'paper'
      : 'space';
  }
  return 'space';
}

function applyThemeToDom(pref: ThemePref, animate: boolean): ResolvedTheme {
  const resolved = resolveThemePref(pref);
  if (typeof document === 'undefined') return resolved;

  try {
    localStorage.setItem('nfa-theme', pref);
  } catch {
    // ignore storage errors
  }

  const commit = () => {
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'paper' ? '#F5F5F5' : '#000000');
    }
  };

  if (!animate) {
    commit();
    return resolved;
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    document.documentElement.classList.add('theme-transitioning');
    commit();
    window.setTimeout(() => {
      document.documentElement.classList.remove('theme-transitioning');
    }, 240);
  } else {
    commit();
  }

  return resolved;
}

function persistSettingsLocally(next: UserSettingsData, userId?: string) {
  writeLocalSettings(next);
  void idbSet(IDB_KEYS.settings, userId ? { userId, data: next } : { data: next });
}

interface SettingsStore {
  settings: UserSettingsData;
  resolvedTheme: ResolvedTheme;

  hydrate: (data: Partial<UserSettingsData>, userId: string) => void;
  setTheme: (theme: ThemePref) => void;
  setLastView: (view: ViewMode) => void;
  setLastCanvasId: (id: string | null) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setTasksWidth: (width: number, persistRemote?: boolean) => void;
  syncSystemTheme: () => void;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: DEFAULT_USER_SETTINGS,
  resolvedTheme: 'space',

  hydrate: (data, userId) => {
    const merged: UserSettingsData = {
      ...DEFAULT_USER_SETTINGS,
      ...data,
      tasksWidth: clampTasksWidth(data.tasksWidth ?? DEFAULT_USER_SETTINGS.tasksWidth),
    };
    const resolved = applyThemeToDom(merged.theme, false);
    set({ settings: merged, resolvedTheme: resolved });
    persistSettingsLocally(merged, userId);
  },

  setTheme: (theme) => {
    const next: UserSettingsData = { ...get().settings, theme };
    const resolved = applyThemeToDom(theme, true);
    set({ settings: next, resolvedTheme: resolved });
    persistSettingsLocally(next);
    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'user_settings',
      kind: 'upsert',
      rowId: 'settings',
      payload: next,
      createdAt: Date.now(),
    });
  },

  setLastView: (lastView) => {
    const prev = get().settings;
    if (prev.lastView === lastView) return;
    const next: UserSettingsData = { ...prev, lastView };
    set({ settings: next });
    persistSettingsLocally(next);
    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'user_settings',
      kind: 'upsert',
      rowId: 'settings',
      payload: next,
      createdAt: Date.now(),
    });
  },

  setLastCanvasId: (lastCanvasId) => {
    const prev = get().settings;
    if (prev.lastCanvasId === lastCanvasId) return;
    const next: UserSettingsData = { ...prev, lastCanvasId };
    set({ settings: next });
    persistSettingsLocally(next);
    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'user_settings',
      kind: 'upsert',
      rowId: 'settings',
      payload: next,
      createdAt: Date.now(),
    });
  },

  setSidebarCollapsed: (sidebarCollapsed) => {
    const prev = get().settings;
    if (prev.sidebarCollapsed === sidebarCollapsed) return;
    const next: UserSettingsData = { ...prev, sidebarCollapsed };
    set({ settings: next });
    persistSettingsLocally(next);
    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'user_settings',
      kind: 'upsert',
      rowId: 'settings',
      payload: next,
      createdAt: Date.now(),
    });
  },

  setTasksWidth: (rawWidth, persistRemote = true) => {
    const tasksWidth = clampTasksWidth(rawWidth);
    const prev = get().settings;
    if (prev.tasksWidth === tasksWidth && !persistRemote) return;
    const next: UserSettingsData = { ...prev, tasksWidth };
    set({ settings: next });
    persistSettingsLocally(next);
    if (persistRemote) {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'user_settings',
        kind: 'upsert',
        rowId: 'settings',
        payload: next,
        createdAt: Date.now(),
      });
    }
  },

  syncSystemTheme: () => {
    const { theme } = get().settings;
    if (theme === 'auto') {
      const resolved = applyThemeToDom('auto', false);
      set({ resolvedTheme: resolved });
    }
  },
}));
