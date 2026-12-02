'use client';

import { useEffect, useRef, useState } from 'react';
import { AgendaView } from '@/components/agenda/AgendaView';
import { CapturePanel } from '@/components/capture/CapturePanel';
import { CapturePill } from '@/components/capture/CapturePill';
import { Backdrop } from '@/components/shell/Backdrop';
import { Grain } from '@/components/shell/Grain';
import { TopBar } from '@/components/shell/TopBar';
import { Window } from '@/components/shell/Window';
import { TasksView } from '@/components/tasks/TasksView';
import { Toast } from '@/components/ui/Toast';
import { useGlobalHotkeys } from '@/lib/hotkeys';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import { IDB_KEYS, idbGet } from '@/lib/sync/idb';
import {
  markLocalCacheSynced,
  readLocalCanvases,
  readLocalSettings,
  readLocalTasks,
} from '@/lib/sync/local-cache';
import { syncAllFromCloud } from '@/lib/sync/cloud-sync';
import { writeQueue } from '@/lib/sync/queue';
import type { CanvasMeta, InitialBootData, Task, ViewMode } from '@/lib/types';

interface ShellProps {
  initial: InitialBootData;
}

export function Shell({ initial }: ShellProps) {
  // Synchronous one-time store hydration with SSR-identical props (no localStorage during SSR/hydration)
  useState(() => {
    const isLocalBoot = Boolean(initial.bootFromLocalCache) && !initial.previewMode;
    const initialView: ViewMode = initial.settings.lastView ?? 'tasks';
    useTasksStore.getState().hydrate(initial.tasks, { persist: !isLocalBoot });
    useCanvasesStore
      .getState()
      .hydrate(initial.canvases, initial.settings.lastCanvasId, {
        persist: !isLocalBoot,
      });
    useSettingsStore.getState().hydrate(initial.settings, initial.userId);
    useUiStore.getState().initUi({
      view: initialView,
      userId: initial.userId,
      previewMode: initial.previewMode,
      hasBootedFromCache: isLocalBoot,
    });
    return true;
  });

  const initialSettingsRef = useRef(initial.settings);

  useGlobalHotkeys();

  const view = useUiStore((s) => s.view);
  const toast = useUiStore((s) => s.toast);
  const dismissToast = useUiStore((s) => s.dismissToast);

  // Boot URL sync, write queue setup, online/offline, tab visibility, system theme, and local cache fallback
  useEffect(() => {
    // Honor URL query (?v=agenda&c=<canvasId>) without reloading
    const params = new URLSearchParams(window.location.search);
    const vParam = params.get('v');
    const cParam = params.get('c');
    if (cParam) {
      useCanvasesStore.getState().setActiveCanvas(cParam);
    }
    if (vParam === 'agenda' || vParam === 'tasks') {
      useUiStore
        .getState()
        .setView(vParam, cParam ?? useCanvasesStore.getState().activeCanvasId);
    }

    // Configure persistent write queue
    writeQueue.setConfig({
      userId: initial.userId,
      previewMode: Boolean(initial.previewMode),
      callbacks: {
        onStatusChange: (status) => {
          useUiStore.getState().setSyncStatus(status);
          if (status === 'offline') {
            useUiStore.getState().setCanvasSaveState('offline');
          }
        },
        onClientError: (op) => {
          if (op.table === 'tasks') {
            void useTasksStore.getState().revertRow(op.rowId);
          }
          useUiStore.getState().showToast({
            message: "couldn't save that",
            durationMs: 4000,
          });
        },
        onCanvasSaved: (canvasId, updatedAt) => {
          useCanvasesStore.getState().markSnapshotClean(canvasId, updatedAt);
          useUiStore.getState().setCanvasSaveState('saved');
        },
      },
    });

    void writeQueue.hydrateFromIdb();
    void useCanvasesStore.getState().uploadDirtySnapshotsOnBoot();

    // Online / offline listeners
    const onOnline = () => writeQueue.handleOnline();
    const onOffline = () => writeQueue.handleOffline();
    if (!navigator.onLine) {
      useUiStore.getState().setSyncStatus('offline');
    }
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Pause ambient pulse when tab is hidden (spec B10-9)
    const onVisibility = () => {
      document.documentElement.classList.toggle(
        'tab-hidden',
        document.visibilityState === 'hidden'
      );
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Track OS color scheme for `auto` theme
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onSchemeChange = () => useSettingsStore.getState().syncSystemTheme();
    mq.addEventListener('change', onSchemeChange);

    if (!initial.previewMode) {
      if (!initial.bootFromLocalCache) {
        // Fresh SSR boot from Supabase -> mark cache cookie ready so reloads do ZERO Supabase reads
        markLocalCacheSynced();
      } else {
        // Zero-egress local cache boot: fill from localStorage (sync) -> IndexedDB -> /api/bootstrap ONLY if completely empty
        const localSettings = readLocalSettings();
        if (localSettings) {
          useSettingsStore
            .getState()
            .hydrate(
              { ...localSettings, ...initialSettingsRef.current },
              initial.userId
            );
        }
        const localTasks = readLocalTasks();
        if (localTasks) {
          useTasksStore.getState().hydrate(localTasks);
        }
        const localCanvases = readLocalCanvases();
        if (localCanvases) {
          useCanvasesStore
            .getState()
            .hydrate(localCanvases, initial.settings.lastCanvasId);
        }

        void (async () => {
          let hasCanvases = useCanvasesStore.getState().canvases.length > 0;
          let hasTasks = useTasksStore.getState().tasks.length > 0;

          if (!hasTasks) {
            const idbTasks = await idbGet<Task[]>(IDB_KEYS.tasks);
            if (idbTasks && idbTasks.length > 0) {
              useTasksStore.getState().hydrate(idbTasks);
              hasTasks = true;
            }
          }
          if (!hasCanvases) {
            const idbCanvases = await idbGet<CanvasMeta[]>(IDB_KEYS.canvases);
            if (idbCanvases && idbCanvases.length > 0) {
              useCanvasesStore
                .getState()
                .hydrate(idbCanvases, initial.settings.lastCanvasId);
              hasCanvases = true;
            }
          }

          // Only hit Supabase if browser storage was wiped while keeping cookies
          if (!hasCanvases) {
            await syncAllFromCloud({ fresh: false, silent: true });
          }
        })();
      }
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      mq.removeEventListener('change', onSchemeChange);
    };
  }, [
    initial.bootFromLocalCache,
    initial.previewMode,
    initial.settings.lastCanvasId,
    initial.userId,
  ]);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden">
      <Backdrop />
      <Grain />
      <TopBar />

      <main className="relative h-full w-full">
        <Window
          tasksContent={<TasksView />}
          agendaContent={<AgendaView />}
        />
      </main>

      <CapturePill />
      <CapturePanel />
      <Toast toast={toast} onDismiss={dismissToast} />

      {/* Quiet bottom-left tagline on desktop in tasks view (spec B11-1) */}
      {view === 'tasks' && (
        <p className="pointer-events-none fixed bottom-6 left-6 z-10 hidden text-[13px] leading-[18px] text-[var(--text-3)] select-none lg:block">
          the next step is already waiting.
        </p>
      )}
    </div>
  );
}
