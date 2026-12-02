'use client';

import { create } from 'zustand';
import {
  computeInsertPosition,
  hasTightGap,
  positionAtBottom,
  positionAtTop,
  renumberItems,
} from '@/lib/position';
import { useUiStore } from '@/lib/store/ui';
import { IDB_KEYS, idbSet } from '@/lib/sync/idb';
import { writeLocalTasks } from '@/lib/sync/local-cache';
import { writeQueue } from '@/lib/sync/queue';
import { cycleStatus, sortByPositionAsc } from '@/lib/tasks-logic';
import type { Task, TaskMode, TaskStatus } from '@/lib/types';

interface HistoryEntry {
  before: Task[];
  after: Task[];
  syncDiff: (target: 'before' | 'after') => void;
}

interface PendingDelete {
  task: Task;
  timer: number;
}

interface TasksStore {
  tasks: Task[];
  doneLimit: number;
  hasMoreRemoteDone: boolean;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  lastCompletedAt: number;

  hydrate: (tasks: Task[], options?: { persist?: boolean }) => void;
  addTask: (title: string, status: TaskStatus, atTop?: boolean) => Task | null;
  completeTask: (id: string) => void;
  uncompleteTask: (id: string) => void;
  updateTitle: (id: string, title: string) => void;
  setTaskMode: (id: string, mode: TaskMode | null) => void;
  cycleTaskMode: (id: string) => void;
  changeStatus: (id: string, status: TaskStatus, targetIndex?: number) => void;
  cycleTaskStatus: (id: string) => void;
  reorderTask: (
    id: string,
    targetStatus: TaskStatus,
    targetIndex: number
  ) => void;
  nudgeTask: (id: string, direction: -1 | 1) => void;
  deleteTask: (id: string) => void;
  undo: () => void;
  redo: () => void;
  showMoreDone: () => Promise<void>;
  applyRealtimeEvent: (
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRow: Task | null,
    oldRow: Partial<Task> | null
  ) => void;
  revertRow: (rowId: string) => Promise<void>;
}

const pendingDeletes = new Map<string, PendingDelete>();

function persistTasksCache(tasks: Task[]) {
  writeLocalTasks(tasks);
  void idbSet(IDB_KEYS.tasks, tasks);
}

function haptic(ms = 8) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore unsupported vibrate
    }
  }
}

