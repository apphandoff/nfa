/**
 * SINGLE SWAP POINT between the custom canvas editor and tldraw's exact record store.
 *
 * When a tldraw license key arrives later, only this adapter / CanvasAdapter.tsx needs to
 * be swapped to `<Tldraw>`'s `loadSnapshot()` / `store.listen()` — zero database tables or
 * record shapes change.
 */

import {
  DEFAULT_TLDRAW_SCHEMA,
  DOCUMENT_RECORD_TYPES,
  SESSION_RECORD_TYPES,
  type TLAssetRecord,
  type TLBindingRecord,
  type TLDocumentRecord,
  type TLPageRecord,
  type TLRecord,
  type TLRichTextDoc,
  type TLSchemaSerialized,
  type TLShapeRecord,
  type TLStoreSnapshot,
} from '@/lib/canvas/tldraw-types';

export interface CanvasDocumentModel {
  schema: TLSchemaSerialized;
  /** Every document record keyed by exact tldraw record id (`shape:...`, `page:...`, etc.) */
  records: Record<string, TLRecord>;
  activePageId: string;
}

export interface RecordDiff {
  added: TLRecord[];
  updated: TLRecord[];
  removed: string[];
}

export function isDocumentRecord(record: unknown): record is TLRecord {
  if (!record || typeof record !== 'object') return false;
  const r = record as { id?: unknown; typeName?: unknown };
  if (typeof r.id !== 'string' || typeof r.typeName !== 'string') return false;
  if (SESSION_RECORD_TYPES.has(r.typeName)) return false;
  return DOCUMENT_RECORD_TYPES.has(r.typeName);
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createEmptyBoardSnapshot(): TLStoreSnapshot {
  const doc: TLDocumentRecord = {
    id: 'document:document',
    typeName: 'document',
    gridSize: 10,
    name: '',
    meta: {},
  };

  const page: TLPageRecord = {
    id: 'page:page',
    typeName: 'page',
    name: 'Page 1',
    index: 'a1',
    meta: {},
  };

  return {
    store: {
      [doc.id]: doc,
      [page.id]: page,
    },
    schema: deepClone(DEFAULT_TLDRAW_SCHEMA),
  };
}

/**
 * Unwrap either a raw `{ store, schema }` snapshot OR tldraw's `{ document: { store, schema } }` wrapper.
 */
export function unwrapSnapshot(input: unknown): TLStoreSnapshot | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  if (
    obj.document &&
    typeof obj.document === 'object' &&
    'store' in (obj.document as Record<string, unknown>)
  ) {
    return unwrapSnapshot(obj.document);
  }
  if (
    obj.store &&
    typeof obj.store === 'object' &&
    obj.schema &&
    typeof obj.schema === 'object'
  ) {
    return {
      store: obj.store as Record<string, TLRecord>,
      schema: obj.schema as TLSchemaSerialized,
    };
  }
  return null;
}

/**
 * Convert a persisted tldraw `{ store, schema }` snapshot into the canvas document model.
 * Preserves every record and every field verbatim (zero dropped props or unknown fields).
 */
export function fromRecords(snapshotInput: unknown): CanvasDocumentModel {
  const unwrapped = unwrapSnapshot(snapshotInput);
  if (!unwrapped) {
    const empty = createEmptyBoardSnapshot();
    return {
      schema: empty.schema,
      records: empty.store,
      activePageId: 'page:page',
    };
  }

  const records: Record<string, TLRecord> = {};
  for (const [key, value] of Object.entries(unwrapped.store)) {
    if (!isDocumentRecord(value)) continue;
    records[key] = deepClone(value);
  }

  // Ensure document and at least one page exist if snapshot was completely blank
  if (!records['document:document']) {
    records['document:document'] = {
      id: 'document:document',
      typeName: 'document',
      gridSize: 10,
      name: '',
      meta: {},
    };
  }

  const pages = Object.values(records)
    .filter((r): r is TLPageRecord => r.typeName === 'page')
    .sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));

  let activePageId: string;
  if (pages.length === 0) {
    const defaultPage: TLPageRecord = {
      id: 'page:page',
      typeName: 'page',
      name: 'Page 1',
      index: 'a1',
      meta: {},
    };
    records[defaultPage.id] = defaultPage;
    activePageId = defaultPage.id;
  } else {
    activePageId = pages[0].id;
  }

  return {
    schema: deepClone(unwrapped.schema),
    records,
    activePageId,
  };
}

