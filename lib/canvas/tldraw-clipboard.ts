/**
 * Real tldraw clipboard parser & serializer.
 *
 * Supports pasting directly from tldraw.com / tldraw desktop / copied JSON files:
 *  1. Browser HTML clipboard: `<div data-tldraw="...">` (base64 or JSON)
 *  2. Custom MIME: `application/tldraw`
 *  3. Plain text JSON:
 *     - v3 compressed: `{ type: "application/tldraw", kind: "content", version: 3, data: { assets: [...], otherCompressed: "<lz-base64>" } }`
 *     - v2/v3 uncompressed: `{ type: "application/tldraw", kind: "content", data: { shapes, bindings, assets, rootShapeIds } }`
 *     - Raw `{ store, schema }` snapshot
 *     - Markdown-escaped JSON (tolerating `\[`, `\]`, `\_` from copied `.md` snippets)
 *
 * Preserves every tldraw record field verbatim (zero invented fields).
 */

import LZString from 'lz-string';
import { generateKeyBetween } from 'fractional-indexing';
import {
  getDirectChildren,
  getShapeWorldBounds,
  getUnionBounds,
} from '@/lib/canvas/geometry';
import { compareFractionalIndex } from '@/lib/canvas/records-adapter';
import type {
  TLAssetRecord,
  TLBindingRecord,
  TLRecord,
  TLSchemaSerialized,
  TLShapeRecord,
  TLVec,
} from '@/lib/canvas/tldraw-types';

export interface ParsedTldrawClipboard {
  shapes: TLShapeRecord[];
  bindings: TLBindingRecord[];
  assets: TLAssetRecord[];
  rootShapeIds: string[];
  schema?: TLSchemaSerialized;
}

