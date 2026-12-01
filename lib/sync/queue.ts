import { IDB_KEYS, idbGet, idbSet } from '@/lib/sync/idb';
import type { UserSettingsData } from '@/lib/types';

export type QueueOp =
  | {
      opId: string;
      table: 'tasks';
      kind: 'insert';
      rowId: string;
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'tasks';
      kind: 'update';
      rowId: string;
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'tasks';
      kind: 'delete';
      rowId: string;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'tasks';
      kind: 'batch_positions';
      rowId: string;
      rows: Array<{ id: string; position: number; status: string }>;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'canvases';
      kind: 'insert';
      rowId: string;
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'canvases';
      kind: 'update';
      rowId: string;
      payload: Record<string, unknown>;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'canvases';
      kind: 'delete';
      rowId: string;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'canvases';
      kind: 'batch_positions';
      rowId: string;
      rows: Array<{ id: string; position: number }>;
      createdAt: number;
    }
  | {
      opId: string;
      table: 'board_records';
      kind: 'diff';
      rowId: string; // boardId
      payload: {
        added?: unknown[];
        updated?: unknown[];
        removed?: string[];
        schema?: unknown;
        snapshot?: unknown;
      };
      createdAt: number;
    }
  | {
      opId: string;
      table: 'user_settings';
      kind: 'upsert';
      rowId: string;
      payload: UserSettingsData;
      createdAt: number;
    };

/**
 * Pure exponential backoff: 1s, 2s, 4s, 8s, 16s, cap 30s (spec A4-4).
 */
export function computeBackoffMs(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(30_000, 1000 * Math.pow(2, safeAttempt));
}

/**
 * Pure coalescing logic for successive updates to the same row (spec A4-4).
 */
export function coalesceQueueOps(queue: readonly QueueOp[], nextOp: QueueOp): QueueOp[] {
  const result = [...queue];

  if (nextOp.table === 'user_settings' && nextOp.kind === 'upsert') {
    const idx = result.findIndex(
      (op) => op.table === 'user_settings' && op.kind === 'upsert'
    );
    if (idx >= 0) {
      result[idx] = nextOp;
      return result;
    }
    result.push(nextOp);
    return result;
  }

  if (nextOp.table === 'board_records' && nextOp.kind === 'diff') {
    const idx = result.findIndex(
      (op) =>
        op.table === 'board_records' &&
        op.kind === 'diff' &&
        op.rowId === nextOp.rowId
    );
    if (idx >= 0) {
      const prev = result[idx];
      if (prev.table === 'board_records') {
        // If newer op is a full snapshot, replace directly
        if (nextOp.payload.snapshot) {
          result[idx] = nextOp;
          return result;
        }
        // Merge diffs by record id
        const byId = new Map<string, unknown>();
        for (const r of [...(prev.payload.added ?? []), ...(prev.payload.updated ?? [])]) {
          const rid = (r as { id?: string })?.id;
          if (rid) byId.set(rid, r);
        }
        const removedSet = new Set<string>(prev.payload.removed ?? []);

        for (const r of [...(nextOp.payload.added ?? []), ...(nextOp.payload.updated ?? [])]) {
          const rid = (r as { id?: string })?.id;
          if (rid) {
            byId.set(rid, r);
            removedSet.delete(rid);
          }
        }
        for (const rid of nextOp.payload.removed ?? []) {
          byId.delete(rid);
          removedSet.add(rid);
        }

        result[idx] = {
          ...nextOp,
          payload: {
            added: [],
            updated: Array.from(byId.values()),
            removed: Array.from(removedSet),
            schema: nextOp.payload.schema ?? prev.payload.schema,
          },
        };
        return result;
      }
    }
    result.push(nextOp);
    return result;
  }

  if (nextOp.kind === 'batch_positions') {
    const idx = result.findIndex(
      (op) =>
        op.table === nextOp.table &&
        op.kind === 'batch_positions' &&
        op.rowId === nextOp.rowId
    );
    if (idx >= 0) {
      result[idx] = nextOp;
      return result;
    }
    result.push(nextOp);
    return result;
  }

  // Coalesce single-row mutations for tasks or canvases
  const existingIdx = result.findIndex(
    (op) =>
      op.table === nextOp.table &&
      op.kind !== 'batch_positions' &&
      op.rowId === nextOp.rowId
  );

  if (existingIdx < 0) {
    result.push(nextOp);
    return result;
  }

  const existing = result[existingIdx];

  if (existing.kind === 'insert' && nextOp.kind === 'update') {
    result[existingIdx] = {
      ...existing,
      opId: nextOp.opId,
      payload: { ...existing.payload, ...nextOp.payload },
      createdAt: nextOp.createdAt,
    } as QueueOp;
    return result;
  }

  if (existing.kind === 'update' && nextOp.kind === 'update') {
    result[existingIdx] = {
      ...existing,
      opId: nextOp.opId,
      payload: { ...existing.payload, ...nextOp.payload },
      createdAt: nextOp.createdAt,
    } as QueueOp;
    return result;
  }

  if (existing.kind === 'insert' && nextOp.kind === 'delete') {
    result.splice(existingIdx, 1);
    return result;
  }

  if (existing.kind === 'update' && nextOp.kind === 'delete') {
    result[existingIdx] = nextOp;
    return result;
  }

  result.push(nextOp);
  return result;
}

