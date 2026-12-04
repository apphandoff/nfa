'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AgendaView } from '@/components/agenda/AgendaView';
import { CapturePanel } from '@/components/capture/CapturePanel';
import { CapturePill } from '@/components/capture/CapturePill';
import { FlowView } from '@/components/flow/FlowView';
import { Backdrop } from '@/components/shell/Backdrop';
import { Grain } from '@/components/shell/Grain';
import { TopBar } from '@/components/shell/TopBar';
import { Window } from '@/components/shell/Window';
import { ArcPicker } from '@/components/tasks/ArcPicker';
import { TasksView } from '@/components/tasks/TasksView';
import { Toast } from '@/components/ui/Toast';
import { useGlobalHotkeys } from '@/lib/hotkeys';
import { ease } from '@/lib/motion';
import { findCanvasBySlug, getCanvasSlug } from '@/lib/slug';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import { syncAllFromCloud } from '@/lib/sync/cloud-sync';
import { IDB_KEYS, idbGet } from '@/lib/sync/idb';
import {
  markLocalCacheSynced,
  readLocalCanvases,
  readLocalSettings,
  readLocalTasks,
} from '@/lib/sync/local-cache';
import { writeQueue } from '@/lib/sync/queue';
import type {
  CanvasMeta,
  InitialBootData,
  Task,
  TasksSubView,
  ViewMode,
} from '@/lib/types';

interface ShellProps {
  initial: InitialBootData;
}

const TASKS_ARC_OPTIONS = [
  { value: 'todo', label: 'todo' },
  { value: 'flow', label: 'flow' },
] as const;

