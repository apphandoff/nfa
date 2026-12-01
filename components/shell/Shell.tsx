'use client';

import { useEffect, useState } from 'react';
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
import { writeQueue } from '@/lib/sync/queue';
import type { CanvasMeta, InitialBootData, Task, ViewMode } from '@/lib/types';

interface ShellProps {
  initial: InitialBootData;
}

export function Shell({ initial }: ShellProps) {
  // Synchronous one-time store hydration via lazy useState initializer
  useState(() => {
    const initialView: ViewMode = initial.settings.lastView ?? 'tasks';
    useTasksStore.getState().hydrate(initial.tasks);
    useCanvasesStore
      .getState()
      .hydrate(initial.canvases, initial.settings.lastCanvasId);
    useSettingsStore.getState().hydrate(initial.settings, initial.userId);
    useUiStore.getState().initUi({
      view: initialView,
      userId: initial.userId,
      previewMode: initial.previewMode,
      hasBootedFromCache: false,
    });
    return true;
  });

  useGlobalHotkeys();

  const view = useUiStore((s) => s.view);
  const toast = useUiStore((s) => s.toast);
  const dismissToast = useUiStore((s) => s.dismissToast);

  // Boot URL sync, write queue setup, online/offline, tab visibility, system theme, and realtime tasks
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

    // Hydrate from IndexedDB if server booted empty (e.g. offline or before SQL migration is run)
    if (!initial.previewMode) {
      void (async () => {
        if (initial.tasks.length === 0) {
          const cachedTasks = await idbGet<Task[]>(IDB_KEYS.tasks);
          if (cachedTasks && cachedTasks.length > 0 && useTasksStore.getState().tasks.length === 0) {
            useTasksStore.getState().hydrate(cachedTasks);
          }
        }
        const cachedCanvases = await idbGet<CanvasMeta[]>(IDB_KEYS.canvases);
        if (
          cachedCanvases &&
          cachedCanvases.length > initial.canvases.length
        ) {
          useCanvasesStore
            .getState()
            .hydrate(cachedCanvases, initial.settings.lastCanvasId);
        }
      })();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      mq.removeEventListener('change', onSchemeChange);
    };
  }, [initial.canvases.length, initial.previewMode, initial.settings.lastCanvasId, initial.tasks.length, initial.userId]);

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
