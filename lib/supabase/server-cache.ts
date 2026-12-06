/**
 * Server-side in-memory cache for personal `nfa` data (4 tables: flows, tasks, boards, app_state).
 */

import {
  createEmptyBoardSnapshot,
  isDocumentRecord,
} from '@/lib/canvas/records-adapter';
import type { TLRecord } from '@/lib/canvas/tldraw-types';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  clampTasksWidth,
  DEFAULT_USER_SETTINGS,
  type CanvasMeta,
  type Task,
  type UserSettingsData,
} from '@/lib/types';

export interface ServerBootPayload {
  tasks: Task[];
  canvases: CanvasMeta[];
  settings: UserSettingsData;
  fetchedAt: number;
}

export interface ServerBoardCacheEntry {
  snapshot: unknown;
  updatedAt: string | null;
  fetchedAt: number;
}

interface GlobalNfaCache {
  boot: ServerBootPayload | null;
  boards: Map<string, ServerBoardCacheEntry>;
}

const BOOT_TTL_MS = 5 * 60 * 1000;
const BOARD_TTL_MS = 5 * 60 * 1000;

const g = globalThis as typeof globalThis & { __nfaServerCache?: GlobalNfaCache };
function getCache(): GlobalNfaCache {
  if (!g.__nfaServerCache) {
    g.__nfaServerCache = {
      boot: null,
      boards: new Map(),
    };
  }
  return g.__nfaServerCache;
}

export function invalidateBootCache() {
  getCache().boot = null;
}

export function invalidateBoardCache(boardId?: string) {
  const cache = getCache();
  if (boardId) {
    cache.boards.delete(boardId);
  } else {
    cache.boards.clear();
  }
}

export function getCachedBoardSnapshot(boardId: string): ServerBoardCacheEntry | null {
  const entry = getCache().boards.get(boardId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > BOARD_TTL_MS) {
    getCache().boards.delete(boardId);
    return null;
  }
  return entry;
}

export function setCachedBoardSnapshot(
  boardId: string,
  snapshot: unknown,
  updatedAt: string | null
) {
  getCache().boards.set(boardId, {
    snapshot,
    updatedAt,
    fetchedAt: Date.now(),
  });
}

export async function fetchBootDataFromSupabase(options?: {
  bypassCache?: boolean;
}): Promise<ServerBootPayload> {
  const cache = getCache();
  if (
    !options?.bypassCache &&
    cache.boot &&
    Date.now() - cache.boot.fetchedAt < BOOT_TTL_MS
  ) {
    return cache.boot;
  }

  const nowIso = new Date().toISOString();
  let tasks: Task[] = [];
  let canvases: CanvasMeta[] = [];
  let settings: UserSettingsData = { ...DEFAULT_USER_SETTINGS };

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const [openTasksRes, doneTasksRes, boardsRes, settingsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, title, status, position, mode, completed_at, created_at, updated_at')
        .is('completed_at', null)
        .order('position', { ascending: true }),
      supabase
        .from('tasks')
        .select('id, title, status, position, mode, completed_at, created_at, updated_at')
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(30),
      supabase
        .from('boards')
        .select('id, name, position, created_at, updated_at')
        .order('position', { ascending: true }),
      supabase
        .from('app_state')
        .select('value')
        .eq('key', 'settings')
        .maybeSingle(),
    ]);

    if (openTasksRes.error?.code === '42703') {
      const [fallbackOpen, fallbackDone] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, title, status, position, completed_at, created_at, updated_at')
          .is('completed_at', null)
          .order('position', { ascending: true }),
        supabase
          .from('tasks')
          .select('id, title, status, position, completed_at, created_at, updated_at')
          .not('completed_at', 'is', null)
          .order('completed_at', { ascending: false })
          .limit(30),
      ]);
      tasks = [
        ...((fallbackOpen.data as Task[] | null) ?? []),
        ...((fallbackDone.data as Task[] | null) ?? []),
      ].map((t) => ({ ...t, mode: null }));
    } else if (!openTasksRes.error) {
      tasks = [
        ...((openTasksRes.data as Task[] | null) ?? []),
        ...((doneTasksRes.data as Task[] | null) ?? []),
      ];
    }

    if (!boardsRes.error) {
      canvases = (boardsRes.data as CanvasMeta[] | null) ?? [];

      if (canvases.length === 0) {
        const emptySnap = createEmptyBoardSnapshot();
        const records: Record<string, TLRecord> = {};
        for (const rec of Object.values(emptySnap.store)) {
          if (isDocumentRecord(rec)) {
            records[rec.id] = rec;
          }
        }
        const { data: createdBoard } = await supabase
          .from('boards')
          .insert({
            name: 'this week',
            position: 1000,
            schema: emptySnap.schema,
            records,
          })
          .select('id, name, position, created_at, updated_at')
          .single();

        if (createdBoard) {
          canvases = [createdBoard as CanvasMeta];
        }
      }
    }

    if (settingsRes.data?.value && typeof settingsRes.data.value === 'object') {
      const remoteData = settingsRes.data.value as Partial<UserSettingsData>;
      settings = {
        ...settings,
        ...remoteData,
        tasksWidth: clampTasksWidth(remoteData.tasksWidth ?? settings.tasksWidth),
      };
    } else if (!settingsRes.error) {
      settings = {
        ...settings,
        lastCanvasId: canvases[0]?.id ?? null,
      };
      await supabase.from('app_state').upsert(
        {
          key: 'settings',
          value: settings,
          updated_at: nowIso,
        },
        { onConflict: 'key' }
      );
    }
  }

  if (canvases.length === 0) {
    canvases = [
      {
        id: '00000000-0000-4000-8000-000000000101',
        name: 'this week',
        position: 1000,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ];
  }

  if (!settings.lastCanvasId) {
    settings = {
      ...settings,
      lastCanvasId: canvases[0]?.id ?? null,
    };
  }

  const payload: ServerBootPayload = {
    tasks,
    canvases,
    settings,
    fetchedAt: Date.now(),
  };

  cache.boot = payload;
  return payload;
}