export const useTasksStore = create<TasksStore>((set, get) => ({
  tasks: [],
  doneLimit: 20,
  hasMoreRemoteDone: true,
  undoStack: [],
  redoStack: [],
  lastCompletedAt: 0,

  hydrate: (tasks, options) => {
    set({
      tasks,
      hasMoreRemoteDone: tasks.filter((t) => t.completed_at !== null).length >= 30,
    });
    if (options?.persist !== false) {
      persistTasksCache(tasks);
    }
  },

  addTask: (rawTitle, status, atTop = false) => {
    const title = rawTitle.trim().slice(0, 500);
    if (!title) return null;

    const prevTasks = get().tasks;
    const openInGroup = sortByPositionAsc(
      prevTasks.filter((t) => t.completed_at === null && t.status === status)
    );

    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();
    let position: number;
    let needsRenumber = false;

    if (atTop) {
      const res = positionAtTop(openInGroup);
      position = res.position;
      needsRenumber = res.needsRenumber;
    } else {
      position = positionAtBottom(openInGroup);
    }

    const newTask: Task = {
      id,
      title,
      status,
      position,
      mode: null,
      completed_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    let nextTasks = [...prevTasks, newTask];
    let renumbered: Task[] | null = null;

    if (needsRenumber) {
      const ordered = sortByPositionAsc(
        nextTasks.filter((t) => t.completed_at === null && t.status === status)
      );
      renumbered = renumberItems(ordered);
      const map = new Map(renumbered.map((r) => [r.id, r]));
      nextTasks = nextTasks.map((t) => map.get(t.id) ?? t);
    }

    const insertedTask = nextTasks.find((t) => t.id === id) ?? newTask;

    const entry: HistoryEntry = {
      before: prevTasks,
      after: nextTasks,
      syncDiff: (target) => {
        if (target === 'before') {
          writeQueue.enqueue({
            opId: crypto.randomUUID(),
            table: 'tasks',
            kind: 'delete',
            rowId: id,
            createdAt: Date.now(),
          });
        } else {
          writeQueue.enqueue({
            opId: crypto.randomUUID(),
            table: 'tasks',
            kind: 'insert',
            rowId: id,
            payload: {
              id: insertedTask.id,
              title: insertedTask.title,
              status: insertedTask.status,
              position: insertedTask.position,
              completed_at: null,
            },
            createdAt: Date.now(),
          });
        }
      },
    };

    set((state) => ({
      tasks: nextTasks,
      undoStack: [...state.undoStack.slice(-29), entry],
      redoStack: [],
    }));
    persistTasksCache(nextTasks);

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'tasks',
      kind: 'insert',
      rowId: insertedTask.id,
      payload: {
        id: insertedTask.id,
        title: insertedTask.title,
        status: insertedTask.status,
        position: insertedTask.position,
        completed_at: null,
      },
      createdAt: Date.now(),
    });

    if (renumbered) {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'tasks',
        kind: 'batch_positions',
        rowId: `group:${status}`,
        rows: renumbered.map((r) => ({
          id: r.id,
          position: r.position,
          status: r.status,
        })),
        createdAt: Date.now(),
      });
    }

    useUiStore.getState().flashTaskHighlight(insertedTask.id);
    return insertedTask;
  },

  completeTask: (id) => {
    const prevTasks = get().tasks;
    const task = prevTasks.find((t) => t.id === id);
    if (!task || task.completed_at !== null) return;

    haptic(8);
    const completedAt = new Date().toISOString();
    const nextTasks = prevTasks.map((t) =>
      t.id === id ? { ...t, completed_at: completedAt, updated_at: completedAt } : t
    );

    const entry: HistoryEntry = {
      before: prevTasks,
      after: nextTasks,
      syncDiff: (target) => {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'tasks',
          kind: 'update',
          rowId: id,
          payload: { completed_at: target === 'before' ? null : completedAt },
          createdAt: Date.now(),
        });
      },
    };

    set((state) => ({
      tasks: nextTasks,
      lastCompletedAt: Date.now(),
      undoStack: [...state.undoStack.slice(-29), entry],
      redoStack: [],
    }));
    persistTasksCache(nextTasks);

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'tasks',
      kind: 'update',
      rowId: id,
      payload: { completed_at: completedAt },
      createdAt: Date.now(),
    });

    useUiStore.getState().showToast({
      message: 'done',
      actionLabel: 'undo',
      durationMs: 5000,
      onAction: () => {
        get().uncompleteTask(id);
      },
    });
  },

  uncompleteTask: (id) => {
    const prevTasks = get().tasks;
    const task = prevTasks.find((t) => t.id === id);
    if (!task || task.completed_at === null) return;

    const nowIso = new Date().toISOString();
    const nextTasks = prevTasks.map((t) =>
      t.id === id ? { ...t, completed_at: null, updated_at: nowIso } : t
    );

    const prevCompletedAt = task.completed_at;
    const entry: HistoryEntry = {
      before: prevTasks,
      after: nextTasks,
      syncDiff: (target) => {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'tasks',
          kind: 'update',
          rowId: id,
          payload: { completed_at: target === 'before' ? prevCompletedAt : null },
          createdAt: Date.now(),
        });
      },
    };

    set((state) => ({
      tasks: nextTasks,
      undoStack: [...state.undoStack.slice(-29), entry],
      redoStack: [],
    }));
    persistTasksCache(nextTasks);

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'tasks',
      kind: 'update',
      rowId: id,
      payload: { completed_at: null },
      createdAt: Date.now(),
    });
  },

  updateTitle: (id, rawTitle) => {
    const title = rawTitle.trim().slice(0, 500);
    const prevTasks = get().tasks;
    const task = prevTasks.find((t) => t.id === id);
    if (!task || !title || task.title === title) return;

    const prevTitle = task.title;
    const nowIso = new Date().toISOString();
    const nextTasks = prevTasks.map((t) =>
      t.id === id ? { ...t, title, updated_at: nowIso } : t
    );

    const entry: HistoryEntry = {
      before: prevTasks,
      after: nextTasks,
      syncDiff: (target) => {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'tasks',
          kind: 'update',
          rowId: id,
          payload: { title: target === 'before' ? prevTitle : title },
          createdAt: Date.now(),
        });
      },
    };

    set((state) => ({
      tasks: nextTasks,
      undoStack: [...state.undoStack.slice(-29), entry],
      redoStack: [],
    }));
    persistTasksCache(nextTasks);

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'tasks',
      kind: 'update',
      rowId: id,
      payload: { title },
      createdAt: Date.now(),
    });
  },

  setTaskMode: (id, mode) => {
    const prevTasks = get().tasks;
    const task = prevTasks.find((t) => t.id === id);
    if (!task || task.completed_at !== null) return;
    const prevMode = task.mode ?? null;
    if (prevMode === mode) return;

    const nowIso = new Date().toISOString();
    const nextTasks = prevTasks.map((t) =>
      t.id === id ? { ...t, mode, updated_at: nowIso } : t
    );

    const entry: HistoryEntry = {
      before: prevTasks,
      after: nextTasks,
      syncDiff: (target) => {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'tasks',
          kind: 'update',
          rowId: id,
          payload: { mode: target === 'before' ? prevMode : mode },
          createdAt: Date.now(),
        });
      },
    };

    set((state) => ({
      tasks: nextTasks,
      undoStack: [...state.undoStack.slice(-29), entry],
      redoStack: [],
    }));
    persistTasksCache(nextTasks);

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'tasks',
      kind: 'update',
      rowId: id,
      payload: { mode },
      createdAt: Date.now(),
    });
  },

  cycleTaskMode: (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task || task.completed_at !== null) return;
    const current = task.mode ?? null;
    const next: TaskMode | null =
      current === null ? 'working' : current === 'working' ? 'thinking' : null;
    get().setTaskMode(id, next);
  },

  changeStatus: (id, targetStatus, targetIndex) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    if (task.status === targetStatus && targetIndex === undefined) return;
    const openInTarget = get().tasks.filter(
      (t) => t.completed_at === null && t.status === targetStatus && t.id !== id
    );
    const idx = targetIndex ?? openInTarget.length;
    get().reorderTask(id, targetStatus, idx);
  },

  cycleTaskStatus: (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task || task.completed_at !== null) return;
    get().changeStatus(id, cycleStatus(task.status));
  },

  reorderTask: (id, targetStatus, targetIndex) => {
    const prevTasks = get().tasks;
    const moving = prevTasks.find((t) => t.id === id);
    if (!moving || moving.completed_at !== null) return;

    const targetList = sortByPositionAsc(
      prevTasks.filter(
        (t) =>
          t.completed_at === null &&
          t.status === targetStatus &&
          t.id !== id
      )
    );

    const { position, needsRenumber } = computeInsertPosition(
      targetList,
      targetIndex
    );

    const nowIso = new Date().toISOString();
    let nextTasks = prevTasks.map((t) =>
      t.id === id
        ? { ...t, status: targetStatus, position, updated_at: nowIso }
        : t
    );

    const updatedGroup = sortByPositionAsc(
      nextTasks.filter((t) => t.completed_at === null && t.status === targetStatus)
    );

    let renumbered: Task[] | null = null;
    if (needsRenumber || hasTightGap(updatedGroup)) {
      renumbered = renumberItems(updatedGroup);
      const map = new Map(renumbered.map((r) => [r.id, r]));
      nextTasks = nextTasks.map((t) => map.get(t.id) ?? t);
    }

    const updatedTask = nextTasks.find((t) => t.id === id);
    if (!updatedTask) return;

    const prevStatus = moving.status;
    const prevPosition = moving.position;

    const entry: HistoryEntry = {
      before: prevTasks,
      after: nextTasks,
      syncDiff: (target) => {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'tasks',
          kind: 'update',
          rowId: id,
          payload:
            target === 'before'
              ? { status: prevStatus, position: prevPosition }
              : { status: updatedTask.status, position: updatedTask.position },
          createdAt: Date.now(),
        });
      },
    };

    set((state) => ({
      tasks: nextTasks,
      undoStack: [...state.undoStack.slice(-29), entry],
      redoStack: [],
    }));
    persistTasksCache(nextTasks);

    if (renumbered) {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'tasks',
        kind: 'batch_positions',
        rowId: `group:${targetStatus}`,
        rows: renumbered.map((r) => ({
          id: r.id,
          position: r.position,
          status: r.status,
        })),
        createdAt: Date.now(),
      });
    } else {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'tasks',
        kind: 'update',
        rowId: id,
        payload: { status: updatedTask.status, position: updatedTask.position },
        createdAt: Date.now(),
      });
    }
  },

  nudgeTask: (id, direction) => {
    const tasks = get().tasks;
    const target = tasks.find((t) => t.id === id);
    if (!target || target.completed_at !== null) return;

    const group = sortByPositionAsc(
      tasks.filter(
        (t) => t.completed_at === null && t.status === target.status
      )
    );
    const currentIdx = group.findIndex((t) => t.id === id);
    if (currentIdx < 0) return;

    const nextIdx = Math.max(0, Math.min(group.length - 1, currentIdx + direction));
    if (nextIdx === currentIdx) return;

    get().reorderTask(id, target.status, nextIdx);
  },

  deleteTask: (id) => {
    const prevTasks = get().tasks;
    const task = prevTasks.find((t) => t.id === id);
    if (!task) return;

    const nextTasks = prevTasks.filter((t) => t.id !== id);
    set({ tasks: nextTasks });
    persistTasksCache(nextTasks);

    // Clear any existing pending timer for this id
    const existingPending = pendingDeletes.get(id);
    if (existingPending) {
      window.clearTimeout(existingPending.timer);
      pendingDeletes.delete(id);
    }

    // Soft undo (spec A7): hard-delete server row only after 5s toast expires
    const timer = window.setTimeout(() => {
      pendingDeletes.delete(id);
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'tasks',
        kind: 'delete',
        rowId: id,
        createdAt: Date.now(),
      });
    }, 5100);

    pendingDeletes.set(id, { task, timer });

    useUiStore.getState().showToast({
      message: 'deleted',
      actionLabel: 'undo',
      durationMs: 5000,
      onAction: () => {
        const pending = pendingDeletes.get(id);
        if (pending) {
          window.clearTimeout(pending.timer);
          pendingDeletes.delete(id);
        }
        set((state) => {
          if (state.tasks.some((t) => t.id === task.id)) return state;
          const restored = [...state.tasks, task];
          persistTasksCache(restored);
          return { tasks: restored };
        });
      },
    });
  },

  undo: () => {
    const stack = get().undoStack;
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    set((state) => ({
      tasks: entry.before,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack.slice(-29), entry],
    }));
    persistTasksCache(entry.before);
    entry.syncDiff('before');
  },

  redo: () => {
    const stack = get().redoStack;
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    set((state) => ({
      tasks: entry.after,
      redoStack: state.redoStack.slice(0, -1),
      undoStack: [...state.undoStack.slice(-29), entry],
    }));
    persistTasksCache(entry.after);
    entry.syncDiff('after');
  },

  showMoreDone: async () => {
    const currentLimit = get().doneLimit;
    const nextLimit = currentLimit + 20;
    set({ doneLimit: nextLimit });

    const { previewMode } = useUiStore.getState();
    if (previewMode || !get().hasMoreRemoteDone) return;

    const currentDone = get().tasks.filter((t) => t.completed_at !== null);
    if (currentDone.length >= nextLimit) return;

    try {
      const res = await fetch(
        `/api/tasks?doneOffset=${currentDone.length}&doneLimit=20`
      );
      if (!res.ok) return;
      const body = (await res.json()) as { tasks?: Task[] };
      const data = body.tasks ?? [];
      if (data.length < 20) {
        set({ hasMoreRemoteDone: false });
      }
      if (data.length > 0) {
        set((state) => {
          const existingIds = new Set(state.tasks.map((t) => t.id));
          const merged = [
            ...state.tasks,
            ...data.filter((t) => !existingIds.has(t.id)),
          ];
          persistTasksCache(merged);
          return { tasks: merged };
        });
      }
    } catch {
      // keep local list
    }
  },

  applyRealtimeEvent: (eventType, newRow, oldRow) => {
    const rowId = newRow?.id ?? oldRow?.id;
    if (!rowId) return;
    if (writeQueue.isRecentLocalEcho('tasks', rowId)) return;

    set((state) => {
      let next = state.tasks;
      if (eventType === 'INSERT' && newRow) {
        if (next.some((t) => t.id === newRow.id)) {
          next = next.map((t) => (t.id === newRow.id ? newRow : t));
        } else {
          next = [...next, newRow];
        }
      } else if (eventType === 'UPDATE' && newRow) {
        const exists = next.some((t) => t.id === newRow.id);
        next = exists
          ? next.map((t) => (t.id === newRow.id ? newRow : t))
          : [...next, newRow];
      } else if (eventType === 'DELETE') {
        next = next.filter((t) => t.id !== rowId);
      }
      persistTasksCache(next);
      return { tasks: next };
    });
  },

  revertRow: async (rowId) => {
    try {
      const res = await fetch(`/api/tasks?id=${encodeURIComponent(rowId)}`);
      if (!res.ok) return;
      const body = (await res.json()) as { task?: Task | null };
      const data = body.task ?? null;

      set((state) => {
        const next = data
          ? state.tasks.some((t) => t.id === rowId)
            ? state.tasks.map((t) => (t.id === rowId ? data : t))
            : [...state.tasks, data]
          : state.tasks.filter((t) => t.id !== rowId);
        persistTasksCache(next);
        return { tasks: next };
      });
    } catch {
      // ignore
    }
  },
}));