export type SyncState = 'synced' | 'pending' | 'offline';

interface QueueCallbacks {
  onStatusChange?: (status: SyncState) => void;
  onClientError?: (op: QueueOp) => void;
  onCanvasSaved?: (canvasId: string, updatedAt: string) => void;
}

const ECHO_WINDOW_MS = 4500;

class WriteQueueManager {
  private queue: QueueOp[] = [];
  private processing = false;
  private retryAttempt = 0;
  private retryTimer: number | null = null;
  private previewMode = false;
  private callbacks: QueueCallbacks = {};
  private recentWrites = new Map<string, number>();

  setConfig(opts: {
    userId: string;
    previewMode?: boolean;
    callbacks?: QueueCallbacks;
  }) {
    this.previewMode = Boolean(opts.previewMode);
    if (opts.callbacks) {
      this.callbacks = opts.callbacks;
    }
  }

  markLocalWrite(table: string, rowId: string) {
    this.recentWrites.set(`${table}:${rowId}`, Date.now());
  }

  isRecentLocalEcho(table: string, rowId: string): boolean {
    const key = `${table}:${rowId}`;
    const ts = this.recentWrites.get(key);
    if (!ts) return false;
    if (Date.now() - ts < ECHO_WINDOW_MS) {
      return true;
    }
    this.recentWrites.delete(key);
    return false;
  }

  async hydrateFromIdb() {
    if (this.previewMode) return;
    const saved = await idbGet<QueueOp[]>(IDB_KEYS.queue);
    if (saved && saved.length > 0) {
      for (const op of saved) {
        this.queue = coalesceQueueOps(this.queue, op);
      }
      this.emitStatus();
      void this.process();
    }
  }

  enqueue(op: QueueOp) {
    this.markLocalWrite(op.table, op.rowId);

    if (this.previewMode) {
      this.callbacks.onStatusChange?.('synced');
      if (
        op.table === 'board_records' ||
        (op.table === 'canvases' && op.kind === 'update' && 'snapshot' in op.payload)
      ) {
        this.callbacks.onCanvasSaved?.(op.rowId, new Date().toISOString());
      }
      return;
    }

    this.queue = coalesceQueueOps(this.queue, op);
    void idbSet(IDB_KEYS.queue, this.queue);
    this.emitStatus();
    void this.process();
  }

  handleOnline() {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryAttempt = 0;
    this.emitStatus();
    void this.process();
  }

  handleOffline() {
    this.emitStatus();
  }

  getPendingCount(): number {
    return this.queue.length;
  }

  private isOnline(): boolean {
    return typeof navigator === 'undefined' ? true : navigator.onLine;
  }

  private emitStatus() {
    if (!this.isOnline()) {
      this.callbacks.onStatusChange?.('offline');
      return;
    }
    this.callbacks.onStatusChange?.(this.queue.length > 0 ? 'pending' : 'synced');
  }

  async flushNow() {
    if (this.previewMode) return;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    await this.process();
  }

