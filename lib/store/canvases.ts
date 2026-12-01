'use client';

import { create } from 'zustand';
import {
  computeInsertPosition,
  hasTightGap,
  positionAtBottom,
  renumberItems,
} from '@/lib/position';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';
import {
  IDB_KEYS,
  idbDelete,
  idbGet,
  idbKeysWithPrefix,
  idbSet,
  type CachedCanvasSnapshot,
} from '@/lib/sync/idb';
import { writeQueue } from '@/lib/sync/queue';
import type { CanvasMeta } from '@/lib/types';

function sortCanvases(list: readonly CanvasMeta[]): CanvasMeta[] {
  return [...list].sort((a, b) => a.position - b.position);
}

interface CanvasesStore {
  canvases: CanvasMeta[];
  activeCanvasId: string | null;
  snapshots: Record<string, CachedCanvasSnapshot>;
  renamingCanvasId: string | null;

  hydrate: (canvases: CanvasMeta[], preferredActiveId?: string | null) => void;
  setActiveCanvas: (id: string) => void;
  setRenamingCanvasId: (id: string | null) => void;
  createCanvas: (initialName?: string, enterRename?: boolean) => CanvasMeta;
  renameCanvas: (id: string, name: string) => void;
  duplicateCanvas: (id: string) => Promise<CanvasMeta | null>;
  deleteCanvas: (id: string) => void;
  reorderCanvas: (activeId: string, targetIndex: number) => void;
  prefetchSnapshot: (id: string) => Promise<CachedCanvasSnapshot | null>;
  saveSnapshotLocal: (id: string, document: unknown, dirty?: boolean) => void;
  markSnapshotClean: (id: string, updatedAt: string) => void;
  checkRemoteUpdateOnFocus: (id: string) => Promise<boolean>;
  uploadDirtySnapshotsOnBoot: () => Promise<void>;
}

const inflightFetches = new Map<string, Promise<CachedCanvasSnapshot | null>>();