/**
 * Convert the canvas document model back into an exact tldraw `{ store, schema }` snapshot.
 * Skips any non-document session records and emits every document record byte-for-byte.
 */
export function toRecords(model: CanvasDocumentModel): TLStoreSnapshot {
  const store: Record<string, TLRecord> = {};
  for (const [id, rec] of Object.entries(model.records)) {
    if (!isDocumentRecord(rec)) continue;
    store[id] = deepClone(rec);
  }
  return {
    store,
    schema: deepClone(model.schema),
  };
}

/**
 * Compute per-record diff (`added`, `updated`, `removed`) for `board_records` Supabase upserts.
 */
export function diffRecordMaps(
  prev: Record<string, TLRecord>,
  next: Record<string, TLRecord>
): RecordDiff {
  const added: TLRecord[] = [];
  const updated: TLRecord[] = [];
  const removed: string[] = [];

  for (const [id, nextRec] of Object.entries(next)) {
    if (!isDocumentRecord(nextRec)) continue;
    const prevRec = prev[id];
    if (!prevRec) {
      added.push(nextRec);
    } else if (prevRec !== nextRec && JSON.stringify(prevRec) !== JSON.stringify(nextRec)) {
      updated.push(nextRec);
    }
  }

  for (const id of Object.keys(prev)) {
    if (!(id in next) && isDocumentRecord(prev[id])) {
      removed.push(id);
    }
  }

  return { added, updated, removed };
}

/**
 * Read plain display text from a tldraw shape's props (`props.text` or TipTap `props.richText`).
 */
export function readShapeText(props: Record<string, unknown>): string {
  if (typeof props.text === 'string') {
    return props.text;
  }
  const rt = props.richText as TLRichTextDoc | undefined;
  if (rt && typeof rt === 'object' && Array.isArray(rt.content)) {
    return rt.content
      .map((node) => {
        if (!node || !Array.isArray(node.content)) return '';
        return node.content
          .map((child) => (typeof child?.text === 'string' ? child.text : ''))
          .join('');
      })
      .join('\n');
  }
  return '';
}

/**
 * Write edited text back onto a shape's props while respecting whether the original
 * record used TipTap `richText` or plain `text`.
 */
export function writeShapeText<T extends Record<string, unknown>>(
  props: T,
  text: string
): T {
  if ('richText' in props && props.richText !== undefined) {
    const lines = text.split('\n');
    const richText: TLRichTextDoc = {
      type: 'doc',
      content: lines.map((line) =>
        line.length > 0
          ? {
              type: 'paragraph',
              content: [{ type: 'text', text: line }],
            }
          : { type: 'paragraph' }
      ),
    };
    const next = { ...props, richText } as T;
    if ('text' in props) {
      (next as Record<string, unknown>).text = text;
    }
    return next;
  }
  return { ...props, text };
}

/**
 * Helper selectors over a flat record map.
 */
export function getShapes(records: Record<string, TLRecord>): TLShapeRecord[] {
  return Object.values(records).filter(
    (r): r is TLShapeRecord => r.typeName === 'shape'
  );
}

export function getBindings(records: Record<string, TLRecord>): TLBindingRecord[] {
  return Object.values(records).filter(
    (r): r is TLBindingRecord => r.typeName === 'binding'
  );
}

export function getAssets(records: Record<string, TLRecord>): Record<string, TLAssetRecord> {
  const map: Record<string, TLAssetRecord> = {};
  for (const r of Object.values(records)) {
    if (r.typeName === 'asset') {
      map[r.id] = r as TLAssetRecord;
    }
  }
  return map;
}

export function getPages(records: Record<string, TLRecord>): TLPageRecord[] {
  return Object.values(records)
    .filter((r): r is TLPageRecord => r.typeName === 'page')
    .sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));
}

export function compareFractionalIndex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Row shape written to Supabase `board_records` table (tldraw-data-spec.md Section 6.1).
 */
export function toBoardRecordRow(boardId: string, record: TLRecord) {
  const shapeType =
    record.typeName === 'shape' && typeof record.type === 'string'
      ? record.type
      : null;
  const parentId =
    typeof (record as { parentId?: unknown }).parentId === 'string'
      ? ((record as { parentId: string }).parentId)
      : null;

  return {
    board_id: boardId,
    record_id: record.id,
    type_name: record.typeName,
    shape_type: shapeType,
    parent_id: parentId,
    data: record,
  };
}
