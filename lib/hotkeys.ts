'use client';

import { useEffect, useRef } from 'react';
import { getCanvasSlug } from '@/lib/slug';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useTasksStore } from '@/lib/store/tasks';
import { useUiStore } from '@/lib/store/ui';
import { getFlatOrderedVisibleTaskIds } from '@/lib/tasks-logic';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.closest('[contenteditable="true"]')) return true;
  return false;
}

/**
 * Global keyboard shortcuts matching spec A7 & A8 verbatim.
 */
export function useGlobalHotkeys() {
  const gPendingRef = useRef<number | null>(null);

  useEffect(() => {
    function clearGChord() {
      if (gPendingRef.current !== null) {
        window.clearTimeout(gPendingRef.current);
        gPendingRef.current = null;
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      const ui = useUiStore.getState();
      const tasksStore = useTasksStore.getState();
      const settingsStore = useSettingsStore.getState();
      const canvasesStore = useCanvasesStore.getState();
      const key = e.key;
      const lower = key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;

      // ⌘K / ctrl+K always opens or toggles capture
      if (mod && lower === 'k') {
        e.preventDefault();
        if (ui.captureOpen) {
          ui.closeCapture();
        } else {
          ui.openCapture();
        }
        return;
      }

      // Escape closes overlays or clears focus
      if (key === 'Escape') {
        if (ui.captureOpen) {
          e.preventDefault();
          ui.closeCapture();
          return;
        }
        if (ui.settingsOpen) {
          e.preventDefault();
          ui.setSettingsOpen(false);
          return;
        }
        if (ui.mobileSidebarOpen) {
          e.preventDefault();
          ui.setMobileSidebarOpen(false);
          return;
        }
        if (ui.editingTaskId) {
          e.preventDefault();
          ui.setEditingTaskId(null);
          return;
        }
        if (ui.focusedTaskId) {
          ui.setFocusedTaskId(null);
        }
        return;
      }

      // Do not intercept while capture panel is open or typing in an input
      if (ui.captureOpen || ui.editingTaskId || isEditableTarget(e.target)) {
        return;
      }

      // Undo / Redo in todo view (flow & agenda handle their own undo stacks)
      if (mod && lower === 'z' && ui.view === 'tasks' && ui.tasksTab === 'todo') {
        e.preventDefault();
        if (e.shiftKey) {
          tasksStore.redo();
        } else {
          tasksStore.undo();
        }
        return;
      }

      if (mod) return;

      const agendaSlug = getCanvasSlug(
        canvasesStore.activeCanvasId,
        canvasesStore.canvases
      );

      // Two-key chord: g then t (todo) / g then f (flow) / g then a (agenda)
      if (gPendingRef.current !== null) {
        clearGChord();
        if (lower === 't') {
          e.preventDefault();
          ui.setTasksTab('todo');
          settingsStore.setLastView('tasks');
          return;
        }
        if (lower === 'f') {
          e.preventDefault();
          ui.setTasksTab('flow');
          settingsStore.setLastView('tasks');
          return;
        }
        if (lower === 'a') {
          e.preventDefault();
          ui.setView('agenda', agendaSlug);
          settingsStore.setLastView('agenda');
          return;
        }
      }

      if (lower === 'g' && !e.altKey && !e.shiftKey) {
        gPendingRef.current = window.setTimeout(() => {
          gPendingRef.current = null;
        }, 650);
        return;
      }

      // Direct view switches: 1 -> tasks, 2 -> agenda
      if (key === '1' && !e.altKey && !e.shiftKey) {
        if (ui.view !== 'tasks') {
          e.preventDefault();
          ui.setView('tasks');
          settingsStore.setLastView('tasks');
        }
        return;
      }
      if (key === '2' && !e.altKey && !e.shiftKey) {
        if (ui.view !== 'agenda') {
          e.preventDefault();
          ui.setView('agenda', agendaSlug);
          settingsStore.setLastView('agenda');
        }
        return;
      }

      // Agenda-specific shortcut: [ toggles sidebar
      if (ui.view === 'agenda') {
        if (key === '[') {
          e.preventDefault();
          settingsStore.setSidebarCollapsed(!settingsStore.settings.sidebarCollapsed);
          return;
        }
        if (key === '/') {
          e.preventDefault();
          ui.openCapture();
        }
        return;
      }

      // Flow tab does not consume todo-list navigation keys
      if (ui.tasksTab === 'flow') {
        if (key === '/') {
          e.preventDefault();
          ui.openCapture();
        }
        return;
      }

      // Todo view shortcuts
      if (key === '/' || lower === 'c') {
        e.preventDefault();
        ui.openCapture();
        return;
      }

      const { visibleIds } = getFlatOrderedVisibleTaskIds(tasksStore.tasks);

      // Alt+Up / Alt+Down: reorder focused row within group
      if (e.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
        if (!ui.focusedTaskId) return;
        e.preventDefault();
        tasksStore.nudgeTask(ui.focusedTaskId, key === 'ArrowUp' ? -1 : 1);
        return;
      }

      // j / k / ArrowDown / ArrowUp: move focus
      if (lower === 'j' || key === 'ArrowDown') {
        if (visibleIds.length === 0) return;
        e.preventDefault();
        if (!ui.focusedTaskId) {
          ui.setFocusedTaskId(visibleIds[0]);
        } else {
          const idx = visibleIds.indexOf(ui.focusedTaskId);
          const next = visibleIds[Math.min(visibleIds.length - 1, idx + 1)] ?? visibleIds[0];
          ui.setFocusedTaskId(next);
        }
        return;
      }

      if (lower === 'k' || key === 'ArrowUp') {
        if (visibleIds.length === 0) return;
        e.preventDefault();
        if (!ui.focusedTaskId) {
          ui.setFocusedTaskId(visibleIds[visibleIds.length - 1]);
        } else {
          const idx = visibleIds.indexOf(ui.focusedTaskId);
          const prev = visibleIds[Math.max(0, idx - 1)] ?? visibleIds[0];
          ui.setFocusedTaskId(prev);
        }
        return;
      }

      // Actions on focused task
      const focusedId = ui.focusedTaskId;
      if (!focusedId) return;

      if (key === ' ') {
        e.preventDefault();
        tasksStore.completeTask(focusedId);
        return;
      }

      if (lower === 'e' || key === 'Enter') {
        e.preventDefault();
        ui.setEditingTaskId(focusedId);
        return;
      }

      if (lower === 's') {
        e.preventDefault();
        tasksStore.cycleTaskStatus(focusedId);
        return;
      }

      if (key === 'Backspace' || key === 'Delete') {
        e.preventDefault();
        const idx = visibleIds.indexOf(focusedId);
        tasksStore.deleteTask(focusedId);
        const remaining = visibleIds.filter((id) => id !== focusedId);
        ui.setFocusedTaskId(remaining[Math.min(idx, remaining.length - 1)] ?? null);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearGChord();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
