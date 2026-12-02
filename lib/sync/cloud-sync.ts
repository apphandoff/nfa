'use client';

/**
 * Explicit one-click cloud sync helper.
 *
 * Normal loads, reloads, and board switches run 100% from localStorage + IndexedDB + cookies
 * (zero Supabase egress). Call `syncAllFromCloud()` when the user explicitly clicks Sync
 * (e.g., after editing from another device) or when local cache is completely cold.
 */

import { useCanvasStore } from '@/lib/canvas/store';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import { markLocalCacheSynced } from '@/lib/sync/local-cache';
import { writeQueue } from '@/lib/sync/queue';
import type { CanvasMeta, Task, UserSettingsData } from '@/lib/types';

let inflightSync: Promise<boolean> | null = null;

export async function syncAllFromCloud(options?: {
  fresh?: boolean;
  silent?: boolean;
}): Promise<boolean> {
  if (inflightSync) return inflightSync;
  const ui = useUiStore.getState();
  if (ui.previewMode) return false;

  const fresh = options?.fresh ?? true;
  const silent = options?.silent ?? false;

  const task = (async (): Promise<boolean> => {
  try {
    ui.setSyncStatus('pending');

    // Push any queued local writes before pulling remote state
    await writeQueue.flushNow();

    const res = await fetch(fresh ? '/api/bootstrap?fresh=1' : '/api/bootstrap');
    if (!res.ok) {
      ui.setSyncStatus(navigator.onLine ? 'synced' : 'offline');
      if (!silent) {
        ui.showToast({ message: "couldn't sync right now", durationMs: 2600 });
      }
      return false;
    }

    const body = (await res.json()) as {
      tasks?: Task[];
      canvases?: CanvasMeta[];
      settings?: Partial<UserSettingsData>;
    };

    if (Array.isArray(body.tasks)) {
      useTasksStore.getState().hydrate(body.tasks);
    }
    if (Array.isArray(body.canvases) && body.canvases.length > 0) {
      useCanvasesStore
        .getState()
        .hydrate(
          body.canvases,
          body.settings?.lastCanvasId ?? useCanvasesStore.getState().activeCanvasId
        );
    }
    if (body.settings) {
      useSettingsStore.getState().hydrate(body.settings, ui.userId || 'owner');
    }

    // Refresh active board snapshot from Supabase if on agenda or if an active board exists
    const activeId = useCanvasesStore.getState().activeCanvasId;
    if (activeId) {
      const freshSnap = await useCanvasesStore
        .getState()
        .prefetchSnapshot(activeId, { forceRemote: fresh });
      if (freshSnap?.document) {
        const canvasState = useCanvasStore.getState();
        if (canvasState.boardId === activeId) {
          canvasState.loadBoard(activeId, freshSnap.document, canvasState.camera);
        }
      }
    }

    markLocalCacheSynced();
    ui.setSyncStatus('synced');
    if (!silent) {
      ui.showToast({ message: 'synced from cloud', durationMs: 2000 });
    }
    return true;
  } catch {
    ui.setSyncStatus(navigator.onLine ? 'synced' : 'offline');
    if (!silent) {
      ui.showToast({ message: 'offline — using local cache', durationMs: 2600 });
    }
    return false;
  }
  })().finally(() => {
    inflightSync = null;
  });

  inflightSync = task;
  return task;
}