export const useCanvasesStore = create<CanvasesStore>((set, get) => ({
  canvases: [],
  activeCanvasId: null,
  snapshots: {},
  renamingCanvasId: null,

  hydrate: (rawCanvases, preferredActiveId) => {
    const sorted = sortCanvases(rawCanvases);
    const active =
      (preferredActiveId && sorted.some((c) => c.id === preferredActiveId)
        ? preferredActiveId
        : sorted[0]?.id) ?? null;

    set({ canvases: sorted, activeCanvasId: active });
    void idbSet(IDB_KEYS.canvases, sorted);
  },

  setActiveCanvas: (id) => {
    if (!get().canvases.some((c) => c.id === id)) return;
    set({ activeCanvasId: id });
    useSettingsStore.getState().setLastCanvasId(id);
    if (useUiStore.getState().view === 'agenda') {
      useUiStore.getState().setView('agenda', id);
    }
  },

  setRenamingCanvasId: (renamingCanvasId) => set({ renamingCanvasId }),

  createCanvas: (initialName = 'untitled', enterRename = true) => {
    const prev = get().canvases;
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const canvas: CanvasMeta = {
      id,
      name: initialName,
      position: positionAtBottom(prev),
      created_at: nowIso,
      updated_at: nowIso,
    };
    const next = sortCanvases([...prev, canvas]);
    set({
      canvases: next,
      activeCanvasId: id,
      renamingCanvasId: enterRename ? id : null,
      snapshots: {
        ...get().snapshots,
        [id]: { document: null, updated_at: nowIso, dirty: false },
      },
    });
    void idbSet(IDB_KEYS.canvases, next);
    useSettingsStore.getState().setLastCanvasId(id);
    if (useUiStore.getState().view === 'agenda') {
      useUiStore.getState().setView('agenda', id);
    }

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'canvases',
      kind: 'insert',
      rowId: id,
      payload: {
        id: canvas.id,
        name: canvas.name,
        position: canvas.position,
        snapshot: null,
      },
      createdAt: Date.now(),
    });

    return canvas;
  },

  renameCanvas: (id, rawName) => {
    const trimmed = rawName.trim().slice(0, 80);
    const name = trimmed || 'untitled';
    const prev = get().canvases;
    const existing = prev.find((c) => c.id === id);
    if (!existing) return;

    const nowIso = new Date().toISOString();
    const next = prev.map((c) =>
      c.id === id ? { ...c, name, updated_at: nowIso } : c
    );
    set({ canvases: next, renamingCanvasId: null });
    void idbSet(IDB_KEYS.canvases, next);

    if (existing.name !== name) {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'canvases',
        kind: 'update',
        rowId: id,
        payload: { name },
        createdAt: Date.now(),
      });
    }
  },

  duplicateCanvas: async (id) => {
    const prev = sortCanvases(get().canvases);
    const idx = prev.findIndex((c) => c.id === id);
    if (idx < 0) return null;

    const source = prev[idx];
    const sourceSnap = await get().prefetchSnapshot(id);
    const docCopy = sourceSnap?.document
      ? JSON.parse(JSON.stringify(sourceSnap.document))
      : null;

    const { position, needsRenumber } = computeInsertPosition(prev, idx + 1);
    const newId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const name = `${source.name} copy`.slice(0, 80);

    const duplicated: CanvasMeta = {
      id: newId,
      name,
      position,
      created_at: nowIso,
      updated_at: nowIso,
    };

    let next = sortCanvases([...prev, duplicated]);
    let renumbered: CanvasMeta[] | null = null;
    if (needsRenumber || hasTightGap(next)) {
      renumbered = renumberItems(next);
      next = renumbered;
    }

    const finalCanvas = next.find((c) => c.id === newId) ?? duplicated;

    set((state) => ({
      canvases: next,
      activeCanvasId: newId,
      snapshots: {
        ...state.snapshots,
        [newId]: { document: docCopy, updated_at: nowIso, dirty: false },
      },
    }));
    void idbSet(IDB_KEYS.canvases, next);
    void idbSet(IDB_KEYS.canvas(newId), {
      document: docCopy,
      updated_at: nowIso,
      dirty: false,
    });
    useSettingsStore.getState().setLastCanvasId(newId);

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'canvases',
      kind: 'insert',
      rowId: newId,
      payload: {
        id: finalCanvas.id,
        name: finalCanvas.name,
        position: finalCanvas.position,
        snapshot: docCopy,
      },
      createdAt: Date.now(),
    });

    if (renumbered) {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'canvases',
        kind: 'batch_positions',
        rowId: 'canvases:all',
        rows: renumbered.map((c) => ({ id: c.id, position: c.position })),
        createdAt: Date.now(),
      });
    }

    return finalCanvas;
  },

  deleteCanvas: (id) => {
    const prev = sortCanvases(get().canvases);
    const remaining = prev.filter((c) => c.id !== id);
    const wasActive = get().activeCanvasId === id;

    writeQueue.enqueue({
      opId: crypto.randomUUID(),
      table: 'canvases',
      kind: 'delete',
      rowId: id,
      createdAt: Date.now(),
    });
    void idbDelete(IDB_KEYS.canvas(id));

    if (remaining.length === 0) {
      set({ canvases: [], activeCanvasId: null });
      get().createCanvas('this week', false);
      return;
    }

    const nextActive = wasActive ? remaining[0].id : get().activeCanvasId;
    set((state) => {
      const nextSnaps = { ...state.snapshots };
      delete nextSnaps[id];
      return {
        canvases: remaining,
        activeCanvasId: nextActive,
        snapshots: nextSnaps,
      };
    });
    void idbSet(IDB_KEYS.canvases, remaining);
    if (wasActive && nextActive) {
      useSettingsStore.getState().setLastCanvasId(nextActive);
    }
  },

  reorderCanvas: (activeId, targetIndex) => {
    const prev = sortCanvases(get().canvases);
    const moving = prev.find((c) => c.id === activeId);
    if (!moving) return;

    const others = prev.filter((c) => c.id !== activeId);
    const { position, needsRenumber } = computeInsertPosition(others, targetIndex);
    let next = sortCanvases(
      prev.map((c) => (c.id === activeId ? { ...c, position } : c))
    );

    let renumbered: CanvasMeta[] | null = null;
    if (needsRenumber || hasTightGap(next)) {
      renumbered = renumberItems(next);
      next = renumbered;
    }

    set({ canvases: next });
    void idbSet(IDB_KEYS.canvases, next);

    if (renumbered) {
      writeQueue.enqueue({
        opId: crypto.randomUUID(),
        table: 'canvases',
        kind: 'batch_positions',
        rowId: 'canvases:all',
        rows: renumbered.map((c) => ({ id: c.id, position: c.position })),
        createdAt: Date.now(),
      });
    } else {
      const updated = next.find((c) => c.id === activeId);
      if (updated) {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'canvases',
          kind: 'update',
          rowId: activeId,
          payload: { position: updated.position },
          createdAt: Date.now(),
        });
      }
    }
  },

  prefetchSnapshot: async (id) => {
    const mem = get().snapshots[id];
    if (mem) return mem;

    const inflight = inflightFetches.get(id);
    if (inflight) return inflight;

    const promise = (async (): Promise<CachedCanvasSnapshot | null> => {
      // Check IndexedDB first
      const cached = await idbGet<CachedCanvasSnapshot>(IDB_KEYS.canvas(id));
      if (cached) {
        set((state) => ({
          snapshots: { ...state.snapshots, [id]: cached },
        }));
        if (cached.dirty || useUiStore.getState().previewMode) {
          return cached;
        }
      }

      if (useUiStore.getState().previewMode) {
        const empty: CachedCanvasSnapshot = cached ?? {
          document: null,
          updated_at: new Date().toISOString(),
          dirty: false,
        };
        set((state) => ({
          snapshots: { ...state.snapshots, [id]: empty },
        }));
        return empty;
      }

      try {
        const res = await fetch(
          `/api/boards/${encodeURIComponent(id)}/records`
        );
        if (!res.ok) {
          return cached ?? null;
        }
        const body = (await res.json()) as {
          snapshot?: unknown;
          updated_at?: string | null;
          localOnly?: boolean;
        };

        if (body.localOnly || !body.snapshot) {
          return cached ?? null;
        }

        const remote: CachedCanvasSnapshot = {
          document: body.snapshot,
          updated_at: body.updated_at ?? new Date().toISOString(),
          dirty: false,
        };

        // Last-write-wins by updated_at
        if (cached && cached.updated_at > remote.updated_at && cached.dirty) {
          return cached;
        }

        set((state) => ({
          snapshots: { ...state.snapshots, [id]: remote },
        }));
        void idbSet(IDB_KEYS.canvas(id), remote);
        return remote;
      } catch {
        return cached ?? null;
      }
    })().finally(() => {
      inflightFetches.delete(id);
    });

    inflightFetches.set(id, promise);
    return promise;
  },

  saveSnapshotLocal: (id, document, dirty = true) => {
    const entry: CachedCanvasSnapshot = {
      document,
      updated_at: new Date().toISOString(),
      dirty,
    };
    set((state) => ({
      snapshots: { ...state.snapshots, [id]: entry },
    }));
    void idbSet(IDB_KEYS.canvas(id), entry);
  },

  markSnapshotClean: (id, updatedAt) => {
    const current = get().snapshots[id];
    if (!current) return;
    const clean: CachedCanvasSnapshot = {
      ...current,
      updated_at: updatedAt,
      dirty: false,
    };
    set((state) => ({
      snapshots: { ...state.snapshots, [id]: clean },
      canvases: state.canvases.map((c) =>
        c.id === id ? { ...c, updated_at: updatedAt } : c
      ),
    }));
    void idbSet(IDB_KEYS.canvas(id), clean);
  },

  checkRemoteUpdateOnFocus: async (id) => {
    if (useUiStore.getState().previewMode) return false;
    const local = get().snapshots[id];
    if (local?.dirty) return false;

    try {
      const res = await fetch(
        `/api/boards/${encodeURIComponent(id)}/records`
      );
      if (!res.ok) return false;
      const body = (await res.json()) as {
        snapshot?: unknown;
        updated_at?: string | null;
        localOnly?: boolean;
      };

      if (body.localOnly || !body.snapshot) return false;
      if (!local || (body.updated_at && body.updated_at > local.updated_at)) {
        const updated: CachedCanvasSnapshot = {
          document: body.snapshot,
          updated_at: body.updated_at ?? new Date().toISOString(),
          dirty: false,
        };
        set((state) => ({
          snapshots: { ...state.snapshots, [id]: updated },
          canvases: state.canvases.map((c) =>
            c.id === id ? { ...c, updated_at: updated.updated_at } : c
          ),
        }));
        void idbSet(IDB_KEYS.canvas(id), updated);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  uploadDirtySnapshotsOnBoot: async () => {
    if (useUiStore.getState().previewMode) return;
    const keys = await idbKeysWithPrefix('canvas:');
    for (const key of keys) {
      const id = key.slice('canvas:'.length);
      const cached = await idbGet<CachedCanvasSnapshot>(key);
      if (cached && cached.dirty && cached.document) {
        set((state) => ({
          snapshots: { ...state.snapshots, [id]: cached },
        }));
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'board_records',
          kind: 'diff',
          rowId: id,
          payload: { snapshot: cached.document },
          createdAt: Date.now(),
        });
      }
    }
  },
}));