export function Shell({ initial }: ShellProps) {
  // Synchronous one-time store hydration with SSR-identical props
  useState(() => {
    const isLocalBoot = Boolean(initial.bootFromLocalCache) && !initial.previewMode;
    const initialView: ViewMode =
      initial.initialRouteView ?? initial.settings.lastView ?? 'tasks';
    const initialTasksTab: TasksSubView = initial.initialTasksTab ?? 'todo';
    useTasksStore.getState().hydrate(initial.tasks, { persist: !isLocalBoot });
    useCanvasesStore
      .getState()
      .hydrate(initial.canvases, initial.settings.lastCanvasId, {
        persist: !isLocalBoot,
      });
    useSettingsStore.getState().hydrate(initial.settings, initial.userId);
    useUiStore.getState().initUi({
      view: initialView,
      tasksTab: initialTasksTab,
      flowSlug: initial.initialFlowSlug ?? null,
      userId: initial.userId,
      previewMode: initial.previewMode,
      hasBootedFromCache: isLocalBoot,
    });
    return true;
  });

  const initialSettingsRef = useRef(initial.settings);
  const reduced = useReducedMotion();

  useGlobalHotkeys();

  const view = useUiStore((s) => s.view);
  const tasksTab = useUiStore((s) => s.tasksTab);
  const setTasksTab = useUiStore((s) => s.setTasksTab);
  const toast = useUiStore((s) => s.toast);
  const dismissToast = useUiStore((s) => s.dismissToast);

  // Boot URL sync, write queue setup, online/offline, tab visibility, system theme, and local cache fallback
  useEffect(() => {
    const initialView: ViewMode =
      initial.initialRouteView ?? initial.settings.lastView ?? 'tasks';
    const initialTasksTab: TasksSubView = initial.initialTasksTab ?? 'todo';
    const curUi = useUiStore.getState();
    if (
      curUi.view !== initialView ||
      curUi.tasksTab !== initialTasksTab ||
      curUi.flowSlug !== (initial.initialFlowSlug ?? null)
    ) {
      curUi.initUi({
        view: initialView,
        tasksTab: initialTasksTab,
        flowSlug: initial.initialFlowSlug ?? null,
        userId: initial.userId,
        previewMode: initial.previewMode,
        hasBootedFromCache: Boolean(initial.bootFromLocalCache) && !initial.previewMode,
      });
    }

    // Support legacy ?v=agenda&c=<id> bookmarks while immediately rewriting to clean paths
    const params = new URLSearchParams(window.location.search);
    const legacyV = params.get('v');
    const legacyC = params.get('c');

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

    // Pause ambient pulse when tab is hidden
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

    const resolveCanvasAndSyncPath = () => {
      const canvases = useCanvasesStore.getState().canvases;
      const slugTarget = initial.initialCanvasSlug ?? legacyC;
      if (slugTarget && canvases.length > 0) {
        const matched = findCanvasBySlug(slugTarget, canvases);
        if (matched) {
          useCanvasesStore.getState().setActiveCanvas(matched.id);
        }
      }
      const ui = useUiStore.getState();
      const targetView: ViewMode =
        legacyV === 'agenda' ? 'agenda' : ui.view;
      if (legacyV === 'agenda' && ui.view !== 'agenda') {
        const activeId = useCanvasesStore.getState().activeCanvasId;
        ui.setView('agenda', getCanvasSlug(activeId, canvases));
      } else {
        const activeId = useCanvasesStore.getState().activeCanvasId;
        ui.syncCleanPath(targetView, {
          tasksTab: ui.tasksTab,
          canvasSlug:
            targetView === 'agenda'
              ? initial.initialCanvasSlug ?? getCanvasSlug(activeId, canvases)
              : null,
        });
      }
    };

    if (!initial.previewMode) {
      if (!initial.bootFromLocalCache) {
        markLocalCacheSynced();
        resolveCanvasAndSyncPath();
      } else {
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
          const slugMatch = initial.initialCanvasSlug
            ? findCanvasBySlug(initial.initialCanvasSlug, localCanvases)
            : null;
          useCanvasesStore
            .getState()
            .hydrate(
              localCanvases,
              slugMatch?.id ?? initial.settings.lastCanvasId
            );
        }
        resolveCanvasAndSyncPath();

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
              const slugMatch = initial.initialCanvasSlug
                ? findCanvasBySlug(initial.initialCanvasSlug, idbCanvases)
                : null;
              useCanvasesStore
                .getState()
                .hydrate(
                  idbCanvases,
                  slugMatch?.id ?? initial.settings.lastCanvasId
                );
              hasCanvases = true;
            }
          }

          if (!hasCanvases) {
            await syncAllFromCloud({ fresh: false, silent: true });
          }
          resolveCanvasAndSyncPath();
        })();
      }
    } else {
      resolveCanvasAndSyncPath();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      mq.removeEventListener('change', onSchemeChange);
    };
  }, [
    initial.bootFromLocalCache,
    initial.initialCanvasSlug,
    initial.initialFlowSlug,
    initial.initialRouteView,
    initial.initialTasksTab,
    initial.previewMode,
    initial.settings.lastCanvasId,
    initial.settings.lastView,
    initial.userId,
  ]);

  function handleTasksSubViewChange(next: string) {
    if (next === 'todo' || next === 'flow') {
      setTasksTab(next);
    }
  }

  const isTasks = view === 'tasks';
  const isTodo = isTasks && tasksTab === 'todo';

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden">
      <Backdrop />
      <Grain />
      <TopBar />

      {/* Left curved ArcPicker switching between `todo` (/todo) and `flow` (/flow) */}
      <AnimatePresence>
        {isTasks && (
          <>
            {/* Desktop vertical ArcPicker on the left of the Tasks stage */}
            <motion.nav
              key="tasks-arc-desktop"
              aria-label="tasks mode picker"
              data-testid="tasks-arc-picker-desktop"
              initial={reduced ? { opacity: 0 } : { opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, x: -16 }}
              transition={{ duration: 0.24, ease: ease.out }}
              className="fixed top-1/2 left-3 z-20 hidden w-[122px] -translate-y-1/2 lg:block"
            >
              <ArcPicker
                aria-label="switch between todo and flow"
                options={TASKS_ARC_OPTIONS}
                value={tasksTab}
                onValueChange={handleTasksSubViewChange}
                side="right"
                radius={210}
                itemHeight={46}
                visibleCount={3}
              />
            </motion.nav>

            {/* Mobile & Tablet compact picker centered above the Tasks/Flow card */}
            <motion.nav
              key="tasks-arc-compact"
              aria-label="tasks mode picker"
              data-testid="tasks-arc-picker-compact"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: ease.out }}
              className="fixed top-[76px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--glass-edge)] bg-[var(--glass)] p-1 backdrop-blur-xl sm:top-[92px] lg:hidden"
            >
              {TASKS_ARC_OPTIONS.map((opt) => {
                const active = tasksTab === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleTasksSubViewChange(opt.value)}
                    className={`font-display cursor-pointer rounded-full px-4 py-1 text-[16px] leading-none font-medium transition-colors ${
                      active
                        ? 'bg-[var(--island)] text-[var(--on-island)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </motion.nav>
          </>
        )}
      </AnimatePresence>

      <main className="relative h-full w-full">
        <Window
          tasksContent={<TasksView />}
          flowContent={<FlowView />}
          agendaContent={<AgendaView />}
        />
      </main>

      {/* Bottom capture pill stays visible on Todo & Agenda (Flow owns bottom center for its block creator dock; ⌘K still works everywhere) */}
      {!(isTasks && tasksTab === 'flow') && <CapturePill />}
      <CapturePanel />
      <Toast toast={toast} onDismiss={dismissToast} />

      {/* Quiet bottom-left tagline on desktop in todo view */}
      {isTodo && (
        <p className="pointer-events-none fixed bottom-6 left-6 z-10 hidden text-[13px] leading-[18px] text-[var(--text-3)] select-none lg:block">
          the next step is already waiting.
        </p>
      )}
    </div>
  );
}