function makeUniqueId(prefix: 'shape' | 'binding' | 'asset'): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${raw}`;
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function decodeBase64Utf8(b64: string): string | null {
  try {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(b64, 'base64').toString('utf8');
    }
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return null;
  }
}

function encodeBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function tryParseJson(raw: string): unknown | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    // Markdown-escaped snippets (e.g., copied from a .md file with `\[`, `\]`, `\_`)
    try {
      const unescaped = trimmed.replace(/\\([\[\]_])/g, '$1');
      return JSON.parse(unescaped);
    } catch {
      return null;
    }
  }
}

function normalizeParsedObject(obj: unknown): ParsedTldrawClipboard | null {
  if (!obj || typeof obj !== 'object') return null;
  const root = obj as Record<string, unknown>;

  // Case 1: Official tldraw clipboard envelope `{ type: "application/tldraw", kind: "content", version, data }`
  if (
    root.type === 'application/tldraw' &&
    root.data &&
    typeof root.data === 'object'
  ) {
    const data = root.data as Record<string, unknown>;
    const assets: TLAssetRecord[] = Array.isArray(data.assets)
      ? (data.assets.filter(
          (a): a is TLAssetRecord =>
            Boolean(a && typeof a === 'object' && (a as TLRecord).typeName === 'asset')
        ) as TLAssetRecord[])
      : [];

    let contentObj: Record<string, unknown> = data;

    // v3 compressed format (`otherCompressed` via lz-string base64)
    if (typeof data.otherCompressed === 'string' && data.otherCompressed.length > 0) {
      const decompressed = LZString.decompressFromBase64(data.otherCompressed);
      if (!decompressed) return null;
      const parsedOther = tryParseJson(decompressed);
      if (!parsedOther || typeof parsedOther !== 'object') return null;
      contentObj = parsedOther as Record<string, unknown>;
    }

    const shapes: TLShapeRecord[] = Array.isArray(contentObj.shapes)
      ? (contentObj.shapes.filter(
          (s): s is TLShapeRecord =>
            Boolean(s && typeof s === 'object' && (s as TLRecord).typeName === 'shape')
        ) as TLShapeRecord[])
      : [];

    const bindings: TLBindingRecord[] = Array.isArray(contentObj.bindings)
      ? (contentObj.bindings.filter(
          (b): b is TLBindingRecord =>
            Boolean(b && typeof b === 'object' && (b as TLRecord).typeName === 'binding')
        ) as TLBindingRecord[])
      : [];

    const extraAssets: TLAssetRecord[] = Array.isArray(contentObj.assets)
      ? (contentObj.assets.filter(
          (a): a is TLAssetRecord =>
            Boolean(a && typeof a === 'object' && (a as TLRecord).typeName === 'asset')
        ) as TLAssetRecord[])
      : [];

    const allAssetsMap = new Map<string, TLAssetRecord>();
    for (const a of [...assets, ...extraAssets]) {
      allAssetsMap.set(a.id, a);
    }

    if (shapes.length === 0) return null;

    const rootShapeIds: string[] = Array.isArray(contentObj.rootShapeIds)
      ? contentObj.rootShapeIds.filter((id): id is string => typeof id === 'string')
      : shapes.map((s) => s.id);

    const schema =
      contentObj.schema && typeof contentObj.schema === 'object'
        ? (contentObj.schema as TLSchemaSerialized)
        : undefined;

    return {
      shapes: deepClone(shapes),
      bindings: deepClone(bindings),
      assets: deepClone(Array.from(allAssetsMap.values())),
      rootShapeIds,
      schema,
    };
  }

  // Case 2: Unwrapped content `{ shapes: [...], bindings?: [...], assets?: [...] }`
  if (Array.isArray(root.shapes)) {
    const shapes = root.shapes.filter(
      (s): s is TLShapeRecord =>
        Boolean(s && typeof s === 'object' && (s as TLRecord).typeName === 'shape')
    );
    if (shapes.length === 0) return null;
    const bindings = Array.isArray(root.bindings)
      ? root.bindings.filter(
          (b): b is TLBindingRecord =>
            Boolean(b && typeof b === 'object' && (b as TLRecord).typeName === 'binding')
        )
      : [];
    const assets = Array.isArray(root.assets)
      ? root.assets.filter(
          (a): a is TLAssetRecord =>
            Boolean(a && typeof a === 'object' && (a as TLRecord).typeName === 'asset')
        )
      : [];
    const rootShapeIds = Array.isArray(root.rootShapeIds)
      ? root.rootShapeIds.filter((id): id is string => typeof id === 'string')
      : shapes.map((s) => s.id);
    return {
      shapes: deepClone(shapes),
      bindings: deepClone(bindings),
      assets: deepClone(assets),
      rootShapeIds,
    };
  }

  // Case 3: Full `{ store, schema }` or `{ document: { store, schema } }` snapshot pasted directly
  const maybeStore =
    root.store && typeof root.store === 'object'
      ? (root.store as Record<string, unknown>)
      : root.document &&
          typeof root.document === 'object' &&
          (root.document as Record<string, unknown>).store &&
          typeof (root.document as Record<string, unknown>).store === 'object'
        ? ((root.document as Record<string, unknown>).store as Record<string, unknown>)
        : null;

  if (maybeStore) {
    const shapes: TLShapeRecord[] = [];
    const bindings: TLBindingRecord[] = [];
    const assets: TLAssetRecord[] = [];
    for (const rec of Object.values(maybeStore)) {
      if (!rec || typeof rec !== 'object') continue;
      const r = rec as TLRecord;
      if (r.typeName === 'shape') shapes.push(r as TLShapeRecord);
      else if (r.typeName === 'binding') bindings.push(r as TLBindingRecord);
      else if (r.typeName === 'asset') assets.push(r as TLAssetRecord);
    }
    if (shapes.length === 0) return null;
    const shapeIds = new Set(shapes.map((s) => s.id));
    const rootShapeIds = shapes
      .filter((s) => !shapeIds.has(s.parentId))
      .map((s) => s.id);
    return {
      shapes: deepClone(shapes),
      bindings: deepClone(bindings),
      assets: deepClone(assets),
      rootShapeIds,
    };
  }

  return null;
}

/**
 * Parse a raw clipboard string (JSON, base64, HTML `<div data-tldraw="...">`, or markdown-escaped JSON).
 */
export function parseTldrawClipboardPayload(raw: string): ParsedTldrawClipboard | null {
  if (!raw || typeof raw !== 'string') return null;

  // 1. Check HTML `<div data-tldraw="...">` (real tldraw.com browser copy format!)
  const htmlMatch = raw.match(/data-tldraw=(?:"([^"]+)"|'([^']+)')/i);
  if (htmlMatch) {
    const attrVal = decodeHtmlEntities(htmlMatch[1] ?? htmlMatch[2] ?? '').trim();
    if (attrVal) {
      // Try direct JSON first, then base64-encoded JSON
      const direct = tryParseJson(attrVal);
      const fromDirect = normalizeParsedObject(direct);
      if (fromDirect) return fromDirect;

      const decoded = decodeBase64Utf8(attrVal);
      if (decoded) {
        const fromB64 = normalizeParsedObject(tryParseJson(decoded));
        if (fromB64) return fromB64;
      }
    }
  }

  // 2. Direct JSON (or markdown-escaped JSON)
  const parsed = tryParseJson(raw);
  const fromJson = normalizeParsedObject(parsed);
  if (fromJson) return fromJson;

  // 3. Raw base64 string
  const decoded = decodeBase64Utf8(raw.trim());
  if (decoded) {
    return normalizeParsedObject(tryParseJson(decoded));
  }

  return null;
}

/**
 * Extract tldraw clipboard content from a browser `ClipboardEvent.clipboardData`.
 */
export function extractTldrawFromDataTransfer(
  dt: DataTransfer | null | undefined
): ParsedTldrawClipboard | null {
  if (!dt) return null;

  const custom = dt.getData('application/tldraw');
  if (custom) {
    const parsed = parseTldrawClipboardPayload(custom);
    if (parsed) return parsed;
  }

  const html = dt.getData('text/html');
  if (html && html.includes('data-tldraw')) {
    const parsed = parseTldrawClipboardPayload(html);
    if (parsed) return parsed;
  }

  const plain = dt.getData('text/plain');
  if (plain) {
    const parsed = parseTldrawClipboardPayload(plain);
    if (parsed) return parsed;
  }

  return null;
}

/**
 * Serialize selected shapes/bindings/assets into the exact tldraw v3 clipboard format
 * so copying inside `nfa` can even be pasted directly into tldraw.com (and vice versa!).
 */
export function serializeToTldrawClipboard(
  shapes: TLShapeRecord[],
  bindings: TLBindingRecord[],
  assets: TLAssetRecord[],
  schema: TLSchemaSerialized
): { json: string; html: string } {
  const shapeIds = new Set(shapes.map((s) => s.id));
  const rootShapeIds = shapes
    .filter((s) => !shapeIds.has(s.parentId))
    .map((s) => s.id);

  const other = {
    schema,
    shapes,
    rootShapeIds,
    bindings,
    users: [],
  };

  const payload = {
    type: 'application/tldraw',
    kind: 'content',
    version: 3,
    data: {
      assets,
      otherCompressed: LZString.compressToBase64(JSON.stringify(other)),
    },
  };

  const json = JSON.stringify(payload);
  const b64 = encodeBase64Utf8(json);
  const html = `<div data-tldraw="${b64}"></div>`;
  return { json, html };
}

/**
 * Remap IDs, resolve assets/parents/bindings, preserve relative z-order, and
 * optionally translate pasted root shapes to `targetCenter`.
 * Every shape prop is preserved byte-for-byte with zero invented fields.
 */
export function preparePastedRecords(
  parsed: ParsedTldrawClipboard,
  existingRecords: Record<string, TLRecord>,
  activePageId: string,
  options?: {
    targetCenter?: TLVec | null;
    preserveOrigin?: boolean;
  }
): {
  recordsToInsert: TLRecord[];
  newRootIds: string[];
  pastedShapeCount: number;
} {
  const incomingShapeIds = new Set(parsed.shapes.map((s) => s.id));
  const shapeIdMap = new Map<string, string>();
  for (const s of parsed.shapes) {
    shapeIdMap.set(s.id, makeUniqueId('shape'));
  }

  // Deduplicate/remap assets cleanly without mutating existing different assets
  const assetIdMap = new Map<string, string>();
  const assetsToInsert: TLAssetRecord[] = [];
  for (const asset of parsed.assets) {
    const existing = existingRecords[asset.id] as TLAssetRecord | undefined;
    if (
      existing &&
      existing.typeName === 'asset' &&
      existing.props?.src === asset.props?.src
    ) {
      // Reuse identical existing asset
      assetIdMap.set(asset.id, existing.id);
    } else if (existing) {
      // Collision with different asset -> remap to fresh asset id
      const nextAssetId = makeUniqueId('asset');
      assetIdMap.set(asset.id, nextAssetId);
      assetsToInsert.push({ ...deepClone(asset), id: nextAssetId });
    } else {
      assetIdMap.set(asset.id, asset.id);
      assetsToInsert.push(deepClone(asset));
    }
  }

  // Determine root shapes (shapes whose parent is NOT another pasted shape)
  const explicitRoots = new Set(parsed.rootShapeIds);
  const rootShapes: TLShapeRecord[] = [];
  const childShapes: TLShapeRecord[] = [];

  for (const s of parsed.shapes) {
    const parentInPaste = incomingShapeIds.has(s.parentId);
    if (!parentInPaste || explicitRoots.has(s.id)) {
      if (!parentInPaste) rootShapes.push(s);
      else childShapes.push(s);
    } else {
      childShapes.push(s);
    }
  }

  // Sort root shapes by original fractional index to preserve exact z-layering!
  rootShapes.sort((a, b) => compareFractionalIndex(a.index, b.index));

  // Build temporary record map of incoming shapes to compute accurate union bounds
  const tempMap: Record<string, TLRecord> = {};
  for (const a of parsed.assets) tempMap[a.id] = a;
  for (const s of parsed.shapes) tempMap[s.id] = s;
  for (const b of parsed.bindings) tempMap[b.id] = b;

  let offsetX = 0;
  let offsetY = 0;
  if (!options?.preserveOrigin && options?.targetCenter) {
    const union = getUnionBounds(
      rootShapes
        .filter((s) => s.type !== 'group')
        .map((s) => getShapeWorldBounds(s, tempMap))
    );
    if (union) {
      const cx = union.x + union.w / 2;
      const cy = union.y + union.h / 2;
      offsetX = options.targetCenter.x - cx;
      offsetY = options.targetCenter.y - cy;
    }
  }

  // Generate fresh fractional indices above the highest existing sibling on activePageId
  const existingSiblings = getDirectChildren(activePageId, existingRecords);
  let lastIndex: string | null =
    existingSiblings.length > 0
      ? existingSiblings[existingSiblings.length - 1].index
      : null;

  const newRootIds: string[] = [];
  const newShapes: TLShapeRecord[] = [];

  const remapAssetRef = (shape: TLShapeRecord) => {
    const p = shape.props as Record<string, unknown>;
    if (typeof p.assetId === 'string' && assetIdMap.has(p.assetId)) {
      p.assetId = assetIdMap.get(p.assetId);
    }
  };

  for (const orig of rootShapes) {
    const copy = deepClone(orig);
    const newId = shapeIdMap.get(orig.id)!;
    lastIndex = generateKeyBetween(lastIndex, null);
    copy.id = newId;
    copy.parentId = activePageId;
    copy.index = lastIndex;
    copy.x = orig.x + offsetX;
    copy.y = orig.y + offsetY;
    remapAssetRef(copy);
    newShapes.push(copy);
    newRootIds.push(newId);
  }

  for (const orig of childShapes) {
    const copy = deepClone(orig);
    const newId = shapeIdMap.get(orig.id)!;
    copy.id = newId;
    copy.parentId = shapeIdMap.get(orig.parentId) ?? activePageId;
    remapAssetRef(copy);
    newShapes.push(copy);
  }

  const newBindings: TLBindingRecord[] = [];
  for (const b of parsed.bindings) {
    const newFrom = shapeIdMap.get(b.fromId);
    const newTo = shapeIdMap.get(b.toId);
    if (newFrom && newTo) {
      const bCopy = deepClone(b);
      bCopy.id = makeUniqueId('binding');
      bCopy.fromId = newFrom;
      bCopy.toId = newTo;
      newBindings.push(bCopy);
    }
  }

  return {
    recordsToInsert: [...assetsToInsert, ...newShapes, ...newBindings],
    newRootIds,
    pastedShapeCount: newShapes.length,
  };
}