  private async process() {
    if (this.processing || this.previewMode) return;
    if (this.queue.length === 0) {
      this.emitStatus();
      return;
    }
    if (!this.isOnline()) {
      this.emitStatus();
      return;
    }

    this.processing = true;
    this.emitStatus();

    try {
      while (this.queue.length > 0) {
        if (!this.isOnline()) {
          this.emitStatus();
          break;
        }

        const op = this.queue[0];
        this.markLocalWrite(op.table, op.rowId);
        const outcome = await this.executeOp(op);

        if (outcome.ok) {
          this.queue.shift();
          this.retryAttempt = 0;
          await idbSet(IDB_KEYS.queue, this.queue);
          if (
            outcome.canvasSavedAt &&
            (op.table === 'canvases' || op.table === 'board_records')
          ) {
            this.callbacks.onCanvasSaved?.(op.rowId, outcome.canvasSavedAt);
          }
          continue;
        }

        if (outcome.isClientError) {
          this.queue.shift();
          await idbSet(IDB_KEYS.queue, this.queue);
          this.callbacks.onClientError?.(op);
          continue;
        }

        const delay = computeBackoffMs(this.retryAttempt);
        this.retryAttempt += 1;
        this.retryTimer = window.setTimeout(() => {
          this.retryTimer = null;
          void this.process();
        }, delay);
        break;
      }
    } finally {
      this.processing = false;
      this.emitStatus();
    }
  }

  private async executeOp(
    op: QueueOp
  ): Promise<{ ok: boolean; isClientError?: boolean; canvasSavedAt?: string }> {
    try {
      if (op.table === 'tasks') {
        if (op.kind === 'insert') {
          const res = await fetch('/api/tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(op.payload),
          });
          return this.interpretResponse(res);
        }
        if (op.kind === 'update') {
          const res = await fetch('/api/tasks', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: op.rowId, ...op.payload }),
          });
          return this.interpretResponse(res);
        }
        if (op.kind === 'delete') {
          const res = await fetch(
            `/api/tasks?id=${encodeURIComponent(op.rowId)}`,
            { method: 'DELETE' }
          );
          return this.interpretResponse(res);
        }
        if (op.kind === 'batch_positions') {
          const res = await fetch('/api/tasks', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ batch: op.rows }),
          });
          return this.interpretResponse(res);
        }
      }

      if (op.table === 'canvases') {
        if (op.kind === 'insert') {
          const res = await fetch('/api/boards', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(op.payload),
          });
          return this.interpretResponse(res);
        }
        if (op.kind === 'update') {
          if ('snapshot' in op.payload) {
            const res = await fetch(
              `/api/boards/${encodeURIComponent(op.rowId)}/records`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ snapshot: op.payload.snapshot }),
              }
            );
            const interpreted = this.interpretResponse(res);
            if (interpreted.ok) {
              const data = (await res.json().catch(() => ({}))) as {
                updated_at?: string;
              };
              return {
                ok: true,
                canvasSavedAt: data.updated_at ?? new Date().toISOString(),
              };
            }
            return interpreted;
          }
          const res = await fetch('/api/boards', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: op.rowId, ...op.payload }),
          });
          return this.interpretResponse(res);
        }
        if (op.kind === 'delete') {
          const res = await fetch(
            `/api/boards?id=${encodeURIComponent(op.rowId)}`,
            { method: 'DELETE' }
          );
          return this.interpretResponse(res);
        }
        if (op.kind === 'batch_positions') {
          const res = await fetch('/api/boards', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ batch: op.rows }),
          });
          return this.interpretResponse(res);
        }
      }

      if (op.table === 'board_records' && op.kind === 'diff') {
        const res = await fetch(
          `/api/boards/${encodeURIComponent(op.rowId)}/records`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(op.payload),
          }
        );
        const interpreted = this.interpretResponse(res);
        if (interpreted.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            updated_at?: string;
          };
          return {
            ok: true,
            canvasSavedAt: data.updated_at ?? new Date().toISOString(),
          };
        }
        return interpreted;
      }

      if (op.table === 'user_settings' && op.kind === 'upsert') {
        const res = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(op.payload),
        });
        return this.interpretResponse(res);
      }

      return { ok: true };
    } catch {
      return { ok: false, isClientError: false };
    }
  }

  private interpretResponse(res: Response): { ok: boolean; isClientError?: boolean } {
    if (res.ok) return { ok: true };
    const status = res.status;
    const is4xx = status >= 400 && status < 500 && status !== 408 && status !== 429;
    return { ok: false, isClientError: is4xx };
  }
}

export const writeQueue = new WriteQueueManager();
