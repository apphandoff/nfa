'use client';

/**
 * SINGLE SWAP FILE FOR THE INFINITE CANVAS ENGINE.
 *
 * Right now this mounts our custom tldraw-compatible CanvasRenderer + CanvasStylePanel +
 * CanvasToolbar backed by `lib/canvas/records-adapter.ts` (exact tldraw record shape).
 *
 * When a tldraw license key is added later, only this file needs to be swapped to mount
 * `<Tldraw>` using `loadSnapshot()` / `getSnapshot()` against the exact same Supabase
 * `boards` + `board_records` + `board-assets` data — zero DB schema or API changes needed.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasRenderer } from '@/components/agenda/CanvasRenderer';
import { CanvasStylePanel } from '@/components/agenda/CanvasStylePanel';
import { CanvasToolbar } from '@/components/agenda/CanvasToolbar';
import {
  getPageShapesInOrder,
  screenToWorld,
  type CameraState,
} from '@/lib/canvas/geometry';
import {
  diffRecordMaps,
  toRecords,
  type RecordDiff,
} from '@/lib/canvas/records-adapter';
import { useCanvasStore } from '@/lib/canvas/store';
import type { TLRecord, TLVec } from '@/lib/canvas/tldraw-types';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useUiStore } from '@/lib/store/ui';
import { writeQueue } from '@/lib/sync/queue';

const CAMERA_KEY_PREFIX = 'nfa-camera:';
const IDB_DEBOUNCE_MS = 300;
const SUPABASE_DEBOUNCE_MS = 1000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function readSavedCamera(canvasId: string): CameraState | undefined {
  try {
    const raw = localStorage.getItem(`${CAMERA_KEY_PREFIX}${canvasId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<CameraState>;
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      typeof parsed.z === 'number'
    ) {
      return { x: parsed.x, y: parsed.y, z: parsed.z };
    }
  } catch {
    // ignore storage errors
  }
  return undefined;
}

function saveCamera(canvasId: string, camera: CameraState) {
  try {
    localStorage.setItem(`${CAMERA_KEY_PREFIX}${canvasId}`, JSON.stringify(camera));
  } catch {
    // ignore storage errors
  }
}

function readImageDimensions(file: File): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 320;
      const h = img.naturalHeight || 240;
      URL.revokeObjectURL(url);
      resolve({ w, h });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ w: 320, h: 240 });
    };
    img.src = url;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export default function CanvasAdapter() {
  const activeCanvasId = useCanvasesStore((s) => s.activeCanvasId);
  const prefetchSnapshot = useCanvasesStore((s) => s.prefetchSnapshot);
  const saveSnapshotLocal = useCanvasesStore((s) => s.saveSnapshotLocal);
  const checkRemoteUpdateOnFocus = useCanvasesStore((s) => s.checkRemoteUpdateOnFocus);
  const view = useUiStore((s) => s.view);
  const previewMode = useUiStore((s) => s.previewMode);
  const showToast = useUiStore((s) => s.showToast);

  const records = useCanvasStore((s) => s.records);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const camera = useCanvasStore((s) => s.camera);
  const docVersion = useCanvasStore((s) => s.docVersion);

  const [viewportSize, setViewportSize] = useState({ w: 1280, h: 800 });

  const loadedCanvasIdRef = useRef<string | null>(null);
  const lastSyncedRecordsRef = useRef<Record<string, TLRecord>>({});
  const dirtyRef = useRef(false);
  const idbTimerRef = useRef<number | null>(null);
  const remoteTimerRef = useRef<number | null>(null);

  const flushPendingChanges = useCallback(
    (targetCanvasId?: string | null) => {
      const canvasId = targetCanvasId ?? loadedCanvasIdRef.current;
      if (!canvasId || !dirtyRef.current) return;

      if (idbTimerRef.current !== null) {
        window.clearTimeout(idbTimerRef.current);
        idbTimerRef.current = null;
      }
      if (remoteTimerRef.current !== null) {
        window.clearTimeout(remoteTimerRef.current);
        remoteTimerRef.current = null;
      }

      const state = useCanvasStore.getState();
      if (state.boardId !== canvasId) return;

      const snapshot = toRecords({
        schema: state.schema,
        records: state.records,
        activePageId: state.activePageId,
      });

      const diff: RecordDiff = diffRecordMaps(lastSyncedRecordsRef.current, snapshot.store);
      saveSnapshotLocal(canvasId, snapshot, true);
      lastSyncedRecordsRef.current = snapshot.store;
      dirtyRef.current = false;

      if (
        diff.added.length > 0 ||
        diff.updated.length > 0 ||
        diff.removed.length > 0
      ) {
        writeQueue.enqueue({
          opId: crypto.randomUUID(),
          table: 'board_records',
          kind: 'diff',
          rowId: canvasId,
          payload: {
            added: diff.added,
            updated: diff.updated,
            removed: diff.removed,
            schema: snapshot.schema,
          },
          createdAt: Date.now(),
        });
      }
    },
    [saveSnapshotLocal]
  );

  // Load board snapshot whenever activeCanvasId changes
  useEffect(() => {
    if (!activeCanvasId) return;
    let cancelled = false;

    const prevId = loadedCanvasIdRef.current;
    if (prevId && prevId !== activeCanvasId) {
      flushPendingChanges(prevId);
      saveCamera(prevId, useCanvasStore.getState().camera);
    }

    void (async () => {
      const cached = await prefetchSnapshot(activeCanvasId);
      if (cancelled) return;

      const savedCam = readSavedCamera(activeCanvasId);
      useCanvasStore.getState().loadBoard(activeCanvasId, cached?.document ?? null, savedCam);
      loadedCanvasIdRef.current = activeCanvasId;
      lastSyncedRecordsRef.current = useCanvasStore.getState().records;
      dirtyRef.current = false;
    })();

    return () => {
      cancelled = true;
    };
  }, [activeCanvasId, prefetchSnapshot, flushPendingChanges]);

  // Persist camera changes to localStorage
  useEffect(() => {
    if (!activeCanvasId || loadedCanvasIdRef.current !== activeCanvasId) return;
    const timer = window.setTimeout(() => {
      saveCamera(activeCanvasId, camera);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [activeCanvasId, camera]);

  // Debounced IndexedDB write-through (300ms) + Supabase board_records diff push (1000ms)
  useEffect(() => {
    const canvasId = loadedCanvasIdRef.current;
    if (!canvasId || docVersion === 0) return;

    dirtyRef.current = true;

    if (idbTimerRef.current !== null) window.clearTimeout(idbTimerRef.current);
    idbTimerRef.current = window.setTimeout(() => {
      const state = useCanvasStore.getState();
      if (state.boardId !== canvasId) return;
      saveSnapshotLocal(canvasId, state.getSnapshot(), true);
      idbTimerRef.current = null;
    }, IDB_DEBOUNCE_MS);

    if (remoteTimerRef.current !== null) window.clearTimeout(remoteTimerRef.current);
    remoteTimerRef.current = window.setTimeout(() => {
      flushPendingChanges(canvasId);
    }, SUPABASE_DEBOUNCE_MS);
  }, [docVersion, saveSnapshotLocal, flushPendingChanges]);

  // Flush when leaving agenda view
  useEffect(() => {
    if (view !== 'agenda') {
      flushPendingChanges();
    }
  }, [view, flushPendingChanges]);

  // Flush on tab hide / unload; check remote freshness on focus
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingChanges();
      }
    };
    const onBeforeUnload = () => {
      flushPendingChanges();
    };
    const onFocus = () => {
      const canvasId = loadedCanvasIdRef.current;
      if (!canvasId || dirtyRef.current) return;
      void checkRemoteUpdateOnFocus(canvasId).then((changed) => {
        if (!changed || dirtyRef.current) return;
        const fresh = useCanvasesStore.getState().snapshots[canvasId];
        if (fresh?.document) {
          useCanvasStore
            .getState()
            .loadBoard(canvasId, fresh.document, useCanvasStore.getState().camera);
          lastSyncedRecordsRef.current = useCanvasStore.getState().records;
        }
      });
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('focus', onFocus);
    };
  }, [flushPendingChanges, checkRemoteUpdateOnFocus]);

  // Upload image asset to Supabase Storage (`board-assets`) via PIN-authenticated API
  const handleUploadImageFile = useCallback(
    async (file: File, worldPos?: TLVec) => {
      if (!file.type.startsWith('image/')) {
        showToast({ message: 'only images can be added' });
        return;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        showToast({ message: 'image must be 10 MB or smaller' });
        return;
      }

      const canvasId = loadedCanvasIdRef.current ?? activeCanvasId;
      if (!canvasId) return;

      const dims = await readImageDimensions(file);
      const store = useCanvasStore.getState();
      const targetWorld =
        worldPos ??
        screenToWorld(
          { x: viewportSize.w / 2, y: viewportSize.h / 2 },
          store.camera
        );

      let src: string;
      if (previewMode) {
        src = await fileToDataUrl(file);
      } else {
        try {
          const form = new FormData();
          form.append('file', file);
          const res = await fetch(`/api/boards/${encodeURIComponent(canvasId)}/assets`, {
            method: 'POST',
            body: form,
          });
          if (res.ok) {
            const body = (await res.json()) as { src?: string };
            src = body.src || (await fileToDataUrl(file));
          } else {
            src = await fileToDataUrl(file);
          }
        } catch {
          src = await fileToDataUrl(file);
        }
      }

      const shape = store.createImageShape(
        {
          src,
          name: file.name || 'image',
          w: dims.w,
          h: dims.h,
          mimeType: file.type || 'image/png',
        },
        targetWorld
      );
      store.setSelectedIds([shape.id]);
      store.setTool('select');
    },
    [activeCanvasId, previewMode, showToast, viewportSize.h, viewportSize.w]
  );

  const shapeCount = getPageShapesInOrder(records, activePageId).length;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--window)]">
      <CanvasRenderer
        onUploadImageFile={handleUploadImageFile}
        onViewportResize={setViewportSize}
      />

      {/* Quiet empty-canvas center crosshair (spec B11-3) */}
      {shapeCount === 0 && (
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
          aria-hidden="true"
        >
          <span className="block h-5 w-px bg-[var(--text-2)] opacity-20" />
          <span className="absolute left-1/2 top-1/2 block h-px w-5 -translate-x-1/2 -translate-y-1/2 bg-[var(--text-2)] opacity-20" />
        </div>
      )}

      {/* Floating top-right Style Panel */}
      <CanvasStylePanel />

      {/* Bottom Quick Actions + Main Toolbar + Bottom-Left Zoom Pill */}
      <CanvasToolbar
        onPickImageFile={(file) => void handleUploadImageFile(file)}
        viewportSize={viewportSize}
      />
    </div>
  );
}
