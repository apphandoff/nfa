/**
 * Aggressive personal-mode local cache (cookies + localStorage).
 *
 * Since `nfa` is a single-owner personal app, we mirror tasks, canvases metadata,
 * and user preferences into `localStorage` + lightweight cookies (`nfa_prefs`,
 * `nfa_cache_ready`) alongside IndexedDB snapshots so reloads, view switches,
 * and board switches require ZERO Supabase egress.
 */

import {
  clampTasksWidth,
  DEFAULT_USER_SETTINGS,
  type CanvasMeta,
  type Task,
  type UserSettingsData,
} from '@/lib/types';

export const PREFS_COOKIE_NAME = 'nfa_prefs';
export const CACHE_READY_COOKIE_NAME = 'nfa_cache_ready';

const LS_KEYS = {
  tasks: 'nfa:cache:tasks:v1',
  canvases: 'nfa:cache:canvases:v1',
  settings: 'nfa:cache:settings:v1',
  syncedAt: 'nfa:cache:syncedAt:v1',
} as const;

/**
 * Pure parser for the `nfa_prefs` cookie (safe to call in Server Components and browser).
 */
export function parsePrefsCookieValue(
  raw: string | null | undefined
): Partial<UserSettingsData> {
  if (!raw) return {};
  try {
    const decoded = decodeURIComponent(raw);
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    const out: Partial<UserSettingsData> = {};
    if (parsed.t === 'auto' || parsed.t === 'space' || parsed.t === 'paper') {
      out.theme = parsed.t;
    }
    if (parsed.v === 'tasks' || parsed.v === 'agenda') {
      out.lastView = parsed.v;
    }
    if (typeof parsed.c === 'string' && parsed.c.length > 0) {
      out.lastCanvasId = parsed.c;
    }
    if (typeof parsed.s === 'boolean') {
      out.sidebarCollapsed = parsed.s;
    }
    if (typeof parsed.w === 'number' && Number.isFinite(parsed.w)) {
      out.tasksWidth = clampTasksWidth(parsed.w);
    }
    return out;
  } catch {
    return {};
  }
}

function setBrowserCookie(name: string, value: string, maxAgeSeconds: number) {
  if (typeof document === 'undefined') return;
  const secure =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? '; Secure'
      : '';
  const sameSite =
    typeof window !== 'undefined' && window.self !== window.top && secure
      ? 'SameSite=None; Partitioned'
      : 'SameSite=Lax';
  document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; ${sameSite}${secure}`;
}

export function writePrefsCookie(settings: UserSettingsData) {
  try {
    const compact = JSON.stringify({
      t: settings.theme,
      v: settings.lastView,
      c: settings.lastCanvasId ?? '',
      s: settings.sidebarCollapsed,
      w: clampTasksWidth(settings.tasksWidth),
    });
    setBrowserCookie(PREFS_COOKIE_NAME, encodeURIComponent(compact), 60 * 60 * 24 * 365);
  } catch {
    // ignore cookie errors
  }
}

export function setCacheReadyCookie(ready: boolean) {
  if (ready) {
    setBrowserCookie(CACHE_READY_COOKIE_NAME, '1', 60 * 60 * 24 * 14);
  } else {
    setBrowserCookie(CACHE_READY_COOKIE_NAME, '', 0);
  }
}

export function readLocalTasks(): Task[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_KEYS.tasks);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Task[]) : null;
  } catch {
    return null;
  }
}

export function writeLocalTasks(tasks: Task[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LS_KEYS.tasks, JSON.stringify(tasks));
  } catch {
    // ignore quota errors
  }
}

export function readLocalCanvases(): CanvasMeta[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_KEYS.canvases);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CanvasMeta[]) : null;
  } catch {
    return null;
  }
}

export function writeLocalCanvases(canvases: CanvasMeta[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LS_KEYS.canvases, JSON.stringify(canvases));
  } catch {
    // ignore quota errors
  }
}

export function readLocalSettings(): UserSettingsData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_KEYS.settings);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserSettingsData>;
    return {
      ...DEFAULT_USER_SETTINGS,
      ...parsed,
      tasksWidth: clampTasksWidth(parsed.tasksWidth ?? DEFAULT_USER_SETTINGS.tasksWidth),
    };
  } catch {
    return null;
  }
}

export function writeLocalSettings(settings: UserSettingsData) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LS_KEYS.settings, JSON.stringify(settings));
    writePrefsCookie(settings);
  } catch {
    // ignore quota errors
  }
}

export function getLastSyncedAt(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(LS_KEYS.syncedAt);
  } catch {
    return null;
  }
}

export function markLocalCacheSynced() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LS_KEYS.syncedAt, new Date().toISOString());
    setCacheReadyCookie(true);
  } catch {
    // ignore
  }
}
